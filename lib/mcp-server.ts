import { z } from "zod";
import { MCP_ENDPOINT, SITE } from "./agent-connect";
import { buildCatalogue } from "./catalogue-build";
import { catalogueText } from "./catalogue-text";
import { DATA_LICENCE, DATABASE_NAME, releaseCitation } from "./data-licence";
import { contestedList, discrepancyHref, openFindingsForSystem } from "./discrepancies";
import { EXTRACTED_TABLES, extractedInfo, extractedNames, extractedPapers, extractedRows, type ExtractedTable } from "./extracted";
import { recordHref } from "./omics";
import { telemetryFromRecord } from "./operational-telemetry";
import { boardsForRecord, releaseBoards } from "./use-case-boards";
import { buildUseCases, useCaseSummaries as loadUseCaseSummaries } from "./use-cases-build";

export const MCP_SERVER_NAME = "rewire-benchmark-database";
export const MCP_SERVER_VERSION = "1.0.0";
export const SUPPORTED_PROTOCOLS = ["2025-03-26", "2024-11-05"] as const;

const siteUrl = (path: string) => `${SITE}${path}`;

const CORS_HEADERS = {
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id",
};

type ToolDef<T extends z.ZodTypeAny = z.ZodTypeAny> = {
  name: string;
  description: string;
  schema: T;
  inputSchema: Record<string, unknown>;
  run: (args: z.infer<T>) => unknown;
};

function def<T extends z.ZodTypeAny>(tool: ToolDef<T>): ToolDef {
  return tool as unknown as ToolDef;
}

const KINDS = [
  "model",
  "method",
  "benchmark",
  "dataset",
  "protocol",
  "result",
  "source",
  "task",
  "use_case",
] as const;

const TOOLS: ToolDef[] = [
  def({
    name: "release_info",
    description: "Return metadata, coverage counts, citation, and links for the current pinned benchmark database release.",
    schema: z.object({}).strict(),
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    run: () => {
      const { catalogue, query } = buildCatalogue();
      const summary = query.homeSummary();
      const { entries } = buildUseCases();
      const contested = contestedList({});
      return {
        name: DATABASE_NAME,
        release_id: catalogue.release_id,
        released_at: catalogue.released_at,
        citation: releaseCitation(catalogue.release_id, SITE),
        licence: DATA_LICENCE.name,
        licence_url: siteUrl("/licence/"),
        coverage: {
          records: summary.records,
          use_cases: entries.length,
          external_results: summary.external,
          own_results: summary.own,
          discrepancies: contested?.totals ?? null,
        },
        endpoints: {
          mcp: MCP_ENDPOINT,
          rest_api: siteUrl("/api/v1/"),
          agents_docs: siteUrl("/agents/"),
          llms_txt: siteUrl("/llms.txt"),
        },
      };
    },
  }),

  def({
    name: "list_use_cases",
    description: "List biological AI research and diagnostic use cases with their questions, slugs, areas, and evidence summaries.",
    schema: z.object({
      area: z.string().min(1).optional(),
      query: z.string().min(1).optional(),
      limit: z.number().int().min(1).max(100).optional(),
    }).strict(),
    inputSchema: {
      type: "object",
      properties: {
        area: { type: "string", description: "Optional research area slug filter (e.g. dna-genomes, protein-structure)." },
        query: { type: "string", description: "Optional free-text search over use-case titles, questions, and terms." },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 25, description: "Maximum number of use cases to return." },
      },
      additionalProperties: false,
    },
    run: ({ area, query: q, limit = 25 }) => {
      const { catalogue } = buildCatalogue();
      const { entries } = buildUseCases();
      const summaries = loadUseCaseSummaries();
      const needle = q?.trim().toLowerCase();
      const filtered = entries.filter((e) => {
        if (area && e.area !== area) return false;
        if (!needle) return true;
        return [e.slug, e.title, e.question, e.decision, ...e.search_terms].some((t) => t.toLowerCase().includes(needle));
      });
      return {
        release_id: catalogue.release_id,
        total: filtered.length,
        use_cases: filtered.slice(0, limit).map((e) => ({
          slug: e.slug,
          title: e.title,
          area: e.area,
          contexts: e.contexts,
          question: e.question,
          url: siteUrl(`/use-cases/${e.slug}/`),
          summary: summaries[e.slug] ?? null,
        })),
      };
    },
  }),

  def({
    name: "get_use_case_board",
    description: "Get the cross-study model ranking board for a biological use case (ordered across all head-to-head published studies).",
    schema: z.object({
      slug: z.string().min(1).max(120),
    }).strict(),
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "Use-case slug (e.g. protein-variant-effect-prediction, splicing-follow-up)." },
      },
      required: ["slug"],
      additionalProperties: false,
    },
    run: ({ slug }) => {
      const { catalogue } = buildCatalogue();
      const board = releaseBoards(catalogue.release_id)?.get(slug);
      if (!board) return { error: `No cross-study board found for use case '${slug}' in release ${catalogue.release_id}` };
      return {
        release_id: catalogue.release_id,
        slug: board.use_case,
        title: board.title,
        url: siteUrl(`/use-cases/${board.use_case}/#order`),
        method: board.method,
        summary: board.summary,
        counts: board.counts,
        ranked: board.rows.map((r) => ({
          model_id: r.model_id,
          name: r.name,
          positions: r.positions,
          comparisons: r.comparisons,
          opponents: r.opponents,
          basis: r.basis,
          model_url: siteUrl(`/database/model/${encodeURIComponent(r.model_id)}/`),
        })),
        not_ranked: board.not_ranked.map((r) => ({
          model_id: r.model_id,
          name: r.name,
          reason: r.reason,
        })),
      };
    },
  }),

  def({
    name: "search_catalogue",
    description: "Search records in the benchmark database (models, methods, benchmarks, datasets, protocols, results, sources).",
    schema: z.object({
      query: z.string().optional(),
      kind: z.enum(KINDS).optional(),
      limit: z.number().int().min(1).max(50).optional(),
    }).strict(),
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search string (optional)." },
        kind: { type: "string", enum: [...KINDS], description: "Record type filter (optional)." },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 20 },
      },
      additionalProperties: false,
    },
    run: ({ query: q, kind, limit = 20 }) => {
      const { catalogue, query } = buildCatalogue();
      const page = query.list({ ...(kind ? { kind } : {}), ...(q ? { q } : {}), limit });
      return {
        release_id: catalogue.release_id,
        total: page.total,
        items: page.items.map((r) => ({
          id: r.id,
          kind: r.kind,
          name: catalogueText(r.name),
          status: r.status,
          url: siteUrl(recordHref(r)),
          facets: r.facets,
        })),
      };
    },
  }),

  def({
    name: "get_model_profile",
    description: "Inspect a model or method by exact ID or name search, including cross-use-case standings, telemetry, and open discrepancies.",
    schema: z.object({
      id: z.string().min(1).optional(),
      query: z.string().min(1).optional(),
    }).strict().refine((v) => Boolean(v.id || v.query), "Provide id or query"),
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Exact model or method record ID (e.g. discovery-model-alphafold-3)." },
        query: { type: "string", description: "Search query if exact ID is not known (e.g. Evo 2, CADD, AlphaGenome)." },
      },
      additionalProperties: false,
    },
    run: ({ id, query: q }) => {
      const { catalogue, query } = buildCatalogue();
      let record = id ? query.record(id) : null;
      if (!record && q) {
        const hit = query.list({ kind: "model", q, limit: 1 }).items[0]
          ?? query.list({ kind: "method", q, limit: 1 }).items[0];
        if (hit) record = query.record(hit.id);
      }
      if (!record) return { error: `Model or method not found for ${id ? `id='${id}'` : `query='${q}'`}` };
      const boards = boardsForRecord(catalogue.release_id, record.id).map(({ board, row }) => ({
        use_case_slug: board.use_case,
        use_case_title: board.title,
        positions: row.positions,
        of: board.rows.length,
        studies: board.counts.studies,
        basis: row.basis,
        url: siteUrl(`/use-cases/${board.use_case}/#order`),
      }));
      const findings = openFindingsForSystem(record.id).map((f) => ({
        id: f.id,
        severity: f.severity,
        state: f.state,
        rule: f.rule,
        summary: f.summary,
        scope: f.scope,
        url: siteUrl(discrepancyHref(f.id)),
      }));
      return {
        release_id: catalogue.release_id,
        id: record.id,
        kind: record.kind,
        name: catalogueText(record.name),
        description: catalogueText(record.description),
        status: record.status,
        url: siteUrl(recordHref(record)),
        telemetry: telemetryFromRecord(record),
        facets: record.facets,
        boards,
        open_discrepancies: findings,
      };
    },
  }),

  def({
    name: "list_discrepancies",
    description: "List cross-study disagreements flagged in the release (studies ranking the same models differently or outliers).",
    schema: z.object({
      settled: z.enum(["open", "settled", "resolved"]).optional(),
      severity: z.string().min(1).optional(),
      system: z.string().min(1).optional(),
      limit: z.number().int().min(1).max(100).optional(),
    }).strict(),
    inputSchema: {
      type: "object",
      properties: {
        settled: { type: "string", enum: ["open", "settled", "resolved"], description: "Filter by open, settled, or resolved state." },
        severity: { type: "string", description: "Optional severity filter (e.g. high, medium, low)." },
        system: { type: "string", description: "Optional model or method record ID filter." },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 20 },
      },
      additionalProperties: false,
    },
    run: ({ settled, severity, system, limit = 20 }) => {
      const { catalogue } = buildCatalogue();
      const listed = contestedList({
        ...(settled ? { settled } : {}),
        ...(severity ? { severity } : {}),
        ...(system ? { system } : {}),
      });
      if (!listed) return { release_id: catalogue.release_id, totals: null, items: [] };
      return {
        release_id: catalogue.release_id,
        totals: listed.totals,
        items: listed.page.items.slice(0, limit).map((d) => ({
          ...d,
          url: siteUrl(discrepancyHref(d.id)),
        })),
      };
    },
  }),

  def({
    name: "get_discrepancy",
    description: "Retrieve a single cross-study discrepancy record with its compared result IDs, studies, and follow-up actions.",
    schema: z.object({
      id: z.string().min(1),
    }).strict(),
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Discrepancy finding ID." },
      },
      required: ["id"],
      additionalProperties: false,
    },
    run: ({ id }) => {
      const { catalogue, query } = buildCatalogue();
      const finding = query.discrepancy(id);
      if (!finding) return { error: `Discrepancy '${id}' not found in release ${catalogue.release_id}` };
      return {
        release_id: catalogue.release_id,
        url: siteUrl(discrepancyHref(finding.id)),
        finding,
      };
    },
  }),

  def({
    name: "get_record",
    description: "Fetch any benchmark database record by its exact ID (model, method, benchmark, protocol, dataset, result, or source).",
    schema: z.object({
      id: z.string().min(1),
    }).strict(),
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Exact record ID." },
      },
      required: ["id"],
      additionalProperties: false,
    },
    run: ({ id }) => {
      const { catalogue, query } = buildCatalogue();
      const record = query.record(id);
      if (!record) return { error: `Record '${id}' not found in release ${catalogue.release_id}` };
      return {
        release_id: catalogue.release_id,
        url: siteUrl(recordHref(record)),
        record,
      };
    },
  }),
];

const EXTRACTED_NOTE = "This is pipeline output as extracted from each paper, separate from the released records the other tools return.";
const EXTRACTED_TABLE_NAMES = Object.keys(EXTRACTED_TABLES) as [ExtractedTable, ...ExtractedTable[]];

TOOLS.push(
  def({
    name: "extracted_data_info",
    description: `Describe the extracted pipeline data published with this deployment: when and from which code it was made, its tables with row counts, and what made each stage version. ${EXTRACTED_NOTE}`,
    schema: z.object({}).strict(),
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    run: () => extractedInfo(),
  }),
  def({
    name: "list_extracted_papers",
    description: `List the papers the pipeline has extracted data from, with the stages each has. ${EXTRACTED_NOTE}`,
    schema: z.object({
      query: z.string().optional(),
      limit: z.number().int().min(1).max(200).default(25),
      offset: z.number().int().min(0).default(0),
    }).strict(),
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Words that must all be in the paper's id or title (optional)." },
        limit: { type: "integer", minimum: 1, maximum: 200, default: 25 },
        offset: { type: "integer", minimum: 0, default: 0 },
      },
      additionalProperties: false,
    },
    run: (args) => extractedPapers(args),
  }),
  def({
    name: "get_extracted_rows",
    description: `Read rows of one table of the extracted pipeline data or of the archive's index, usually for one paper: ${Object.entries(EXTRACTED_TABLES).map(([name, what]) => `${name} (${what})`).join("; ")}. Every row of a paper carries its work id, stage, stage version and code head; made_by, same_name and the corpus tables are counted over all papers. A row of the row table carries same_as where a field's printed text belongs to a same_name group. ${EXTRACTED_NOTE}`,
    schema: z.object({
      table: z.enum(EXTRACTED_TABLE_NAMES),
      work_id: z.string().optional(),
      text: z.string().optional(),
      limit: z.number().int().min(1).max(200).default(25),
      offset: z.number().int().min(0).default(0),
    }).strict(),
    inputSchema: {
      type: "object",
      properties: {
        table: { type: "string", enum: EXTRACTED_TABLE_NAMES, description: "Which table to read." },
        work_id: { type: "string", description: "Paper id from list_extracted_papers, such as doi:10.1126/sciadv.ady9432 (optional)." },
        text: { type: "string", description: "Keep rows with this text in any field (optional)." },
        limit: { type: "integer", minimum: 1, maximum: 200, default: 25 },
        offset: { type: "integer", minimum: 0, default: 0 },
      },
      required: ["table"],
      additionalProperties: false,
    },
    run: (args) => extractedRows(args),
  }),
  def({
    name: "search_extracted_names",
    description: `Find a name across every paper the pipeline has read: the systems, datasets, benchmarks, metrics and labels it found, with how many papers print each and which. ${EXTRACTED_NOTE}`,
    schema: z.object({
      text: z.string().min(1),
      kind: z.string().optional(),
      limit: z.number().int().min(1).max(200).default(25),
      offset: z.number().int().min(0).default(0),
    }).strict(),
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Words that must all be in the name." },
        kind: { type: "string", description: "Keep one kind, such as system, dataset, benchmark, metric or label (optional)." },
        limit: { type: "integer", minimum: 1, maximum: 200, default: 25 },
        offset: { type: "integer", minimum: 0, default: 0 },
      },
      required: ["text"],
      additionalProperties: false,
    },
    run: (args) => extractedNames(args),
  }),
);

const TOOL_MAP = new Map(TOOLS.map((t) => [t.name, t]));

function releaseHeader(): Record<string, string> {
  try {
    return { "X-Rewire-Data-Release": buildCatalogue().catalogue.release_id };
  } catch {
    return {};
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
      ...releaseHeader(),
    },
  });
}

function rpcError(id: string | number | null, code: number, message: string, status = 200): Response {
  return jsonResponse({ jsonrpc: "2.0", id, error: { code, message } }, status);
}

const RpcSchema = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number()]).nullable().optional(),
  method: z.string().min(1),
  params: z.unknown().optional(),
});

export function handleMcpOptions(): Response {
  return new Response(null, { status: 204, headers: { ...CORS_HEADERS, ...releaseHeader() } });
}

export function handleMcpGet(): Response {
  const { catalogue } = buildCatalogue();
  return jsonResponse({
    name: MCP_SERVER_NAME,
    version: MCP_SERVER_VERSION,
    transport: "streamable-http",
    endpoint: MCP_ENDPOINT,
    read_only: true,
    release_id: catalogue.release_id,
    protocol_versions: SUPPORTED_PROTOCOLS,
    tools: TOOLS.map((t) => t.name),
    docs: siteUrl("/agents/"),
  });
}

export async function handleMcpRequest(request: Request): Promise<Response> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return rpcError(null, -32700, "Parse error: invalid JSON body", 400);
  }

  const parsed = RpcSchema.safeParse(raw);
  if (!parsed.success) {
    return rpcError(null, -32600, "Invalid JSON-RPC 2.0 request", 400);
  }

  const { id, method, params } = parsed.data;
  if (id === undefined) {
    // Notification (such as notifications/initialized): accept with 202 and empty body.
    return new Response(null, { status: 202, headers: { ...CORS_HEADERS, ...releaseHeader() } });
  }

  if (method === "initialize") {
    const requested = (params && typeof params === "object" && "protocolVersion" in params)
      ? String((params as { protocolVersion?: unknown }).protocolVersion || "")
      : "";
    const protocolVersion = SUPPORTED_PROTOCOLS.includes(requested as (typeof SUPPORTED_PROTOCOLS)[number])
      ? requested
      : SUPPORTED_PROTOCOLS[0];
    const releaseId = buildCatalogue().catalogue.release_id;
    return jsonResponse({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION },
        instructions: `Read-only Rewire biological AI benchmark database (release ${releaseId}). Use list_use_cases, get_use_case_board, get_model_profile, and list_discrepancies; every value links to its source record. The tools with extracted in their name return pipeline output as extracted from each paper, separate from the released records.`,
      },
    });
  }

  if (method === "ping") {
    return jsonResponse({ jsonrpc: "2.0", id, result: {} });
  }

  if (method === "tools/list") {
    return jsonResponse({
      jsonrpc: "2.0",
      id,
      result: {
        tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
      },
    });
  }

  if (method === "tools/call") {
    const call = z.object({
      name: z.string().min(1),
      arguments: z.unknown().optional(),
    }).safeParse(params);
    if (!call.success) return rpcError(id, -32602, "Invalid params for tools/call", 400);

    const tool = TOOL_MAP.get(call.data.name);
    if (!tool) {
      return jsonResponse({
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [{ type: "text", text: `Unknown tool: ${call.data.name}` }],
        },
      });
    }

    const args = tool.schema.safeParse(call.data.arguments ?? {});
    if (!args.success) {
      return jsonResponse({
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [{ type: "text", text: `Invalid arguments for ${tool.name}: ${args.error.message}` }],
        },
      });
    }

    try {
      const output = await Promise.resolve(tool.run(args.data));
      return jsonResponse({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(output, null, 2) }],
          structuredContent: output,
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return jsonResponse({
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [{ type: "text", text: `Tool ${tool.name} failed: ${message}` }],
        },
      });
    }
  }

  return rpcError(id, -32601, `Method not found: ${method}`);
}

import { gunzipSync } from "node:zlib";
import { recordReference, type CatalogueRecord } from "../shared/omics/catalogue-query";
import { openPreparedCatalogue, type PreparedCatalogue } from "../shared/omics/prepared-catalogue";
import type { ResolvedMapping } from "../shared/omics/use-cases";
import { dataPath, dataPin } from "./data-pin";
import { createUseCaseStore } from "./use-case-store";

/** The pinned release's prepared file: in the image under data/serving, or in a checkout under serving/. */
export function servingFile(): string {
  return dataPath("serving", `catalogue-${dataPin().release_id}.sqlite`);
}

let cached: { file: string; catalogue: PreparedCatalogue } | undefined;

/** One read-only handle per server process. Opening is cheap; reads are per request. */
export function preparedCatalogue(): PreparedCatalogue {
  const file = servingFile();
  if (cached?.file === file) return cached.catalogue;
  const catalogue = openPreparedCatalogue(file);
  if (catalogue.release_id !== dataPin().release_id)
    throw new Error(`Prepared release ${catalogue.release_id} differs from the data pin ${dataPin().release_id}`);
  cached = { file, catalogue };
  return catalogue;
}

// Loaded at runtime so bundlers never try to resolve the built-in.
const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
let useCases: { catalogue: PreparedCatalogue; query: ReturnType<typeof createUseCaseStore> } | undefined;

/** Use-case answers for `catalogue`. For a 2.x pinned release file they come from a
 * store that parses one use case at a time (lib/use-case-store.ts), instead of the
 * file reader's full parse of every use case's evidence. 3.x files, and other
 * readers such as test fixtures, answer themselves. */
export function preparedUseCases(catalogue: PreparedCatalogue): ReturnType<PreparedCatalogue["useCases"]> {
  // 3.x files store use cases as rows, which the file reader already reads one at a time.
  if (cached?.catalogue !== catalogue || catalogue.meta("serving_contract_version")?.split(".")[0] !== "2") return catalogue.useCases();
  if (useCases?.catalogue !== catalogue) {
    const db = new DatabaseSync(cached.file, { readOnly: true });
    try {
      const row = db.prepare("SELECT value FROM blobs WHERE key = ?").get("use_cases") as { value: Uint8Array } | undefined;
      if (!row) throw new Error("Prepared release lacks use_cases");
      useCases = { catalogue, query: createUseCaseStore(row.value) };
    } finally {
      db.close();
    }
  }
  return useCases.query;
}

/**
 * Decodes only the active mapping fields needed by `useCaseSummaries` (skipping sources,
 * pagination budgets, and unneeded result links) across all use cases in one shared record pass.
 * Returns null for non-3.x files or test fixtures so callers fall back to `accumulateUseCaseDetail`.
 */
export function preparedUseCaseSummaryMappings(catalogue: PreparedCatalogue): Map<string, ResolvedMapping[]> | null {
  if (cached?.catalogue !== catalogue || catalogue.meta("serving_contract_version")?.split(".")[0] !== "3") return null;
  const db = new DatabaseSync(cached.file, { readOnly: true });
  try {
    const unzip = (gz: Uint8Array) => JSON.parse(gunzipSync(gz).toString("utf8")) as unknown;
    const recordStmt = db.prepare("SELECT gz FROM records WHERE id = ?");
    const seen = new Map<string, CatalogueRecord | null>();
    const refSeen = new Map<string, CatalogueRecord | null>();
    const load = (id: string): CatalogueRecord | null => {
      if (!seen.has(id)) {
        const row = recordStmt.get(id) as { gz: Uint8Array } | undefined;
        seen.set(id, row ? (unzip(row.gz) as CatalogueRecord) : null);
      }
      return seen.get(id)!;
    };
    const decode = (item: unknown): unknown => {
      if (Array.isArray(item)) return item.map(decode);
      if (!item || typeof item !== "object") return item;
      const obj = item as Record<string, unknown>;
      const keys = Object.keys(obj);
      if (keys.length === 1 && keys[0] === "$r") return load(obj.$r as string);
      if (keys.length === 1 && keys[0] === "$ref") {
        const id = obj.$ref as string;
        if (!refSeen.has(id)) {
          const full = load(id);
          refSeen.set(id, full ? recordReference(full) : null);
        }
        return refSeen.get(id);
      }
      const out: Record<string, unknown> = {};
      for (const k of keys) out[k] = decode(obj[k]);
      return out;
    };

    const rows = db.prepare("SELECT key, gz FROM use_case_entries WHERE section = ?").all("mappings") as { key: string; gz: Uint8Array }[];
    const result = new Map<string, ResolvedMapping[]>();
    for (const row of rows) {
      const rawMappings = unzip(row.gz) as (ResolvedMapping & { evaluations?: unknown[] })[];
      const mapped: ResolvedMapping[] = rawMappings.map((m) => {
        const active = m.lifecycle === "active";
        const held = !active && !["withdrawn", "superseded"].includes(m.lifecycle);
        if (!active && !held) return m;
        if (!active) return { ...m, protocol: decode(m.protocol) as ResolvedMapping["protocol"], evaluations: [] };
        return {
          ...m,
          protocol: decode(m.protocol) as ResolvedMapping["protocol"],
          evaluations: (m.evaluations || []).map((ev) => {
            const e = ev as ResolvedMapping["evaluations"][number];
            return {
              ...e,
              evaluation: decode(e.evaluation) as ResolvedMapping["evaluations"][number]["evaluation"],
              configurations: decode(e.configurations) as ResolvedMapping["evaluations"][number]["configurations"],
              results: (e.results || []).map((res) => ({
                ...res,
                result: decode(res.result) as ResolvedMapping["evaluations"][number]["results"][number]["result"],
              })),
            };
          }),
        };
      });
      result.set(row.key, mapped);
    }
    return result;
  } finally {
    db.close();
  }
}

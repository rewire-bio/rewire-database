import { describe, expect, it } from "vitest";
import { GET, OPTIONS, POST } from "../app/mcp/route";
import { buildCatalogue } from "../lib/catalogue-build";
import { MCP_SERVER_NAME, SUPPORTED_PROTOCOLS } from "../lib/mcp-server";

function postRpc(body: unknown) {
  return POST(new Request("https://benchmarks.rewirebio.io/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
}

async function callTool(name: string, args?: Record<string, unknown>, id = 1) {
  const res = await postRpc({
    jsonrpc: "2.0",
    id,
    method: "tools/call",
    params: { name, ...(args ? { arguments: args } : {}) },
  });
  expect(res.status).toBe(200);
  expect(res.headers.get("Cache-Control")).toBe("no-store");
  return res.json() as Promise<{ jsonrpc: "2.0"; id: number; result: { isError?: boolean; structuredContent?: Record<string, unknown>; content: { type: string; text: string }[] } }>;
}

describe("hosted read-only /mcp server", () => {
  const { catalogue } = buildCatalogue();

  it("answers GET discovery and OPTIONS CORS preflight uncached with current release header", async () => {
    const preflight = OPTIONS();
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe("*");

    const infoRes = GET();
    expect(infoRes.status).toBe(200);
    expect(infoRes.headers.get("Cache-Control")).toBe("no-store");
    expect(infoRes.headers.get("X-Rewire-Data-Release")).toBe(catalogue.release_id);
    const info = await infoRes.json();
    expect(info.name).toBe(MCP_SERVER_NAME);
    expect(info.transport).toBe("streamable-http");
    expect(info.read_only).toBe(true);
    expect(info.release_id).toBe(catalogue.release_id);
    expect(info.tools).toHaveLength(12);
  });

  it("handles initialize, notifications/initialized, ping, and tools/list", async () => {
    const init = await (await postRpc({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: SUPPORTED_PROTOCOLS[1], clientInfo: { name: "test", version: "1.0" } },
    })).json();
    expect(init.result.protocolVersion).toBe(SUPPORTED_PROTOCOLS[1]);
    expect(init.result.serverInfo.name).toBe(MCP_SERVER_NAME);
    expect(init.result.capabilities.tools).toEqual({});

    const fallbackInit = await (await postRpc({
      jsonrpc: "2.0",
      id: 2,
      method: "initialize",
      params: { protocolVersion: "2099-01-01" },
    })).json();
    expect(fallbackInit.result.protocolVersion).toBe(SUPPORTED_PROTOCOLS[0]);

    const notif = await postRpc({ jsonrpc: "2.0", method: "notifications/initialized" });
    expect(notif.status).toBe(202);

    const ping = await (await postRpc({ jsonrpc: "2.0", id: 3, method: "ping" })).json();
    expect(ping.result).toEqual({});

    const list = await (await postRpc({ jsonrpc: "2.0", id: 4, method: "tools/list" })).json();
    expect(list.result.tools.map((t: { name: string }) => t.name)).toEqual([
      "release_info",
      "list_use_cases",
      "get_use_case_board",
      "search_catalogue",
      "get_model_profile",
      "list_discrepancies",
      "get_discrepancy",
      "get_record",
      "extracted_data_info",
      "list_extracted_papers",
      "get_extracted_rows",
      "search_extracted_names",
    ]);
  });

  it("executes all 8 read-only database tools against the pinned release", async () => {
    const rel = await callTool("release_info");
    expect(rel.result.structuredContent?.release_id).toBe(catalogue.release_id);

    const useCases = await callTool("list_use_cases", { query: "missense", limit: 5 });
    expect((useCases.result.structuredContent?.total as number)).toBeGreaterThan(0);

    const board = await callTool("get_use_case_board", { slug: "protein-variant-effect-prediction" });
    expect(board.result.structuredContent?.slug).toBe("protein-variant-effect-prediction");
    expect((board.result.structuredContent?.ranked as unknown[]).length).toBeGreaterThan(0);

    const search = await callTool("search_catalogue", { kind: "model", query: "AlphaFold", limit: 5 });
    expect((search.result.structuredContent?.items as unknown[]).length).toBeGreaterThan(0);

    const profile = await callTool("get_model_profile", { query: "AlphaFold 3" });
    expect(profile.result.structuredContent?.id).toBe("discovery-model-alphafold-3");
    expect((profile.result.structuredContent?.boards as unknown[]).length).toBeGreaterThan(0);

    const discrepancies = await callTool("list_discrepancies", { settled: "open", limit: 3 });
    const items = discrepancies.result.structuredContent?.items as { id: string }[];
    expect(items.length).toBeGreaterThan(0);

    const discrepancy = await callTool("get_discrepancy", { id: items[0].id });
    expect((discrepancy.result.structuredContent?.finding as { id: string }).id).toBe(items[0].id);

    const rec = await callTool("get_record", { id: "discovery-model-alphafold-3" });
    expect((rec.result.structuredContent?.record as { id: string }).id).toBe("discovery-model-alphafold-3");
  });

  it("returns clean JSON-RPC and MCP error responses on bad input or unknown lookups", async () => {
    const badJson = await POST(new Request("https://benchmarks.rewirebio.io/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad",
    }));
    expect(badJson.status).toBe(400);
    expect((await badJson.json()).error.code).toBe(-32700);

    const badReq = await postRpc({ method: "ping" });
    expect(badReq.status).toBe(400);
    expect((await badReq.json()).error.code).toBe(-32600);

    const badMethod = await postRpc({ jsonrpc: "2.0", id: 9, method: "resources/list" });
    expect(badMethod.status).toBe(200);
    expect((await badMethod.json()).error.code).toBe(-32601);

    const unknownTool = await callTool("delete_everything");
    expect(unknownTool.result.isError).toBe(true);

    const invalidArgs = await callTool("release_info", { unexpected: true });
    expect(invalidArgs.result.isError).toBe(true);

    const missingBoard = await callTool("get_use_case_board", { slug: "does-not-exist" });
    expect(missingBoard.result.structuredContent?.error).toContain("No cross-study board found");
  });

  it("returns an MCP error result instead of throwing when a tool throws", async () => {
    const { extractedInfo } = await import("../lib/extracted");
    void extractedInfo;
    const realRoot = process.env.REWIRE_DATA_ROOT;
    const fs = await import("node:fs");
    const os = await import("node:os");
    const path = await import("node:path");
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-bad-extracted-"));
    fs.mkdirSync(path.join(root, "extracted"));
    const dbPath = path.join(root, "extracted", "extracted-2026-12-25-cccccccccccc.sqlite");
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
    const db = new DatabaseSync(dbPath);
    db.exec("CREATE TABLE meta(key, value); INSERT INTO meta VALUES ('schema_version', '999')");
    db.close();
    process.env.REWIRE_DATA_ROOT = root;
    try {
      const res = await callTool("extracted_data_info");
      expect(res.result.isError).toBe(true);
      expect(res.result.content[0].text).toContain("Tool extracted_data_info failed:");
      expect(res.result.content[0].text).toContain("schema 999");
    } finally {
      if (realRoot === undefined) delete process.env.REWIRE_DATA_ROOT;
      else process.env.REWIRE_DATA_ROOT = realRoot;
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

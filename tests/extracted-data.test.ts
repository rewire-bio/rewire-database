import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { POST } from "../app/mcp/route";
import { EXTRACTED_TABLES, extractedFile, extractedInfo, extractedNames, extractedPapers, extractedRows } from "../lib/extracted";

// Written by `pipeline export` in rewire-benchmark-data from its own test root
// (kb/pipeline/tests/test_serve.py), so the reader is tested against the real writer.
const FIXTURE = path.join(__dirname, "fixtures/extracted/extracted-2026-12-25-aaaaaaaaaaaa.sqlite");
const PAPER = "doi:10.1/x";
const realRoot = process.env.REWIRE_DATA_ROOT;
const realPin = process.env.REWIRE_DATA_PIN;

function useRoot(withFile: boolean) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "extracted-"));
  if (withFile) {
    fs.mkdirSync(path.join(root, "extracted"));
    fs.copyFileSync(FIXTURE, path.join(root, "extracted", path.basename(FIXTURE)));
    fs.writeFileSync(path.join(root, "extracted", "notes.txt"), "not a data file");
  }
  process.env.REWIRE_DATA_ROOT = root;
  return root;
}

async function callTool(name: string, args: Record<string, unknown> = {}) {
  const res = await POST(new Request("https://benchmarks.rewirebio.io/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  }));
  return (await res.json()).result as { isError?: boolean; structuredContent: Record<string, unknown> };
}

afterEach(() => {
  if (realRoot === undefined) delete process.env.REWIRE_DATA_ROOT;
  else process.env.REWIRE_DATA_ROOT = realRoot;
  if (realPin === undefined) delete process.env.REWIRE_DATA_PIN;
  else process.env.REWIRE_DATA_PIN = realPin;
});

describe("extracted pipeline data", () => {
  it("says so when no file is published, and reads nothing", () => {
    useRoot(false);
    expect(extractedFile()).toBeNull();
    for (const answer of [extractedInfo(), extractedPapers({}), extractedRows({ table: "value" }), extractedNames({ text: "model" })])
      expect(answer).toMatchObject({ available: false });
  });

  it("describes the file: where it came from, its tables and what made each stage version", () => {
    const root = useRoot(true);
    expect(extractedFile()).toBe(path.join(root, "extracted", path.basename(FIXTURE)));
    const info = extractedInfo() as Record<string, any>;
    expect(info).toMatchObject({ available: true, schema_version: "1", head: "a".repeat(40), quote_limit: "300" });
    expect(info.what).toContain("Separate from the released records");
    // every table but the ones this file was written before
    expect(Object.keys(info.tables)).toEqual(Object.keys(EXTRACTED_TABLES).filter((name) => !["same_name", "archive_work", "archive_file", "corpus_same"].includes(name)));
    expect(info.tables.value.rows).toBe(4);
    expect(info.tables.record.rows).toBe(2);
    expect(info.made_by.map((r: any) => r.stage)).toContain("extract");
  });

  it("lists papers by id or title with their stages", () => {
    useRoot(true);
    const all = extractedPapers({}) as any;
    expect(all.total).toBe(2);
    expect(all.papers.map((p: any) => p.work_id)).toEqual(["doi:10.1/Other_Paper", PAPER]);
    expect(all.papers[1].stages).toEqual(["archive", "mentions", "extract", "read", "cast", "link", "records", "compare", "rows"]);
    expect((extractedPapers({ query: "second" }) as any).papers).toMatchObject([{ work_id: "doi:10.1/Other_Paper", title: "Second" }]);
    expect((extractedPapers({ query: "100%_" }) as any).total).toBe(0);
    expect((extractedPapers({ limit: 1, offset: 1 }) as any).papers).toHaveLength(1);
  });

  it("reads the rows of a table for a paper, with lists and objects as values", () => {
    useRoot(true);
    const values = extractedRows({ table: "value", work_id: PAPER.toUpperCase() }) as any;
    expect(values.total).toBe(3);
    expect(values.rows[0]).toMatchObject({ work_id: PAPER, stage: "extract", version: "v1", head: "a".repeat(40), pred_id: "v1", value: "0.91", labels: ["A", "AUROC"] });
    expect((extractedRows({ table: "value", work_id: PAPER, text: "samples" }) as any).rows.map((r: any) => r.pred_id)).toEqual(["v3"]);
    expect((extractedRows({ table: "link", work_id: PAPER }) as any).rows[0]).toMatchObject({ pred_id: "v1", system: "model-a", named: "Model A" });
    // a record is as the pipeline stored it, with its status and no added marks
    const records = extractedRows({ table: "record", work_id: PAPER }) as any;
    expect(records.rows.map((r: any) => [r.id, r.status])).toEqual([["model-a", "needs_review"], ["r1", "needs_review"]]);
    expect(Object.keys(records.rows[0])).toEqual(["work_id", "stage", "version", "head", "id", "kind", "name", "status", "source_ids", "links", "attributes"]);
    expect((extractedRows({ table: "comparison", work_id: PAPER }) as any).rows[0].pinned).toEqual({ reproduced: 1 });
    expect((extractedRows({ table: "made_by", work_id: PAPER }) as any).total).toBeGreaterThan(5);
    expect((extractedRows({ table: "value", limit: 2, offset: 3 }) as any).rows).toHaveLength(1);
    expect(extractedRows({ table: "sqlite_master" as never })).toMatchObject({ error: expect.stringContaining("Unknown table") });
  });

  it("reads the names counted over all papers and the rows of a schema", () => {
    useRoot(true);
    const names = extractedRows({ table: "corpus_name", work_id: PAPER }) as any;
    expect(names.rows.map((r: any) => [r.key, r.name, r.papers, r.held])).toEqual([["modela", "Model  A", 3, 1], ["proteindatabank", "PDB", 2, 0]]);
    expect((extractedRows({ table: "corpus_holds" }) as any).rows).toMatchObject([{ key: "modela", record: "model-a" }]);
    expect((extractedRows({ table: "corpus_short", text: "pdb" }) as any).rows).toMatchObject([{ short: "pdb", key: "proteindatabank" }]);
    // a mention carries the key its name is counted under
    expect((extractedRows({ table: "mention", text: "proteindatabank" }) as any).total).toBeGreaterThan(1);
    expect((extractedRows({ table: "row", work_id: PAPER }) as any).rows).toMatchObject([
      { schema: "scores", table: "score", fields: { value: "0.91", data: "Set F" }, not_from_a_cell: { data: "figure" } }]);
    expect((extractedRows({ table: "value", text: "100%_" }) as any).total).toBe(0);
  });

  it("serves the names a curation run said are one thing, and says so on the rows that print them", () => {
    const root = useRoot(true);
    expect(extractedRows({ table: "same_name" })).toMatchObject({ error: expect.stringContaining("before the 'same_name' table existed") });
    expect((extractedRows({ table: "row", work_id: PAPER }) as any).rows[0].same_as).toBeUndefined();
    // The table as kb/pipeline/export.py creates it (rewire-benchmark-data PR 954).
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
    const db = new DatabaseSync(path.join(root, "extracted", path.basename(FIXTURE)));
    db.exec(`CREATE TABLE same_name(schema, kind, entity, printed, why, head);
      INSERT INTO same_name VALUES ('scores', 'dataset', 'Set F', 'Set F', 'one set', 'h'), ('scores', 'dataset', 'Set F', 'F set', 'one set', 'h'),
        ('other', 'metric', 'score', '0.91', 'another schema', 'h')`);
    db.close();
    expect((extractedInfo() as any).tables.same_name.rows).toBe(3);
    expect((extractedRows({ table: "same_name", work_id: PAPER, text: "one set" }) as any).rows).toMatchObject([{ printed: "Set F" }, { schema: "scores", entity: "Set F", printed: "F set", why: "one set" }]);
    expect((extractedRows({ table: "row", work_id: PAPER }) as any).rows[0].same_as).toEqual({ data: { entity: "Set F", kind: "dataset" } });
  });

  it("serves the archive's index: every work and its files, by work or by words", () => {
    const root = useRoot(true);
    expect(extractedRows({ table: "archive_work" })).toMatchObject({ error: expect.stringContaining("before the 'archive_work' table existed") });
    // The tables as kb/pipeline/export.py creates them.
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
    const db = new DatabaseSync(path.join(root, "extracted", path.basename(FIXTURE)));
    db.exec(`CREATE TABLE archive_work(work_id, kind, title, year, roles, licences, flags, code_repositories, also_known_as, head);
      CREATE TABLE archive_file(work_id, sha256, name, path, role, media_type, bytes, origin, licence, head);
      INSERT INTO archive_work VALUES ('${PAPER}', 'article', 'A paper', 2025, '["article-xml"]', '["CC-BY-4.0"]', '[]', '[{"url":"https://github.com/a/b"}]', '["pmc:PMC1"]', 'h'),
        ('doi:10.1/unread', 'dataset', 'A deposit nothing has read', 2024, '["data"]', '[]', '[]', '[]', '[]', 'h');
      INSERT INTO archive_file VALUES ('${PAPER}', 'aa', 'article.xml', 'archive/x/v1/article.xml', 'article-xml', 'application/xml', 10, 'publisher', 'CC-BY-4.0', 'h'),
        ('doi:10.1/unread', 'bb', 'data.csv', 'archive/y/v1/data.csv', 'data', 'text/csv', 5, 'zenodo', '', 'h')`);
    db.close();
    expect((extractedInfo() as any).tables.archive_work.rows).toBe(2);
    expect((extractedRows({ table: "archive_work", text: "nothing has read" }) as any).rows).toMatchObject([{ work_id: "doi:10.1/unread", kind: "dataset", roles: ["data"] }]);
    expect((extractedRows({ table: "archive_work", work_id: PAPER }) as any).rows).toMatchObject([
      { title: "A paper", year: 2025, code_repositories: [{ url: "https://github.com/a/b" }], also_known_as: ["pmc:PMC1"] }]);
    expect((extractedRows({ table: "archive_file", work_id: PAPER }) as any).rows).toMatchObject([{ sha256: "aa", role: "article-xml", bytes: 10 }]);
    expect((extractedRows({ table: "archive_file", text: "text/csv" }) as any).total).toBe(1);
  });

  it("still reads a file written before the later tables existed", () => {
    const root = useRoot(true);
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
    const db = new DatabaseSync(path.join(root, "extracted", path.basename(FIXTURE)));
    db.exec("DROP TABLE corpus_name; DROP TABLE row");
    db.close();
    const info = extractedInfo() as any;
    expect(Object.keys(info.tables)).not.toContain("corpus_name");
    expect(info.tables.corpus_holds.rows).toBe(1);
    expect(extractedRows({ table: "row" })).toMatchObject({ error: expect.stringContaining("before the 'row' table existed") });
    expect((extractedRows({ table: "value" }) as any).total).toBe(4);
  });

  it("finds a name across papers", () => {
    useRoot(true);
    const found = extractedNames({ text: "model a" }) as any;
    expect(found.names[0]).toMatchObject({ name: "Model A", papers: 2, work_ids: ["doi:10.1/Other_Paper", PAPER] });
    expect((extractedNames({ text: "model a", kind: "named system" }) as any).names).toMatchObject([{ kind: "named system", stages: ["link"] }]);
    expect((extractedNames({ text: 'clin"var' }) as any).names).toMatchObject([{ name: "ClinVar", kind: "dataset" }]);
    expect(extractedNames({ text: "  " })).toMatchObject({ error: expect.any(String) });
    expect((extractedNames({ text: "model a", limit: 1, offset: 1 }) as any).names).toHaveLength(1);
  });

  it("refuses a file of another schema", () => {
    const root = useRoot(true);
    const other = path.join(root, "extracted", "extracted-2026-12-25-bbbbbbbbbbbb.sqlite");
    fs.copyFileSync(FIXTURE, other);
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
    const db = new DatabaseSync(other);
    db.exec("UPDATE meta SET value = '2' WHERE key = 'schema_version'");
    db.close();
    expect(() => extractedInfo()).toThrow("schema 2 is not the supported 1");
  });

  it("is offered by /mcp as pipeline output, apart from the released records", async () => {
    useRoot(true);
    const info = await callTool("extracted_data_info");
    expect(info.structuredContent).toMatchObject({ available: true });
    expect((await callTool("list_extracted_papers", { query: "paper" })).structuredContent.total).toBe(2);
    expect((await callTool("get_extracted_rows", { table: "member", work_id: PAPER })).structuredContent.rows).toMatchObject([{ name: "Model A", printed: ["A"] }]);
    expect((await callTool("search_extracted_names", { text: "BEND" })).structuredContent.total).toBe(1);
    expect((await callTool("get_extracted_rows", { table: "eval" })).isError).toBe(true);
    const list = await (await POST(new Request("https://benchmarks.rewirebio.io/mcp", {
      method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
    }))).json();
    const extracted = list.result.tools.filter((t: { name: string }) => t.name.includes("extracted"));
    expect(extracted.map((t: { name: string }) => t.name)).toEqual(["extracted_data_info", "list_extracted_papers", "get_extracted_rows", "search_extracted_names"]);
    for (const tool of extracted) expect(tool.description).toContain("separate from the released records");
  });

  it("fails closed when a pinned extracted file is missing and keeps bracketed plain text as strings", () => {
    const root = useRoot(true);
    process.env.REWIRE_DATA_PIN = JSON.stringify({
      extracted: { file: "extracted-2026-12-30-bbbbbbbbbbbb.sqlite" },
    });
    expect(extractedFile()).toBeNull();
    delete process.env.REWIRE_DATA_PIN;
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
    const db = new DatabaseSync(path.join(root, "extracted", path.basename(FIXTURE)));
    db.exec(`INSERT INTO paper(work_id, stage, version, head, title, kind) VALUES ('doi:10.1/retracted', 'archive', 'v1', '${"a".repeat(40)}', '["Retracted"]', 'paper')`);
    db.close();
    const found = (extractedPapers({ query: "retracted" }) as any).papers;
    expect(found).toMatchObject([{ work_id: "doi:10.1/retracted", title: '["Retracted"]' }]);
  });

  it("is read by the /mcp tools only: pages, boards and the API never import it (rule P14)", () => {
    const importers: string[] = [];
    const walk = (directory: string) => {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const name = path.join(directory, entry.name);
        if (entry.isDirectory()) walk(name);
        else if (/\.(ts|tsx|mjs)$/.test(entry.name) && /from ["'][^"']*\/extracted["']/.test(fs.readFileSync(name, "utf8"))) importers.push(path.relative(process.cwd(), name));
      }
    };
    for (const directory of ["app", "components", "lib", "shared", "scripts", "cloudflare"]) if (fs.existsSync(directory)) walk(directory);
    expect(importers).toEqual(["lib/mcp-server.ts"]);
  });
});

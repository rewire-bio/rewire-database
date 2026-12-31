import fs from "node:fs";
import { dataPath } from "./data-pin";

/**
 * The pipeline's extracted data: one SQLite file written by `pipeline export` in
 * rewire-bio/rewire-benchmark-data (kb/pipeline/export.py, specification rule P14).
 * It is pipeline output, published beside the pinned release and apart from it:
 * pages, boards, comparisons and discrepancy checks never read it. Only the /mcp
 * tools in lib/mcp-server.ts do.
 */
export const EXTRACTED_DIRECTORY = "extracted";
export const EXTRACTED_FILE = /^extracted-\d{4}-\d{2}-\d{2}-[a-f0-9]{12}\.sqlite$/;
export const EXTRACTED_SCHEMA_VERSION = "1";

/** The tables of the file and what a row of each is. Any other name is refused. */
export const EXTRACTED_TABLES = {
  paper: "a paper with stored pipeline output: title and kind",
  archive_work: "a work the archive holds, with or without pipeline output: kind, title, year, the roles of its files, licences, flags, links to code and the ids merged into it",
  archive_file: "a file of an archived work: sha256, name, archive path, role, media type, bytes, origin and licence (the file itself is not served)",
  output: "a stage output a paper has: stage, version, status and when it was made",
  value: "a value extracted from a paper as printed, with its labels and the address of the place that prints it",
  link: "the record the linker chose for a value: system, benchmark and dataset",
  fate: "what the records stage did with a value",
  record: "a record the pipeline wrote, as stored, with its status",
  mention: "a name a paper prints, with how often and as what",
  reading: "a table reading: whether the table reports results, and its blocks of cells",
  member: "a system a paper evaluates, with its printed spellings",
  data: "a benchmark, dataset or named part a paper reports results on",
  comparison: "the pipeline's records for a paper against the stored ones",
  row: "a row a schema file's table was filled with from a paper: fields as printed, with their addresses",
  made_by: "what made a stage version: commit, settings and contract",
  corpus_name: "a tagged name counted over every paper: its key, the spelling printed most, kind, papers, mentions, and whether a record holds it",
  corpus_holds: "a spelling a stored record holds, by the key names are counted under",
  corpus_short: "a short form papers define with one long form, and the key it is counted under",
  same_name: "a spelling the rows of a schema print (printed) and the name its group goes by (entity): the curation run said they denote one thing, and why",
  corpus_same: "a spelling counted across papers (key) and the name its group goes by (entity): the whole-corpus pass said they denote one thing, and why",
} as const;
/** Tables counted over all papers: their rows belong to no one paper. */
const ACROSS_PAPERS = new Set<string>(["made_by", "corpus_name", "corpus_holds", "corpus_short", "same_name", "corpus_same"]);
/** Tables a file written before they existed may lack; such a file is still read. */
const LATER_TABLES = new Set<string>(["archive_work", "archive_file", "row", "corpus_name", "corpus_holds", "corpus_short", "same_name", "corpus_same"]);
export type ExtractedTable = keyof typeof EXTRACTED_TABLES;

type Row = Record<string, unknown>;
interface Statement { all(...args: (string | number)[]): Row[]; get(...args: (string | number)[]): Row | undefined }
interface Database { prepare(sql: string): Statement; close(): void }

// Loaded at runtime so bundlers never try to resolve the built-in.
const { DatabaseSync } = process.getBuiltinModule("node:sqlite");

let cachedFile: { root: string; pinRaw: string; file: string | null } | undefined;

function pinnedExtractedName(): string | null {
  try {
    const raw = process.env.REWIRE_DATA_PIN ?? fs.readFileSync(dataPath("benchmark-data.lock.json"), "utf8");
    const parsed = JSON.parse(raw) as { extracted?: { file?: unknown } };
    const name = typeof parsed?.extracted?.file === "string" ? parsed.extracted.file : "";
    return EXTRACTED_FILE.test(name) ? name : null;
  } catch {
    return null;
  }
}

/** The one extracted-data file of this deployment, or null when none is published with it. */
export function extractedFile(): string | null {
  const root = process.env.REWIRE_DATA_ROOT || process.cwd();
  const pinRaw = process.env.REWIRE_DATA_PIN ?? "";
  if (cachedFile && cachedFile.root === root && cachedFile.pinRaw === pinRaw) return cachedFile.file;
  const directory = dataPath(EXTRACTED_DIRECTORY);
  if (!fs.existsSync(directory)) {
    cachedFile = { root, pinRaw, file: null };
    return null;
  }
  const pinned = pinnedExtractedName();
  if (pinned) {
    const candidate = `${directory}/${pinned}`;
    const resolved = fs.existsSync(candidate) ? candidate : null;
    cachedFile = { root, pinRaw, file: resolved };
    return resolved;
  }
  const names = fs.readdirSync(directory).filter((name) => EXTRACTED_FILE.test(name)).sort();
  const resolved = names.length ? `${directory}/${names[names.length - 1]}` : null;
  cachedFile = { root, pinRaw, file: resolved };
  return resolved;
}

let cached: { file: string; db: Database } | undefined;

function open(): Database | null {
  const file = extractedFile();
  if (!file) return null;
  if (cached?.file === file) return cached.db;
  cached?.db.close();
  cached = undefined;
  const db = new DatabaseSync(file, { readOnly: true }) as unknown as Database;
  const version = db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get()?.value;
  if (version !== EXTRACTED_SCHEMA_VERSION) {
    db.close();
    throw new Error(`Extracted data schema ${String(version)} is not the supported ${EXTRACTED_SCHEMA_VERSION}`);
  }
  cached = { file, db };
  return db;
}

const holds = (db: Database, table: string) =>
  !LATER_TABLES.has(table) || !!db.prepare("SELECT 1 AS n FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);

export const NOT_PUBLISHED = {
  available: false,
  message: "No extracted pipeline data is published with this deployment yet. The released records are available through the other tools.",
} as const;

/** Exact columns that kb/pipeline/export.py writes as JSON text (never parse free-text columns). */
const JSON_COLUMNS = new Set([
  "labels", "address", "records", "blocks", "printed", "evidence",
  "source_ids", "links", "attributes", "pinned", "results", "lacking",
  "fields", "addresses", "not_from_a_cell", "given_as_text",
  "roles", "licences", "flags", "code_repositories", "also_known_as",
  "contract", "settings",
]);

/** A stored JSON column parsed back into a value; plain-text columns stay untouched strings. */
function parsed(key: string, value: unknown): unknown {
  if (!JSON_COLUMNS.has(key) || typeof value !== "string" || !/^[[{]/.test(value)) return value;
  try { return JSON.parse(value); } catch { return value; }
}

const row = (found: Row): Row => Object.fromEntries(Object.entries(found).map(([key, value]) => [key, parsed(key, value)]));

/**
 * A schema row with `same_as`: for each field whose printed text the curation run grouped with other
 * spellings, the name the group goes by. Matched as the file states it, by exact text within the schema.
 */
function named(entity: Statement, found: Row): Row {
  const fields = found.fields && typeof found.fields === "object" ? Object.entries(found.fields as Row) : [];
  const same = fields.flatMap(([field, value]) => {
    const group = typeof value === "string" ? entity.get(String(found.schema), value) : undefined;
    return group ? [[field, { entity: group.entity, kind: group.kind }]] : [];
  });
  return same.length ? { ...found, same_as: Object.fromEntries(same) } : found;
}

/** Words as an FTS5 expression: all of them, each taken literally. */
function phrase(text: string): string {
  return text.split(/\s+/).map((word) => word.replaceAll('"', "")).filter(Boolean).map((word) => `"${word}"`).join(" AND ");
}

const page = (limit = 25, offset = 0) => ({ limit: Math.min(Math.max(1, Math.trunc(limit)), 200), offset: Math.max(0, Math.trunc(offset)) });

export function extractedInfo() {
  const db = open();
  if (!db) return NOT_PUBLISHED;
  const meta = Object.fromEntries(db.prepare("SELECT key, value FROM meta").all().map((r) => [String(r.key), r.value]));
  const tables = Object.fromEntries(Object.entries(EXTRACTED_TABLES).filter(([name]) => holds(db, name)).map(([name, what]) =>
    [name, { rows: Number(db.prepare(`SELECT count(*) AS n FROM "${name}"`).get()?.n ?? 0), what }]));
  return { available: true, ...meta, tables, made_by: db.prepare("SELECT * FROM made_by ORDER BY stage, version").all().map(row) };
}

export function extractedPapers({ query = "", limit, offset }: { query?: string; limit?: number; offset?: number }) {
  const db = open();
  if (!db) return NOT_PUBLISHED;
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const where = words.map(() => "lower(p.work_id || ' ' || coalesce(p.title, '')) LIKE ? ESCAPE '\\'").join(" AND ") || "1";
  const like = words.map((word) => `%${word.replace(/[\\%_]/g, "\\$&")}%`);
  const { limit: n, offset: skip } = page(limit, offset);
  const total = Number(db.prepare(`SELECT count(*) AS n FROM paper p WHERE ${where}`).get(...like)?.n ?? 0);
  const papers = db.prepare(
    `SELECT p.work_id, p.title, p.kind, (SELECT group_concat(stage) FROM (SELECT stage FROM output o WHERE o.work_id = p.work_id ORDER BY rowid)) AS stages
     FROM paper p WHERE ${where} ORDER BY p.work_id LIMIT ? OFFSET ?`).all(...like, n, skip)
    .map((r) => ({ ...r, stages: String(r.stages ?? "").split(",").filter(Boolean) }));
  return { available: true, total, limit: n, offset: skip, papers };
}

export function extractedRows({ table, work_id, text = "", limit, offset }:
  { table: ExtractedTable; work_id?: string; text?: string; limit?: number; offset?: number }) {
  const db = open();
  if (!db) return NOT_PUBLISHED;
  if (!Object.hasOwn(EXTRACTED_TABLES, table)) return { error: `Unknown table '${table}'. Tables: ${Object.keys(EXTRACTED_TABLES).join(", ")}` };
  if (!holds(db, table)) return { error: `The published file was written before the '${table}' table existed.` };
  const { limit: n, offset: skip } = page(limit, offset);
  // Filtered and paged in SQL: a table can hold tens of thousands of rows.
  const columns = db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all().map((r) => `"${String(r.name)}"`);
  const where: string[] = [];
  const args: string[] = [];
  if (work_id && !ACROSS_PAPERS.has(table)) { where.push("lower(work_id) = lower(?)"); args.push(work_id); }
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length) {
    const haystack = `lower(${columns.map((c) => `coalesce(${c}, '')`).join(" || ' ' || ")})`;
    for (const word of words) {
      where.push(`${haystack} LIKE ? ESCAPE '\\'`);
      args.push(`%${word.replace(/[\\%_]/g, "\\$&")}%`);
    }
  }
  const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = Number(db.prepare(`SELECT count(*) AS n FROM "${table}" ${clause}`).get(...args)?.n ?? 0);
  // Counted names come most-printed first: by key the list opens with stray numbers.
  const order = table === "corpus_name" ? "papers DESC, mentions DESC, key" : "rowid";
  const rows = db.prepare(`SELECT * FROM "${table}" ${clause} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...args, n, skip).map(row);
  if (table === "row" && holds(db, "same_name")) {
    const entity = db.prepare("SELECT entity, kind FROM same_name WHERE schema = ? AND printed = ? ORDER BY rowid LIMIT 1");
    return { available: true, table, total, limit: n, offset: skip, rows: rows.map((r) => named(entity, r)) };
  }
  return { available: true, table, total, limit: n, offset: skip, rows };
}

export function extractedNames({ text, kind, limit, offset }: { text: string; kind?: string; limit?: number; offset?: number }) {
  const db = open();
  if (!db) return NOT_PUBLISHED;
  const match = phrase(text);
  if (!match) return { error: "Give some words to search for." };
  const found = db.prepare(`SELECT text, kind, stage, work_id FROM name WHERE name MATCH ? ${kind ? "AND kind = ?" : ""} ORDER BY rank LIMIT 5000`)
    .all(...(kind ? [match, kind] : [match]));
  const grouped = new Map<string, { name: string; kind: string; stages: Set<string>; papers: Set<string> }>();
  for (const r of found) {
    const key = `${String(r.text).toLowerCase()}\u0000${String(r.kind)}`;
    const entry = grouped.get(key) ?? { name: String(r.text), kind: String(r.kind), stages: new Set(), papers: new Set() };
    entry.stages.add(String(r.stage));
    entry.papers.add(String(r.work_id));
    grouped.set(key, entry);
  }
  const ranked = [...grouped.values()].sort((a, b) =>
    b.papers.size - a.papers.size || a.name.length - b.name.length || a.name.localeCompare(b.name) || a.kind.localeCompare(b.kind));
  const { limit: n, offset: skip } = page(limit, offset);
  return {
    available: true, total: ranked.length, limit: n, offset: skip,
    names: ranked.slice(skip, skip + n).map((e) =>
      ({ name: e.name, kind: e.kind, stages: [...e.stages].sort(), papers: e.papers.size, work_ids: [...e.papers].sort().slice(0, 25) })),
  };
}

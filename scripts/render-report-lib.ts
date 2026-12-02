import { parse, type DefaultTreeAdapterTypes } from "parse5";

type Node = DefaultTreeAdapterTypes.Node;
type Element = DefaultTreeAdapterTypes.Element;
type TextNode = DefaultTreeAdapterTypes.TextNode;
type ParentNode = DefaultTreeAdapterTypes.ParentNode;

export const COMMENT_MARKER = "<!-- rewire-render-report -->";
export const MAX_BLOCKS_PER_LIST = 40;
export const MAX_BLOCK_CHARS = 300;
export const MAX_COMMENT_CHARS = 60_000;

const SKIP_ELEMENTS = new Set(["script", "style", "noscript", "template"]);
const BLOCK_ELEMENTS = new Set([
  "address", "article", "aside", "blockquote", "dd", "details", "dialog",
  "div", "dl", "dt", "fieldset", "figcaption", "figure", "footer", "form",
  "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup", "hr", "li",
  "main", "nav", "ol", "p", "pre", "section", "summary", "table", "thead",
  "tbody", "tfoot", "tr", "ul",
]);
const CONTENT_VOID_ELEMENTS = new Set(["img", "svg", "canvas", "video", "audio", "input", "iframe"]);

export interface HeadingEntry {
  level: 2 | 3;
  text: string;
}

export interface HeadingDiffEntry {
  level: 2 | 3;
  text: string;
  status: "unchanged" | "added" | "removed" | "moved";
}

export interface TableSummary {
  heading: string;
  rows: number;
}

export interface TableDiffEntry {
  label: string;
  prRows: number | null;
  liveRows: number | null;
  delta: number | null;
  status: "unchanged" | "changed" | "added" | "removed";
}

export interface JsonLdItemListSummary {
  name: string | null;
  numberOfItems: number | null;
  firstItems: string[];
}

export interface JsonLdSummary {
  index: number;
  parses: boolean;
  error?: string;
  type?: string;
  itemList?: JsonLdItemListSummary;
}

export interface BrokenFinding {
  kind: "broken-text" | "empty-table" | "empty-heading";
  token?: string;
  detail: string;
}

export interface ExtractedPage {
  isHtml: boolean;
  bytes: number;
  title: string | null;
  metaDescription: string | null;
  h1: string | null;
  headings: HeadingEntry[];
  blocks: string[];
  tables: TableSummary[];
  jsonLd: JsonLdSummary[];
  broken: BrokenFinding[];
}

export interface PageRenderInput {
  path: string;
  prStatus: number;
  prBody: string;
  prContentType?: string;
  liveStatus: number | null;
  liveBody: string | null;
  liveContentType?: string;
  liveError?: string;
}

export interface PageComparison {
  path: string;
  prStatus: number;
  liveStatus: number | null;
  liveError?: string;
  prBytes: number;
  liveBytes: number | null;
  sizeDeltaPercent: number | null;
  pr: ExtractedPage;
  live: ExtractedPage | null;
  statusChanged: boolean;
  titleChanged: boolean;
  metaDescriptionChanged: boolean;
  h1Changed: boolean;
  headingDiff: HeadingDiffEntry[];
  headingsChanged: boolean;
  removedBlocks: string[];
  addedBlocks: string[];
  tableDiff: TableDiffEntry[];
  tablesChanged: boolean;
  jsonLdChanged: boolean;
  jsonLdInvalid: boolean;
  newBroken: BrokenFinding[];
  hasChanges: boolean;
}

export interface ReportBundle {
  liveOrigin: string;
  prReleaseId: string | null;
  liveReleaseId: string | null;
  liveReachable: boolean;
  liveReachableError?: string;
  pages: PageComparison[];
  summaryMarkdown: string;
  fullMarkdown: string;
}

function isElement(node: Node): node is Element {
  return "tagName" in node;
}

function isTextNode(node: Node): node is TextNode {
  return node.nodeName === "#text";
}

function getAttr(el: Element, name: string): string | undefined {
  const lower = name.toLowerCase();
  return el.attrs.find((attr) => attr.name.toLowerCase() === lower)?.value;
}

export function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function collectRawText(node: ParentNode): string {
  let text = "";
  for (const child of node.childNodes) {
    if (isTextNode(child)) text += child.value;
    else if (isElement(child)) text += collectRawText(child);
  }
  return text;
}

function collectVisibleText(node: ParentNode): string {
  let text = "";
  for (const child of node.childNodes) {
    if (isTextNode(child)) {
      text += child.value;
    } else if (isElement(child)) {
      const tag = child.tagName.toLowerCase();
      if (SKIP_ELEMENTS.has(tag)) continue;
      if (tag === "br") {
        text += " ";
        continue;
      }
      const needsSpace = tag === "td" || tag === "th" || BLOCK_ELEMENTS.has(tag);
      if (needsSpace && text && !/\s$/.test(text)) text += " ";
      text += collectVisibleText(child);
      if (needsSpace && text && !/\s$/.test(text)) text += " ";
    }
  }
  return text;
}

function findElement(root: ParentNode, tagName: string): Element | null {
  for (const child of root.childNodes) {
    if (!isElement(child)) continue;
    if (child.tagName.toLowerCase() === tagName) return child;
    const nested = findElement(child, tagName);
    if (nested) return nested;
  }
  return null;
}

function findAllElements(root: ParentNode, tagName: string, out: Element[] = []): Element[] {
  for (const child of root.childNodes) {
    if (!isElement(child)) continue;
    if (child.tagName.toLowerCase() === tagName) out.push(child);
    findAllElements(child, tagName, out);
  }
  return out;
}

function extractHeadMetadata(head: Element | null): { title: string | null; metaDescription: string | null } {
  if (!head) return { title: null, metaDescription: null };
  const titleEl = findElement(head, "title");
  const title = titleEl ? collapseWhitespace(collectRawText(titleEl)) : null;
  const metas = findAllElements(head, "meta");
  const descEl = metas.find((meta) => getAttr(meta, "name")?.toLowerCase().trim() === "description");
  const metaDescription = descEl ? collapseWhitespace(getAttr(descEl, "content") ?? "") : null;
  return { title, metaDescription };
}

function extractItemListName(entry: unknown): string {
  if (typeof entry === "string") return collapseWhitespace(entry);
  if (!entry || typeof entry !== "object") return "";
  const record = entry as Record<string, unknown>;
  if (typeof record.name === "string" && record.name.trim()) return collapseWhitespace(record.name);
  if (record.item && typeof record.item === "object") {
    const nested = record.item as Record<string, unknown>;
    if (typeof nested.name === "string" && nested.name.trim()) return collapseWhitespace(nested.name);
  }
  return "";
}

function extractJsonLd(root: ParentNode): JsonLdSummary[] {
  const scripts = findAllElements(root, "script");
  const results: JsonLdSummary[] = [];
  let index = 0;
  for (const script of scripts) {
    const type = getAttr(script, "type")?.toLowerCase().trim();
    if (type !== "application/ld+json") continue;
    const raw = collectRawText(script).trim();
    const currentIndex = index++;
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        results.push({ index: currentIndex, parses: false, error: "JSON-LD root must be an object" });
        continue;
      }
      const obj = parsed as Record<string, unknown>;
      const rawType = obj["@type"];
      const schemaType = Array.isArray(rawType)
        ? rawType.map(String).join(", ")
        : typeof rawType === "string"
          ? rawType
          : Array.isArray(obj["@graph"])
            ? "@graph"
            : "(missing @type)";
      const entry: JsonLdSummary = { index: currentIndex, parses: true, type: schemaType };
      const types = Array.isArray(rawType) ? rawType.map(String) : typeof rawType === "string" ? [rawType] : [];
      if (types.includes("ItemList")) {
        const items = Array.isArray(obj.itemListElement)
          ? obj.itemListElement.slice(0, 3).map(extractItemListName).filter(Boolean)
          : [];
        entry.itemList = {
          name: typeof obj.name === "string" ? collapseWhitespace(obj.name) : null,
          numberOfItems: typeof obj.numberOfItems === "number" ? obj.numberOfItems : null,
          firstItems: items,
        };
      }
      results.push(entry);
    } catch (error) {
      results.push({
        index: currentIndex,
        parses: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return results;
}

/** Counts data rows in a table, excluding header/footer and nested tables. */
function countTableBodyRows(tableEl: Element): number {
  const tbodies: Element[] = [];
  const directRows: Element[] = [];

  function scanSections(node: ParentNode) {
    for (const child of node.childNodes) {
      if (!isElement(child)) continue;
      const tag = child.tagName.toLowerCase();
      if (tag === "table" || tag === "thead" || tag === "tfoot") continue;
      if (tag === "tbody") {
        tbodies.push(child);
      } else if (tag === "tr") {
        directRows.push(child);
      } else {
        scanSections(child);
      }
    }
  }

  scanSections(tableEl);
  if (tbodies.length > 0) {
    let total = 0;
    for (const tbody of tbodies) {
      for (const child of tbody.childNodes) {
        if (isElement(child) && child.tagName.toLowerCase() === "tr") total++;
      }
    }
    return total;
  }
  return directRows.length;
}

const BROKEN_PATTERNS: { token: string; regex: RegExp }[] = [
  { token: "[object Object]", regex: /\[object Object\]/g },
  { token: "NaN", regex: /\bNaN\b/g },
  { token: "undefined", regex: /\bundefined\b/g },
  { token: "null", regex: /\bnull\b/g },
];

function scanBrokenTokens(blocks: string[]): BrokenFinding[] {
  const findings: BrokenFinding[] = [];
  for (const block of blocks) {
    for (const { token, regex } of BROKEN_PATTERNS) {
      regex.lastIndex = 0;
      for (const match of block.matchAll(regex)) {
        const idx = match.index ?? 0;
        const start = Math.max(0, idx - 30);
        const end = Math.min(block.length, idx + token.length + 30);
        const snippet = block.slice(start, end);
        findings.push({ kind: "broken-text", token, detail: snippet });
      }
    }
  }
  return findings;
}

function collectRowText(node: ParentNode, insideCell: boolean): string {
  let text = "";
  for (const child of node.childNodes) {
    if (isTextNode(child)) {
      text += child.value;
    } else if (isElement(child)) {
      const tag = child.tagName.toLowerCase();
      if (SKIP_ELEMENTS.has(tag)) continue;
      if (tag === "br") {
        text += " ";
        continue;
      }
      const isCell = tag === "td" || tag === "th";
      const isControlInCell = insideCell && (tag === "a" || tag === "button");
      const addBoundarySpace = isCell || BLOCK_ELEMENTS.has(tag) || isControlInCell;
      if (addBoundarySpace && text && !/\s$/.test(text)) text += " ";
      text += collectRowText(child, insideCell || isCell);
      if (isCell && text && !/\s$/.test(text)) text += " ";
    }
  }
  return text;
}

export function extractPage(body: string, contentType = "text/html"): ExtractedPage {
  const bytes = Buffer.byteLength(body, "utf8");
  const lowerType = contentType.toLowerCase();
  const isHtml = lowerType.includes("text/html") || (!lowerType && body.trimStart().startsWith("<"));

  if (!isHtml) {
    const blocks = body.split(/\r?\n/).map(collapseWhitespace).filter(Boolean);
    return {
      isHtml: false,
      bytes,
      title: null,
      metaDescription: null,
      h1: null,
      headings: [],
      blocks,
      tables: [],
      jsonLd: [],
      broken: scanBrokenTokens(blocks),
    };
  }

  const doc = parse(body);
  const head = findElement(doc, "head");
  const bodyEl = findElement(doc, "body") ?? doc;
  const { title, metaDescription } = extractHeadMetadata(head);
  const jsonLd = extractJsonLd(doc);

  let h1: string | null = null;
  const headings: HeadingEntry[] = [];
  const tables: TableSummary[] = [];
  const blocks: string[] = [];
  const broken: BrokenFinding[] = [];

  const state: {
    currentHeading: string | null;
    pendingHeading: { level: number; text: string } | null;
    hasContentSinceHeading: boolean;
  } = {
    currentHeading: null,
    pendingHeading: null,
    hasContentSinceHeading: false,
  };
  let buffer = "";
  let tableDepth = 0;

  const flushBuffer = () => {
    const cleaned = collapseWhitespace(buffer);
    buffer = "";
    if (cleaned) blocks.push(cleaned);
  };

  const walk = (node: ParentNode) => {
    for (const child of node.childNodes) {
      if (isTextNode(child)) {
        if (child.value.trim()) state.hasContentSinceHeading = true;
        buffer += child.value;
        continue;
      }
      if (!isElement(child)) continue;
      const tag = child.tagName.toLowerCase();
      if (SKIP_ELEMENTS.has(tag)) continue;

      if (tag === "br") {
        buffer += " ";
        continue;
      }

      if (CONTENT_VOID_ELEMENTS.has(tag)) {
        state.hasContentSinceHeading = true;
      }

      const headingMatch = /^h([1-6])$/.exec(tag);
      if (headingMatch) {
        flushBuffer();
        const level = Number(headingMatch[1]);
        const text = collapseWhitespace(collectVisibleText(child));
        if (state.pendingHeading && !state.hasContentSinceHeading && level <= state.pendingHeading.level) {
          broken.push({
            kind: "empty-heading",
            detail: `h${state.pendingHeading.level} "${state.pendingHeading.text}" has nothing before h${level} "${text}"`,
          });
        }
        state.pendingHeading = { level, text };
        state.hasContentSinceHeading = false;
        state.currentHeading = text || state.currentHeading;
        if (level === 1 && h1 === null) h1 = text;
        if (level === 2 || level === 3) headings.push({ level, text });
        if (text) blocks.push(text);
        continue;
      }

      if (tag === "table") {
        flushBuffer();
        if (tableDepth === 0) {
          const rows = countTableBodyRows(child);
          const headingLabel = state.currentHeading ?? "(before first heading)";
          tables.push({ heading: headingLabel, rows });
          if (rows === 0) {
            broken.push({ kind: "empty-table", detail: headingLabel });
          } else {
            state.hasContentSinceHeading = true;
          }
        }
        tableDepth++;
        walk(child);
        tableDepth--;
        flushBuffer();
        continue;
      }

      if (tag === "tr") {
        flushBuffer();
        const rowText = collapseWhitespace(collectRowText(child, false));
        if (rowText) {
          blocks.push(rowText);
          state.hasContentSinceHeading = true;
        }
        continue;
      }

      if (BLOCK_ELEMENTS.has(tag)) {
        flushBuffer();
        walk(child);
        flushBuffer();
        continue;
      }

      walk(child);
    }
  };

  walk(bodyEl);
  flushBuffer();

  if (state.pendingHeading && !state.hasContentSinceHeading) {
    broken.push({
      kind: "empty-heading",
      detail: `h${state.pendingHeading.level} "${state.pendingHeading.text}" has nothing after it`,
    });
  }

  broken.push(...scanBrokenTokens(blocks));

  return {
    isHtml: true,
    bytes,
    title,
    metaDescription,
    h1,
    headings,
    blocks,
    tables,
    jsonLd,
    broken,
  };
}

function lcsSet(a: string[], b: string[]): Set<string> {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? 1 + dp[i + 1][j + 1] : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const kept = new Set<string>();
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      kept.add(a[i]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i++;
    } else {
      j++;
    }
  }
  return kept;
}

function keyHeadings(headings: HeadingEntry[]): { key: string; entry: HeadingEntry }[] {
  const counts = new Map<string, number>();
  return headings.map((entry) => {
    const base = `${entry.level}:${entry.text}`;
    const occ = counts.get(base) ?? 0;
    counts.set(base, occ + 1);
    return { key: `${base}#${occ}`, entry };
  });
}

export function compareHeadings(prHeadings: HeadingEntry[], liveHeadings: HeadingEntry[]): HeadingDiffEntry[] {
  const prKeyed = keyHeadings(prHeadings);
  const liveKeyed = keyHeadings(liveHeadings);
  const prKeys = new Set(prKeyed.map((h) => h.key));
  const liveKeys = new Set(liveKeyed.map((h) => h.key));

  const commonPr = prKeyed.filter((h) => liveKeys.has(h.key)).map((h) => h.key);
  const commonLive = liveKeyed.filter((h) => prKeys.has(h.key)).map((h) => h.key);
  const inOrderKeys = lcsSet(commonLive, commonPr);

  const liveIndexByKey = new Map(liveKeyed.map((item, idx) => [item.key, idx]));
  const result: HeadingDiffEntry[] = [];
  let liveCursor = 0;

  for (const item of prKeyed) {
    const matchIndex = liveIndexByKey.get(item.key);
    if (matchIndex !== undefined) {
      if (matchIndex >= liveCursor) {
        while (liveCursor < matchIndex) {
          const liveItem = liveKeyed[liveCursor++];
          if (!prKeys.has(liveItem.key)) {
            result.push({ ...liveItem.entry, status: "removed" });
          }
        }
        liveCursor = matchIndex + 1;
      }
      result.push({
        ...item.entry,
        status: inOrderKeys.has(item.key) ? "unchanged" : "moved",
      });
    } else {
      result.push({ ...item.entry, status: "added" });
    }
  }

  while (liveCursor < liveKeyed.length) {
    const liveItem = liveKeyed[liveCursor++];
    if (!prKeys.has(liveItem.key)) {
      result.push({ ...liveItem.entry, status: "removed" });
    }
  }

  return result;
}

function compareTables(prTables: TableSummary[], liveTables: TableSummary[]): TableDiffEntry[] {
  const keyTables = (tables: TableSummary[]) => {
    const counts = new Map<string, number>();
    return tables.map((t) => {
      const occ = counts.get(t.heading) ?? 0;
      counts.set(t.heading, occ + 1);
      return { key: `${t.heading}#${occ}`, occ, table: t };
    });
  };
  const prKeyed = keyTables(prTables);
  const liveKeyed = keyTables(liveTables);
  const totalByHeading = new Map<string, number>();
  for (const t of prTables) totalByHeading.set(t.heading, (totalByHeading.get(t.heading) ?? 0) + 1);
  const liveTotals = new Map<string, number>();
  for (const t of liveTables) liveTotals.set(t.heading, (liveTotals.get(t.heading) ?? 0) + 1);
  for (const [h, count] of liveTotals) {
    totalByHeading.set(h, Math.max(totalByHeading.get(h) ?? 0, count));
  }

  const labelFor = (heading: string, occ: number) =>
    (totalByHeading.get(heading) ?? 1) > 1 ? `${heading} (#${occ + 1})` : heading;

  const liveMap = new Map(liveKeyed.map((item) => [item.key, item]));
  const seen = new Set<string>();
  const diffs: TableDiffEntry[] = [];

  for (const item of prKeyed) {
    seen.add(item.key);
    const liveMatch = liveMap.get(item.key);
    const label = labelFor(item.table.heading, item.occ);
    if (!liveMatch) {
      diffs.push({ label, prRows: item.table.rows, liveRows: null, delta: null, status: "added" });
    } else {
      const delta = item.table.rows - liveMatch.table.rows;
      diffs.push({
        label,
        prRows: item.table.rows,
        liveRows: liveMatch.table.rows,
        delta,
        status: delta === 0 ? "unchanged" : "changed",
      });
    }
  }

  for (const item of liveKeyed) {
    if (seen.has(item.key)) continue;
    diffs.push({
      label: labelFor(item.table.heading, item.occ),
      prRows: null,
      liveRows: item.table.rows,
      delta: null,
      status: "removed",
    });
  }

  return diffs;
}

function diffBroken(prBroken: BrokenFinding[], liveBroken: BrokenFinding[] | null): BrokenFinding[] {
  if (!liveBroken) return prBroken;
  const remaining = new Map<string, number>();
  const keyOf = (item: BrokenFinding) => `${item.kind}|${item.token ?? ""}|${item.detail}`;
  for (const item of liveBroken) {
    const key = keyOf(item);
    remaining.set(key, (remaining.get(key) ?? 0) + 1);
  }
  const added: BrokenFinding[] = [];
  for (const item of prBroken) {
    const key = keyOf(item);
    const count = remaining.get(key) ?? 0;
    if (count > 0) {
      remaining.set(key, count - 1);
    } else {
      added.push(item);
    }
  }
  return added;
}

function uniqueBlocksInOrder(blocks: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const block of blocks) {
    if (!seen.has(block)) {
      seen.add(block);
      out.push(block);
    }
  }
  return out;
}

export function comparePage(input: PageRenderInput): PageComparison {
  const pr = extractPage(input.prBody, input.prContentType);
  const live = input.liveBody !== null ? extractPage(input.liveBody, input.liveContentType) : null;

  const sizeDeltaPercent =
    live && live.bytes > 0 ? ((pr.bytes - live.bytes) / live.bytes) * 100 : null;

  const statusChanged = input.liveStatus !== null && input.prStatus !== input.liveStatus;
  const titleChanged = live !== null && pr.title !== live.title;
  const metaDescriptionChanged = live !== null && pr.metaDescription !== live.metaDescription;
  const h1Changed = live !== null && pr.h1 !== live.h1;

  const headingDiff = live
    ? compareHeadings(pr.headings, live.headings)
    : pr.headings.map((h) => ({ ...h, status: "unchanged" as const }));
  const headingsChanged = headingDiff.some((h) => h.status !== "unchanged");

  const prSet = new Set(pr.blocks);
  const liveSet = new Set(live ? live.blocks : []);
  const removedBlocks = live
    ? uniqueBlocksInOrder(live.blocks).filter((block) => !prSet.has(block))
    : [];
  const addedBlocks = live
    ? uniqueBlocksInOrder(pr.blocks).filter((block) => !liveSet.has(block))
    : [];

  const tableDiff = live
    ? compareTables(pr.tables, live.tables)
    : pr.tables.map((t, idx) => {
        const dup = pr.tables.filter((x) => x.heading === t.heading).length > 1;
        const occ = pr.tables.slice(0, idx).filter((x) => x.heading === t.heading).length;
        return {
          label: dup ? `${t.heading} (#${occ + 1})` : t.heading,
          prRows: t.rows,
          liveRows: null,
          delta: null,
          status: "unchanged" as const,
        };
      });
  const tablesChanged = tableDiff.some((t) => t.status !== "unchanged");

  const jsonLdChanged = live !== null && JSON.stringify(pr.jsonLd) !== JSON.stringify(live.jsonLd);
  const jsonLdInvalid = pr.jsonLd.some((block) => !block.parses);
  const newBroken = diffBroken(pr.broken, live ? live.broken : null);

  const hasChanges =
    statusChanged ||
    titleChanged ||
    metaDescriptionChanged ||
    h1Changed ||
    headingsChanged ||
    removedBlocks.length > 0 ||
    addedBlocks.length > 0 ||
    tablesChanged ||
    jsonLdChanged ||
    jsonLdInvalid ||
    newBroken.length > 0;

  return {
    path: input.path,
    prStatus: input.prStatus,
    liveStatus: input.liveStatus,
    liveError: input.liveError,
    prBytes: pr.bytes,
    liveBytes: live ? live.bytes : null,
    sizeDeltaPercent,
    pr,
    live,
    statusChanged,
    titleChanged,
    metaDescriptionChanged,
    h1Changed,
    headingDiff,
    headingsChanged,
    removedBlocks,
    addedBlocks,
    tableDiff,
    tablesChanged,
    jsonLdChanged,
    jsonLdInvalid,
    newBroken,
    hasChanges,
  };
}

export function truncateBlock(text: string, maxChars = MAX_BLOCK_CHARS): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 3)}...`;
}

function formatBytes(bytes: number): string {
  return `${bytes.toLocaleString("en-US")} B`;
}

function formatPercent(percent: number | null): string {
  if (percent === null) return "n/a";
  const sign = percent > 0 ? "+" : "";
  return `${sign}${percent.toFixed(1)}%`;
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function formatJsonLdLine(entry: JsonLdSummary): string {
  if (!entry.parses) return `block ${entry.index}: invalid JSON-LD (${entry.error ?? "parse error"})`;
  if (entry.itemList) {
    const items = entry.itemList.firstItems.length ? entry.itemList.firstItems.join(", ") : "none";
    return `block ${entry.index}: ${entry.type} (name: "${entry.itemList.name ?? ""}", numberOfItems: ${entry.itemList.numberOfItems ?? "n/a"}, first 3: ${items}; parses: yes)`;
  }
  return `block ${entry.index}: ${entry.type ?? "unknown"} (parses: yes)`;
}

function formatBlockList(label: string, blocks: string[]): string[] {
  if (blocks.length === 0) return [`- ${label}: none`];
  const lines = [`- ${label} (${blocks.length}):`];
  for (const block of blocks.slice(0, MAX_BLOCKS_PER_LIST)) {
    lines.push(`  - \`${truncateBlock(block).replace(/`/g, "'")}\``);
  }
  if (blocks.length > MAX_BLOCKS_PER_LIST) {
    lines.push(`  - ...and ${blocks.length - MAX_BLOCKS_PER_LIST} more ${label.toLowerCase()} blocks`);
  }
  return lines;
}

function formatPageDetails(page: PageComparison, includeUnchangedFields: boolean): string[] {
  const lines: string[] = [`### \`${page.path}\``, ""];
  const statusText =
    page.liveStatus !== null
      ? `${page.prStatus} (live: ${page.liveStatus})`
      : page.liveError
        ? `${page.prStatus} (live error: ${page.liveError})`
        : `${page.prStatus} (live unavailable)`;
  lines.push(`- HTTP status: ${statusText}`);
  const sizeText =
    page.liveBytes !== null
      ? `${formatBytes(page.prBytes)} (live: ${formatBytes(page.liveBytes)}, ${formatPercent(page.sizeDeltaPercent)})`
      : formatBytes(page.prBytes);
  lines.push(`- HTML size: ${sizeText}`);

  if (page.pr.isHtml) {
    if (includeUnchangedFields || page.titleChanged) {
      lines.push(
        page.titleChanged && page.live
          ? `- Title (changed): \`${page.pr.title ?? ""}\` (live: \`${page.live.title ?? ""}\`)`
          : `- Title: \`${page.pr.title ?? ""}\``,
      );
    }
    if (includeUnchangedFields || page.metaDescriptionChanged) {
      lines.push(
        page.metaDescriptionChanged && page.live
          ? `- Meta description (changed): \`${page.pr.metaDescription ?? ""}\` (live: \`${page.live.metaDescription ?? ""}\`)`
          : `- Meta description: \`${page.pr.metaDescription ?? ""}\``,
      );
    }
    if (includeUnchangedFields || page.h1Changed) {
      lines.push(
        page.h1Changed && page.live
          ? `- H1 (changed): \`${page.pr.h1 ?? ""}\` (live: \`${page.live.h1 ?? ""}\`)`
          : `- H1: \`${page.pr.h1 ?? ""}\``,
      );
    }
    if (includeUnchangedFields || page.headingsChanged) {
      if (page.headingDiff.length === 0) {
        lines.push("- Headings (h2, h3): none");
      } else {
        lines.push("- Headings (h2, h3):");
        for (const h of page.headingDiff) {
          const tag = h.status === "unchanged" ? "" : ` [${h.status}]`;
          lines.push(`  - h${h.level}: ${h.text}${tag}`);
        }
      }
    }
    if (includeUnchangedFields || page.tablesChanged) {
      if (page.tableDiff.length === 0) {
        lines.push("- Tables: none");
      } else {
        lines.push("- Tables:");
        for (const t of page.tableDiff) {
          if (t.status === "added") {
            lines.push(`  - ${t.label}: ${t.prRows} rows [added]`);
          } else if (t.status === "removed") {
            lines.push(`  - ${t.label}: removed (live had ${t.liveRows} rows)`);
          } else if (t.status === "changed") {
            const sign = (t.delta ?? 0) > 0 ? "+" : "";
            lines.push(`  - ${t.label}: ${t.prRows} rows (live: ${t.liveRows}, ${sign}${t.delta})`);
          } else {
            lines.push(`  - ${t.label}: ${t.prRows} rows`);
          }
        }
      }
    }
    if (includeUnchangedFields || page.jsonLdChanged || page.jsonLdInvalid) {
      if (page.pr.jsonLd.length === 0 && (!page.live || page.live.jsonLd.length === 0)) {
        lines.push("- JSON-LD: none");
      } else {
        lines.push("- JSON-LD (pull request):");
        for (const entry of page.pr.jsonLd) {
          lines.push(`  - ${formatJsonLdLine(entry)}`);
        }
        if (page.jsonLdChanged && page.live) {
          lines.push("- JSON-LD (live):");
          for (const entry of page.live.jsonLd) {
            lines.push(`  - ${formatJsonLdLine(entry)}`);
          }
        }
      }
    }
  }

  if (page.live && (includeUnchangedFields || page.removedBlocks.length > 0 || page.addedBlocks.length > 0)) {
    lines.push(...formatBlockList("Removed", page.removedBlocks));
    lines.push(...formatBlockList("Added", page.addedBlocks));
  }

  if (page.newBroken.length > 0) {
    lines.push(`- Broken text or structure warnings (${page.newBroken.length}):`);
    for (const item of page.newBroken.slice(0, 20)) {
      const label = item.token ? `${item.kind} (${item.token})` : item.kind;
      lines.push(`  - ${label}: \`${truncateBlock(item.detail, 120).replace(/`/g, "'")}\``);
    }
    if (page.newBroken.length > 20) {
      lines.push(`  - ...and ${page.newBroken.length - 20} more warnings`);
    }
  } else if (includeUnchangedFields) {
    lines.push("- Broken text or structure warnings: none new");
  }

  lines.push("");
  return lines;
}

function pageSummaryLabel(page: PageComparison): string {
  if (page.liveError && !page.live) return `live fetch failed (${page.liveError})`;
  if (!page.live) {
    const warns = page.newBroken.length + (page.jsonLdInvalid ? 1 : 0);
    return warns > 0 ? `PR only (${warns} warning${warns === 1 ? "" : "s"})` : "PR only";
  }
  if (!page.hasChanges) return "unchanged";
  const parts: string[] = [];
  if (page.statusChanged) parts.push("status");
  if (page.titleChanged || page.metaDescriptionChanged || page.h1Changed) parts.push("metadata");
  if (page.headingsChanged) parts.push("headings");
  if (page.removedBlocks.length > 0) parts.push(`-${page.removedBlocks.length} blocks`);
  if (page.addedBlocks.length > 0) parts.push(`+${page.addedBlocks.length} blocks`);
  if (page.tablesChanged) parts.push("tables");
  if (page.jsonLdChanged || page.jsonLdInvalid) parts.push("JSON-LD");
  if (page.newBroken.length > 0) parts.push(`${page.newBroken.length} warnings`);
  return parts.join(", ");
}

export function fitForComment(markdown: string, maxChars = MAX_COMMENT_CHARS): string {
  if (markdown.length <= maxChars) return markdown;
  const note = "\n\n_Summary truncated to fit the pull request comment limit. See the render-report workflow artifact for the full report._\n";
  const budget = Math.max(0, maxChars - note.length);
  const sliced = markdown.slice(0, budget);
  const lastNewline = sliced.lastIndexOf("\n");
  return `${(lastNewline > 0 ? sliced.slice(0, lastNewline) : sliced)}${note}`;
}

export function buildReports(options: {
  liveOrigin: string;
  prReleaseId: string | null;
  liveReleaseId: string | null;
  liveReachable: boolean;
  liveReachableError?: string;
  pages: PageComparison[];
}): ReportBundle {
  const { liveOrigin, prReleaseId, liveReleaseId, liveReachable, liveReachableError, pages } = options;
  const changedCount = pages.filter((p) => p.hasChanges).length;
  const unchangedCount = pages.length - changedCount;
  const warningCount = pages.reduce((acc, p) => acc + p.newBroken.length + (p.jsonLdInvalid ? 1 : 0), 0);

  const headerLines: string[] = [
    COMMENT_MARKER,
    "## Render report: pull request vs live",
    "",
  ];

  if (!liveReachable) {
    headerLines.push(
      `Live site (${liveOrigin}) could not be reached${liveReachableError ? ` (${liveReachableError})` : ""}; reporting pull request pages only.`,
      "",
    );
  }

  if (prReleaseId && liveReleaseId && prReleaseId !== liveReleaseId) {
    headerLines.push(
      `**Data release differs**: pull request runs \`${prReleaseId}\` and live runs \`${liveReleaseId}\`; differences may come from data.`,
      "",
    );
  } else {
    headerLines.push(
      `- Data release: pull request \`${prReleaseId ?? "unknown"}\`, live \`${liveReleaseId ?? (liveReachable ? "unknown" : "unreachable")}\``,
    );
  }

  headerLines.push(
    `- Live origin: ${liveOrigin}`,
    `- Pages checked: ${pages.length} (${changedCount} changed, ${unchangedCount} unchanged, ${warningCount} warning${warningCount === 1 ? "" : "s"})`,
    "",
    "| Page | Status (PR / Live) | Size (PR) | Change | Summary |",
    "| --- | --- | ---: | ---: | --- |",
  );

  for (const page of pages) {
    const statusCell = `${page.prStatus} / ${page.liveStatus ?? "n/a"}`;
    const sizeCell = formatBytes(page.prBytes);
    const deltaCell = formatPercent(page.sizeDeltaPercent);
    const summaryCell = escapeCell(pageSummaryLabel(page));
    headerLines.push(`| \`${page.path}\` | ${statusCell} | ${sizeCell} | ${deltaCell} | ${summaryCell} |`);
  }
  headerLines.push("");

  const summaryLines = [...headerLines];
  const interesting = pages.filter((p) => p.hasChanges || (liveReachable && p.liveError));
  if (interesting.length > 0) {
    summaryLines.push("## Page changes", "");
    for (const page of interesting) {
      summaryLines.push(...formatPageDetails(page, false));
    }
  }

  const fullLines = [...headerLines, "## Full per-page details", ""];
  for (const page of pages) {
    fullLines.push(...formatPageDetails(page, true));
  }

  return {
    liveOrigin,
    prReleaseId,
    liveReleaseId,
    liveReachable,
    liveReachableError,
    pages,
    summaryMarkdown: fitForComment(summaryLines.join("\n")),
    fullMarkdown: fullLines.join("\n"),
  };
}

export async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;
  const runners = Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, async () => {
    for (;;) {
      const idx = nextIndex++;
      if (idx >= items.length) return;
      results[idx] = await worker(items[idx]);
    }
  });
  await Promise.all(runners);
  return results;
}

export async function upsertPrComment(options: {
  repository: string;
  prNumber: number;
  token: string;
  body: string;
  fetchImpl?: typeof fetch;
  apiOrigin?: string;
}): Promise<{ action: "created" | "updated"; id: number }> {
  const {
    repository,
    prNumber,
    token,
    body,
    fetchImpl = fetch,
    apiOrigin = "https://api.github.com",
  } = options;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "rewire-database-render-report",
    "Content-Type": "application/json",
  };

  let existingId: number | null = null;
  for (let page = 1; ; page++) {
    const listUrl = `${apiOrigin}/repos/${repository}/issues/${prNumber}/comments?per_page=100&page=${page}`;
    const res = await fetchImpl(listUrl, { headers, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) {
      throw new Error(`Failed to list PR comments (${res.status}): ${await res.text()}`);
    }
    const comments = (await res.json()) as { id: number; body?: string }[];
    const match = comments.find((c) => typeof c.body === "string" && c.body.includes(COMMENT_MARKER));
    if (match) {
      existingId = match.id;
      break;
    }
    if (comments.length < 100) break;
  }

  const bodyWithMarker = body.includes(COMMENT_MARKER) ? body : `${COMMENT_MARKER}\n${body}`;
  if (existingId !== null) {
    const patchUrl = `${apiOrigin}/repos/${repository}/issues/comments/${existingId}`;
    const res = await fetchImpl(patchUrl, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ body: bodyWithMarker }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      throw new Error(`Failed to update PR comment ${existingId} (${res.status}): ${await res.text()}`);
    }
    return { action: "updated", id: existingId };
  }

  const postUrl = `${apiOrigin}/repos/${repository}/issues/${prNumber}/comments`;
  const res = await fetchImpl(postUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({ body: bodyWithMarker }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    throw new Error(`Failed to create PR comment (${res.status}): ${await res.text()}`);
  }
  const created = (await res.json()) as { id: number };
  return { action: "created", id: created.id };
}

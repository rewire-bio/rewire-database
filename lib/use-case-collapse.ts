import { downloadHref } from "@/lib/downloads";
import { contestingFindings, type DiscrepancySummary, type ResultContest } from "@/lib/discrepancy-helpers";
import { recordHref } from "@/lib/omics";
import {
  isBaselineRow,
  type ComparedTool,
  type Comparison,
  type ComparisonRow,
} from "@/lib/use-case-comparisons";
import type { LeaderboardResult, UnrankedModel } from "@/lib/use-case-leaderboard";
import type { NotRanked } from "@/lib/use-case-boards";
import type { CatalogueRecord } from "@/shared/omics/catalogue-query";

/** More than this many unranked entries without a model record are collapsed to a count and link. */
export const NON_MODEL_COLLAPSE_THRESHOLD = 20;

/** Plain-language summary shown on the page whenever entries are collapsed. */
export const COLLAPSE_RULE_SENTENCE =
  "When a comparison or list has more than 20 unranked entries without a model record, those entries are shown as a count with a link to the full data, while model records, scored baselines and ranked entries stay listed.";

const TOOL_KINDS = new Set(["model", "method", "pipeline", "service"]);

export type CollapsedNonModel = {
  count: number;
  href: string;
  linkLabel: string;
};

export type DisplayComparison = Comparison & {
  collapsedNonModel?: CollapsedNonModel;
};

export type DisplayLeaderboard = LeaderboardResult & {
  collapsedNonModel?: CollapsedNonModel;
  collapsedUnrankedNonModel?: CollapsedNonModel;
  sourcesCount?: number;
};

export type RecordLookup = (id: string) => CatalogueRecord | null;

/** Whether a configuration or row belongs to a catalogue model, method, pipeline or service record. */
export function hasModelRecord(
  row: { id: string; parentId: string | null },
  lookup: RecordLookup = () => null,
): boolean {
  if (row.parentId) {
    const parent = lookup(row.parentId);
    return parent ? TOOL_KINDS.has(parent.kind) : true;
  }
  const self = lookup(row.id);
  return self ? TOOL_KINDS.has(self.kind) : false;
}

function isKeepableEntry(
  id: string,
  parentId: string | null,
  lookup: RecordLookup,
  baselineSet: ReadonlySet<string>,
  rankedIds: ReadonlySet<string>,
): boolean {
  if (baselineSet.has(id) || (parentId !== null && baselineSet.has(parentId))) return true;
  if (rankedIds.has(id) || (parentId !== null && rankedIds.has(parentId))) return true;
  return hasModelRecord({ id, parentId }, lookup);
}

export function releaseRecordsDownloadHref(releaseId: string): string {
  return downloadHref(`/omics/releases/${releaseId}/records.jsonl`);
}

function comparisonDataLink(
  comparison: Comparison,
  releaseId: string,
  returnTo?: string,
): { href: string; linkLabel: string } {
  const protocol = comparison.protocols[0];
  if (protocol) {
    const suffix = returnTo ? `?return_to=${encodeURIComponent(returnTo)}` : "";
    return {
      href: `${recordHref(protocol)}${suffix}`,
      linkLabel: `Open ${protocol.name} for all entries`,
    };
  }
  return {
    href: releaseRecordsDownloadHref(releaseId),
    linkLabel: "Download release records (JSONL) (gzip)",
  };
}

/**
 * Collapse unranked entries with no model record in one comparison when there are more than
 * NON_MODEL_COLLAPSE_THRESHOLD of them, keeping model records, baselines and ranked rows.
 */
export function collapseComparisonRows(
  comparison: Comparison,
  {
    lookup = () => null,
    baselineIds = [],
    rankedIds = new Set<string>(),
    releaseId,
    returnTo,
  }: {
    lookup?: RecordLookup;
    baselineIds?: readonly string[];
    rankedIds?: ReadonlySet<string>;
    releaseId: string;
    returnTo?: string;
  },
): { comparison: DisplayComparison; omittedIds: string[] } {
  const baselines = new Set(baselineIds);
  const kept: ComparisonRow[] = [];
  const omitted: ComparisonRow[] = [];
  for (const row of comparison.rows) {
    const keep =
      isBaselineRow(row, baselines) ||
      isKeepableEntry(row.id, row.parentId, lookup, baselines, rankedIds);
    if (keep) kept.push(row);
    else omitted.push(row);
  }
  if (omitted.length <= NON_MODEL_COLLAPSE_THRESHOLD) {
    return { comparison, omittedIds: [] };
  }
  const link = comparisonDataLink(comparison, releaseId, returnTo);
  return {
    comparison: {
      ...comparison,
      rows: kept,
      collapsedNonModel: { count: omitted.length, ...link },
    },
    omittedIds: omitted.map((r) => r.id),
  };
}

/**
 * Collapse unranked entries with no model record in the page's Ranking section while leaving
 * the underlying release-leaderboard data untouched for the public API.
 */
export function collapseLeaderboardForPage(
  leaderboard: LeaderboardResult,
  {
    lookup = () => null,
    baselineIds = [],
    rankedIds = new Set<string>(),
    protocolHref,
    protocolName,
    releaseId,
  }: {
    lookup?: RecordLookup;
    baselineIds?: readonly string[];
    rankedIds?: ReadonlySet<string>;
    protocolHref?: string | null;
    protocolName?: string | null;
    releaseId: string;
  },
): DisplayLeaderboard {
  const baselines = new Set(baselineIds);
  const keptRows = [];
  let omittedRows = 0;
  for (const row of leaderboard.rows) {
    const keep =
      row.is_baseline ||
      isKeepableEntry(row.model_id, row.parent_id, lookup, baselines, rankedIds);
    if (keep) keptRows.push(row);
    else omittedRows++;
  }

  const keptUnranked: UnrankedModel[] = [];
  let omittedUnranked = 0;
  for (const item of leaderboard.unranked) {
    const isToolHref =
      item.model_href.startsWith("/database/model/") ||
      item.model_href.startsWith("/database/method/") ||
      item.model_href.startsWith("/database/pipeline/") ||
      item.model_href.startsWith("/database/service/");
    const keep =
      isToolHref ||
      baselines.has(item.model_id) ||
      rankedIds.has(item.model_id) ||
      hasModelRecord({ id: item.model_id, parentId: null }, lookup);
    if (keep) keptUnranked.push(item);
    else omittedUnranked++;
  }

  const fallbackHref = releaseRecordsDownloadHref(releaseId);
  const link = protocolHref
    ? { href: protocolHref, linkLabel: `Open ${protocolName || "the protocol record"} for all entries` }
    : { href: fallbackHref, linkLabel: "Download release records (JSONL) (gzip)" };

  const collapseRows = omittedRows > NON_MODEL_COLLAPSE_THRESHOLD;
  const collapseUnranked = omittedUnranked > NON_MODEL_COLLAPSE_THRESHOLD;
  if (!collapseRows && !collapseUnranked) return leaderboard;

  return {
    ...leaderboard,
    rows: collapseRows ? keptRows : leaderboard.rows,
    unranked: collapseUnranked ? keptUnranked : leaderboard.unranked,
    ...(collapseRows ? { collapsedNonModel: { count: omittedRows, ...link } } : {}),
    ...(collapseUnranked
      ? {
          collapsedUnrankedNonModel: {
            count: omittedUnranked,
            href: fallbackHref,
            linkLabel: "Download release records (JSONL) (gzip)",
          },
        }
      : {}),
  };
}

/**
 * Partition board not_ranked items: collapse "not a model record" entries when more than
 * NON_MODEL_COLLAPSE_THRESHOLD of them appear, keeping baselines and other reasons listed.
 */
export function partitionBoardNotRanked(
  notRanked: readonly NotRanked[],
  baselineIds: readonly string[] = [],
): { shown: NotRanked[]; collapsedCount: number } {
  const baselines = new Set(baselineIds);
  const shown: NotRanked[] = [];
  const collapsed: NotRanked[] = [];
  for (const item of notRanked) {
    if (item.reason === "not a model record" && !baselines.has(item.model_id)) {
      collapsed.push(item);
    } else {
      shown.push(item);
    }
  }
  if (collapsed.length <= NON_MODEL_COLLAPSE_THRESHOLD) {
    return { shown: [...notRanked], collapsedCount: 0 };
  }
  return { shown, collapsedCount: collapsed.length };
}

/** Collapse unranked entries without a model record from the Tools compared list when > threshold. */
export function collapseToolsList(
  tools: ComparedTool[],
  {
    lookup = () => null,
    baselineIds = [],
    rankedIds = new Set<string>(),
    preOmittedIds = [],
  }: {
    lookup?: RecordLookup;
    baselineIds?: readonly string[];
    rankedIds?: ReadonlySet<string>;
    preOmittedIds?: readonly string[];
  },
): { shown: ComparedTool[]; collapsedCount: number } {
  const baselines = new Set(baselineIds);
  const shownIds = new Set(tools.map((t) => t.id));
  const extraOmitted = new Set(preOmittedIds.filter((id) => !shownIds.has(id)));
  const kept: ComparedTool[] = [];
  const omittedFromTools: ComparedTool[] = [];
  for (const tool of tools) {
    const isToolHref =
      tool.href.startsWith("/database/model/") ||
      tool.href.startsWith("/database/method/") ||
      tool.href.startsWith("/database/pipeline/") ||
      tool.href.startsWith("/database/service/");
    const keep =
      isToolHref ||
      baselines.has(tool.id) ||
      rankedIds.has(tool.id) ||
      hasModelRecord({ id: tool.id, parentId: null }, lookup);
    if (keep) kept.push(tool);
    else omittedFromTools.push(tool);
  }
  if (omittedFromTools.length > NON_MODEL_COLLAPSE_THRESHOLD) {
    for (const t of omittedFromTools) extraOmitted.add(t.id);
    return { shown: kept, collapsedCount: extraOmitted.size };
  }
  return { shown: tools, collapsedCount: extraOmitted.size };
}

export type PreparedComparison = DisplayComparison & {
  secondaryDict?: { label: string; title?: string }[];
  contestedByRow?: Record<string, Pick<DiscrepancySummary, "id" | "summary">[]>;
};

/**
 * Strip fields UseCaseComparison never renders and deduplicate repeated secondary metric
 * labels/titles so Next.js does not serialize redundant megabytes into the page payload.
 */
export function prepareComparisonForClient(
  comparison: DisplayComparison,
  contested: Record<string, ResultContest[]>,
): PreparedComparison {
  const secondaryDict: { label: string; title?: string }[] = [];
  const dictIndex = new Map<string, number>();
  const contestedByRow: Record<string, Pick<DiscrepancySummary, "id" | "summary">[]> = {};

  const rows: ComparisonRow[] = comparison.rows.map((row) => {
    const found = contestingFindings(row.resultIds ?? [], contested);
    if (found.length) {
      contestedByRow[row.id] = found.map((d) => ({ id: d.id, summary: d.summary }));
    }
    return {
      ...row,
      resultIds: [],
      cells: row.cells.map((cell) => ({
        printed: null,
        numeric: null,
        best: cell.best,
        shown: cell.shown,
        qualifier: cell.qualifier,
        secondary: cell.secondary.map((s) => {
          const key = `${s.label}\u0000${s.title ?? ""}`;
          let ref = dictIndex.get(key);
          if (ref === undefined) {
            ref = secondaryDict.length;
            dictIndex.set(key, ref);
            secondaryDict.push({ label: s.label, ...(s.title ? { title: s.title } : {}) });
          }
          return {
            text: s.text,
            ...(s.missing ? { missing: true } : {}),
            ref,
          } as unknown as ComparisonRow["cells"][number]["secondary"][number];
        }),
      })),
    };
  });

  return {
    ...comparison,
    protocols: comparison.protocols.map((p) => ({ id: p.id, kind: p.kind, name: p.name }) as CatalogueRecord),
    rows,
    ...(secondaryDict.length ? { secondaryDict } : {}),
    ...(Object.keys(contestedByRow).length ? { contestedByRow } : {}),
  };
}

/**
 * Strip leaderboard row fields UnifiedLeaderboard never renders and share identical source and
 * telemetry objects by reference so React Flight avoids repeating them across configurations.
 */
export function prepareLeaderboardForClient(leaderboard: DisplayLeaderboard): DisplayLeaderboard {
  if (!leaderboard.rows.length) return leaderboard;
  const sourcesCount = new Set(leaderboard.rows.flatMap((r) => r.source_ids)).size;
  const sharedSources = new Map<string, LeaderboardResult["rows"][number]["source"]>();
  const sharedTelemetry = new Map<string, LeaderboardResult["rows"][number]["telemetry"]>();

  const rows = leaderboard.rows.map((row) => {
    const sourceKey = row.source ? JSON.stringify(row.source) : "";
    let source = row.source;
    if (source) {
      const existing = sharedSources.get(sourceKey);
      if (existing) source = existing;
      else sharedSources.set(sourceKey, source);
    }
    const telKey = JSON.stringify(row.telemetry);
    let telemetry = sharedTelemetry.get(telKey);
    if (!telemetry) {
      telemetry = row.telemetry;
      sharedTelemetry.set(telKey, telemetry);
    }
    return {
      ...row,
      use_case_slug: "",
      primary_metric_name: "",
      evaluation_id: null,
      source_ids: [],
      source,
      telemetry,
    };
  });

  return {
    ...leaderboard,
    rows,
    sourcesCount,
  };
}

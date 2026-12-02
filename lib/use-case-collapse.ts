import { contestingFindings, type DiscrepancySummary, type ResultContest } from "@/lib/discrepancy-helpers";
import { recordHref } from "@/lib/omics";
import {
  type Comparison,
  type ComparisonCell,
  type ComparisonRow,
  type ShownValue,
} from "@/lib/use-case-comparisons";
import {
  boardStats,
  type BoardStats,
  type LeaderboardResult,
} from "@/lib/use-case-leaderboard";
import type { NotRanked } from "@/lib/boards";
import type { CatalogueRecord } from "@/shared/omics/catalogue-query";

/** Lists with more than this many entries collapse beyond the top entries and database models. */
export const COLLAPSE_THRESHOLD = 100;
/** Number of top-ranked (or leading) entries kept when a list collapses. */
export const COLLAPSE_TOP_COUNT = 20;

const MODEL_KINDS = new Set(["model", "method", "pipeline"]);
const MODEL_HREF_PREFIXES = ["/database/model/", "/database/method/", "/database/pipeline/"] as const;

export type RecordLookup = (id: string) => CatalogueRecord | null;

export type CollapsedListNoticeData = {
  shownCount: number;
  totalCount: number;
  topCount: number;
  ranked: boolean;
  includesLinkedModels: boolean;
  href?: string;
};

export type CollapseResult<T> = {
  shown: T[];
  collapsedCount: number;
  totalCount: number;
  notice?: CollapsedListNoticeData;
};

export type ClientProtocol = Pick<CatalogueRecord, "id" | "kind" | "name">;

export type DisplayComparison = Comparison & {
  collapsed?: CollapsedListNoticeData;
};

export type PreparedSecondaryValue =
  | (ShownValue & { label: string })
  | { text: string; missing?: boolean; ref: number };

export type PreparedComparisonCell = Omit<ComparisonCell, "secondary"> & {
  secondary: PreparedSecondaryValue[];
};

export type PreparedComparisonRow = Omit<ComparisonRow, "cells"> & {
  cells: PreparedComparisonCell[];
};

export type PreparedComparison = Omit<DisplayComparison, "rows" | "protocols"> & {
  protocols: ClientProtocol[];
  rows: PreparedComparisonRow[];
  secondaryDict?: { label: string; title?: string }[];
  contestedByRow?: Record<string, Pick<DiscrepancySummary, "id" | "summary">[]>;
};

export type ProtocolLink = {
  label: string;
  href: string;
};

export type ProtocolCount = {
  id: string;
  label: string;
  href: string;
  count: number;
};

export type NotModelCollapseNotice = {
  count: number;
  totalCount: number;
  protocolLinks: ProtocolLink[];
};

export type DisplayLeaderboard = LeaderboardResult & {
  collapsed?: CollapsedListNoticeData;
  collapsedUnranked?: NotModelCollapseNotice;
  stats?: BoardStats;
};

/** Whether an entry is linked to a model, method or pipeline record in the database. */
export function isLinkedToModel(
  entry: { id: string; parentId?: string | null; href?: string },
  lookup: RecordLookup = () => null,
): boolean {
  const parent = entry.parentId ? lookup(entry.parentId) : null;
  if (parent) return MODEL_KINDS.has(parent.kind);
  const self = lookup(entry.id);
  if (self) return MODEL_KINDS.has(self.kind);
  if (entry.href) {
    return MODEL_HREF_PREFIXES.some((prefix) => entry.href!.startsWith(prefix));
  }
  return false;
}

/**
 * Collapse lists with more than COLLAPSE_THRESHOLD entries to the top COLLAPSE_TOP_COUNT
 * by rank (or the first COLLAPSE_TOP_COUNT when the list has no ranks), plus every other
 * entry matched by `isLinked`. Lists at or below the threshold are returned unchanged.
 */
export function collapseLongList<T>(
  items: readonly T[],
  {
    rankOf = () => null,
    isLinked = () => false,
    includesLinkedModels = false,
    href,
  }: {
    rankOf?: (item: T, index: number) => number | null | undefined;
    isLinked?: (item: T) => boolean;
    includesLinkedModels?: boolean;
    href?: string;
  } = {},
): CollapseResult<T> {
  if (items.length <= COLLAPSE_THRESHOLD) {
    return { shown: [...items], collapsedCount: 0, totalCount: items.length };
  }
  const ranks = items.map((item, index) => rankOf(item, index) ?? null);
  const hasRanks = ranks.some((r) => r !== null);
  const shown = items.filter((item, index) => {
    if (isLinked(item)) return true;
    if (!hasRanks) return index < COLLAPSE_TOP_COUNT;
    const rank = ranks[index];
    return rank !== null && rank <= COLLAPSE_TOP_COUNT;
  });
  const collapsedCount = items.length - shown.length;
  return {
    shown,
    collapsedCount,
    totalCount: items.length,
    ...(collapsedCount > 0
      ? {
          notice: {
            shownCount: shown.length,
            totalCount: items.length,
            topCount: COLLAPSE_TOP_COUNT,
            ranked: hasRanks,
            includesLinkedModels,
            ...(href ? { href } : {}),
          },
        }
      : {}),
  };
}

function comparisonRowRanks(comparison: Comparison): (number | null)[] {
  const direction = comparison.columns[0]?.direction ?? comparison.headline.direction;
  if (!direction || direction === "unknown") {
    return comparison.rows.map(() => null);
  }
  const ranks: (number | null)[] = [];
  let prevValue: number | null = null;
  let prevRank: number | null = null;
  comparison.rows.forEach((row, index) => {
    const cell = row.cells[0];
    const value = !cell || cell.shown.missing ? null : (cell.value ?? cell.numeric ?? null);
    if (value === null || !Number.isFinite(value)) {
      ranks.push(null);
      return;
    }
    const rank = prevRank !== null && prevValue === value ? prevRank : index + 1;
    ranks.push(rank);
    prevValue = value;
    prevRank = rank;
  });
  return ranks;
}

function protocolLinkHref(protocol: ClientProtocol | undefined, returnTo?: string): string | undefined {
  if (!protocol) return undefined;
  const suffix = returnTo ? `?return_to=${encodeURIComponent(returnTo)}` : "";
  return `${recordHref(protocol)}${suffix}`;
}

/** Collapse a comparison table with more than COLLAPSE_THRESHOLD rows using collapseLongList. */
export function collapseComparisonRows(
  comparison: Comparison,
  {
    lookup = () => null,
    returnTo,
  }: {
    lookup?: RecordLookup;
    returnTo?: string;
  } = {},
): DisplayComparison {
  const ranks = comparisonRowRanks(comparison);
  const href = protocolLinkHref(comparison.protocols[0], returnTo);
  const result = collapseLongList(comparison.rows, {
    rankOf: (_row, index) => ranks[index],
    isLinked: (row) => isLinkedToModel({ id: row.id, parentId: row.parentId }, lookup),
    includesLinkedModels: true,
    href,
  });
  if (!result.notice) return comparison;
  return {
    ...comparison,
    rows: result.shown,
    collapsed: result.notice,
  };
}

/** Protocol pages for the tests whose rows contain any of `ids`, with unique matched entry counts, ordered by count. */
export function protocolCountsForIds(
  ids: ReadonlySet<string>,
  comparisons: readonly Comparison[],
  returnTo?: string,
): ProtocolCount[] {
  if (ids.size === 0) return [];
  const hitsByHref = new Map<string, { id: string; label: string; href: string; matched: Set<string> }>();
  for (const c of comparisons) {
    const protocol = c.protocols[0];
    const href = protocolLinkHref(protocol, returnTo);
    if (!protocol || !href) continue;
    const matched = new Set<string>();
    for (const r of c.rows) {
      if (ids.has(r.id)) matched.add(r.id);
      if (r.parentId !== null && ids.has(r.parentId)) matched.add(r.parentId);
    }
    if (matched.size === 0) continue;
    const existing = hitsByHref.get(href);
    if (existing) for (const id of matched) existing.matched.add(id);
    else hitsByHref.set(href, { id: protocol.id, label: c.title, href, matched });
  }
  return [...hitsByHref.values()]
    .map(({ id, label, href, matched }) => ({ id, label, href, count: matched.size }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/** Protocol pages for the tests whose rows contain any of `ids`, ordered by hit count. */
export function protocolLinksForIds(
  ids: ReadonlySet<string>,
  comparisons: readonly Comparison[],
  returnTo?: string,
): ProtocolLink[] {
  return protocolCountsForIds(ids, comparisons, returnTo).map(({ label, href }) => ({ label, href }));
}

/**
 * Collapse "not a model record" entries from a board's not_ranked list when more than
 * COLLAPSE_THRESHOLD of them appear, keeping every other entry in original order. An entry is
 * counted only when one of the linked test pages lists it; one that no linked page lists stays
 * in the list, so the notice never points a reader to a page that lacks what it hides.
 */
export function collapseNotRanked(
  notRanked: readonly NotRanked[],
  {
    comparisons = [],
    returnTo,
  }: {
    comparisons?: readonly Comparison[];
    returnTo?: string;
  } = {},
): { shown: NotRanked[]; notice?: NotModelCollapseNotice; tests?: ProtocolCount[] } {
  const notModelIds = new Set(
    notRanked.filter((item) => item.reason === "not a model record").map((item) => item.model_id),
  );
  const listed = new Set<string>();
  for (const comparison of comparisons) {
    if (!protocolLinkHref(comparison.protocols[0], returnTo)) continue;
    for (const row of comparison.rows) {
      if (notModelIds.has(row.id)) listed.add(row.id);
      if (row.parentId !== null && notModelIds.has(row.parentId)) listed.add(row.parentId);
    }
  }
  if (listed.size <= COLLAPSE_THRESHOLD) {
    return { shown: [...notRanked] };
  }
  const tests = protocolCountsForIds(listed, comparisons, returnTo);
  return {
    shown: notRanked.filter((item) => !listed.has(item.model_id)),
    notice: {
      count: listed.size,
      totalCount: notRanked.length,
      protocolLinks: tests.map(({ label, href }) => ({ label, href })),
    },
    tests,
  };
}

/**
 * Collapse the page's ranking table when it exceeds COLLAPSE_THRESHOLD entries, and collapse
 * "not a model record" entries in evaluated-elsewhere when more than COLLAPSE_THRESHOLD of them
 * appear there, preserving full-board stats computed before collapsing.
 */
export function collapseLeaderboardForPage(
  leaderboard: LeaderboardResult,
  {
    lookup = () => null,
    protocolHref,
    boardNotRanked = [],
    comparisons = [],
    returnTo,
  }: {
    lookup?: RecordLookup;
    protocolHref?: string | null;
    boardNotRanked?: readonly NotRanked[];
    comparisons?: readonly Comparison[];
    returnTo?: string;
  } = {},
): DisplayLeaderboard {
  const rowResult = collapseLongList(leaderboard.rows, {
    rankOf: (row) => row.rank,
    isLinked: (row) => isLinkedToModel({ id: row.model_id, parentId: row.parent_id }, lookup),
    includesLinkedModels: true,
    href: protocolHref ?? undefined,
  });
  const boardNotModelIds = new Set(
    boardNotRanked.filter((item) => item.reason === "not a model record").map((item) => item.model_id),
  );
  const unrankedNotModels = leaderboard.unranked.filter((item) => boardNotModelIds.has(item.model_id));
  const collapseUnranked = unrankedNotModels.length > COLLAPSE_THRESHOLD;
  const shownUnranked = collapseUnranked
    ? leaderboard.unranked.filter((item) => !boardNotModelIds.has(item.model_id))
    : leaderboard.unranked;
  const collapsedUnranked: NotModelCollapseNotice | undefined = collapseUnranked
    ? {
        count: unrankedNotModels.length,
        totalCount: leaderboard.unranked.length,
        protocolLinks: protocolLinksForIds(
          new Set(unrankedNotModels.map((item) => item.model_id)),
          comparisons,
          returnTo,
        ),
      }
    : undefined;
  if (!rowResult.notice && !collapsedUnranked) return leaderboard;
  return {
    ...leaderboard,
    rows: rowResult.notice ? rowResult.shown : leaderboard.rows,
    unranked: shownUnranked,
    ...(rowResult.notice ? { collapsed: rowResult.notice, stats: boardStats(leaderboard) } : {}),
    ...(collapsedUnranked ? { collapsedUnranked } : {}),
  };
}

/**
 * Strip fields UseCaseComparison never renders and deduplicate repeated secondary metric
 * labels/titles so Next.js does not serialize redundant bytes into the page payload.
 */
export function prepareComparisonForClient(
  comparison: DisplayComparison,
  contested: Record<string, ResultContest[]>,
): PreparedComparison {
  const secondaryDict: { label: string; title?: string }[] = [];
  const dictIndex = new Map<string, number>();
  const contestedByRow: Record<string, Pick<DiscrepancySummary, "id" | "summary">[]> = {};

  const rows: PreparedComparisonRow[] = comparison.rows.map((row) => {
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
          };
        }),
      })),
    };
  });

  return {
    ...comparison,
    protocols: comparison.protocols.map((p) => ({ id: p.id, kind: p.kind, name: p.name })),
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
  const stats = leaderboard.stats ?? boardStats(leaderboard);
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
      evaluation_id: null,
      source_ids: [],
      source,
      telemetry,
    };
  });

  return {
    ...leaderboard,
    rows,
    stats,
  };
}

export type { NotRanked };

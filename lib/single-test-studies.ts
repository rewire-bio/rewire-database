/**
 * How many studies a single-test ranking's results come from, by the rule the use-case boards use:
 * sources that share a DOI, or are linked as companions (companion_of), are one study. Pure: the
 * caller passes the record lookup.
 */

import type { CatalogueRecord } from "@/shared/omics/catalogue-query";
import type { LeaderboardResult } from "./use-case-leaderboard";

export type RecordLookup = (id: string) => Pick<CatalogueRecord, "id" | "links" | "attributes"> | null;

const doiOf = (record: Pick<CatalogueRecord, "attributes"> | null) => {
  const doi = record?.attributes.doi;
  return typeof doi === "string" && doi.trim() ? doi.trim().toLowerCase() : null;
};

/** The number of studies behind the given source ids. */
export function studyCount(sourceIds: readonly string[], record: RecordLookup): number {
  const ids = [...new Set(sourceIds)];
  if (!ids.length) return 0;
  const parent = new Map<string, string>();
  const find = (key: string): string => {
    let root = key;
    while (parent.has(root) && parent.get(root) !== root) root = parent.get(root)!;
    parent.set(key, root);
    return root;
  };
  const join = (a: string, b: string) => {
    const [x, y] = [find(a), find(b)];
    if (x !== y) parent.set(x, y);
  };
  for (const id of ids) {
    parent.set(id, parent.get(id) ?? id);
    const found = record(id);
    const doi = doiOf(found);
    if (doi) join(id, `doi:${doi}`);
    for (const link of found?.links ?? []) {
      if (link.relation !== "companion_of") continue;
      join(id, link.target_id);
      const targetDoi = doiOf(record(link.target_id));
      if (targetDoi) join(id, `doi:${targetDoi}`);
    }
  }
  return new Set(ids.map(find)).size;
}

/** The number of studies the ranked rows of a single-test ranking come from. */
export function singleTestStudyCount(leaderboard: Pick<LeaderboardResult, "rows">, record: RecordLookup): number {
  return studyCount(leaderboard.rows.flatMap((row) => row.source_ids), record);
}

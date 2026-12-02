import { describe, expect, it } from "vitest";
import { singleTestStudyCount, studyCount } from "../lib/single-test-studies";
import { fixtureRow } from "./catalogue/fixtures/leaderboards";

type Source = { id: string; doi?: string; companions?: string[] };
const lookupOf = (sources: Source[]) => {
  const byId = new Map(sources.map((s) => [s.id, {
    id: s.id,
    attributes: s.doi ? { doi: s.doi } : {},
    links: (s.companions ?? []).map((target_id) => ({ relation: "companion_of", target_id })),
  }]));
  return (id: string) => byId.get(id) ?? null;
};

// The shape of the rhodopsin-wavelength-transfer single-test ranking: 5 rows citing 10 source
// records that belong to 2 studies (a paper with its supplement, data and code, and a second paper).
const rhodopsin = lookupOf([
  { id: "paper-a", doi: "10.1000/A" },
  { id: "supplement-a", doi: "10.1000/a" },
  { id: "data-a", companions: ["paper-a"] },
  { id: "code-a", companions: ["data-a"] },
  { id: "leaderboard-a" },
  { id: "paper-b", doi: "10.2000/B", companions: ["preprint-b"] },
  { id: "preprint-b" },
  { id: "supplement-b", doi: "10.2000/B" },
  { id: "data-b", companions: ["paper-b"] },
  { id: "code-b", companions: ["preprint-b"] },
]);
// leaderboard-a names paper-a as its companion from the other side.
const withReverse = (id: string) => (id === "paper-a" ? { id, attributes: { doi: "10.1000/A" }, links: [{ relation: "companion_of", target_id: "leaderboard-a" }] } : rhodopsin(id));

describe("studies behind a single-test ranking", () => {
  it("counts sources sharing a DOI, or linked as companions, as one study", () => {
    expect(studyCount(["paper-a", "supplement-a", "data-a", "code-a"], rhodopsin)).toBe(1);
    expect(studyCount(["paper-b", "preprint-b", "supplement-b", "data-b", "code-b"], rhodopsin)).toBe(1);
    expect(studyCount(["paper-a", "leaderboard-a"], withReverse)).toBe(1);
  });

  it("counts the rhodopsin shape, 5 rows from 10 sources, as 2 studies", () => {
    const rows = [
      ["paper-a", "supplement-a"], ["data-a", "code-a"], ["leaderboard-a"], ["paper-b", "preprint-b", "supplement-b"], ["data-b", "code-b"],
    ].map((source_ids, i) => fixtureRow({ model_id: `m${i}`, source_ids }));
    expect(new Set(rows.flatMap((r) => r.source_ids)).size).toBe(10);
    expect(singleTestStudyCount({ rows }, withReverse)).toBe(2);
  });

  it("counts every row from one study as one, and an unlinked source as its own study", () => {
    const rows = [fixtureRow({ model_id: "a", source_ids: ["paper-a"] }), fixtureRow({ model_id: "b", source_ids: ["supplement-a"] })];
    expect(singleTestStudyCount({ rows }, rhodopsin)).toBe(1);
    expect(studyCount(["paper-a", "unknown-source"], rhodopsin)).toBe(2);
    expect(studyCount([], rhodopsin)).toBe(0);
  });
});

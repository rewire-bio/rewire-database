import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { CatalogueRecord } from "../shared/omics/catalogue-query";
import type { Comparison, ComparisonRow } from "../lib/use-case-comparisons";
import type { Board } from "../lib/boards";
import type { LeaderboardResult } from "../lib/use-case-leaderboard";
import {
  COLLAPSE_RULE_SENTENCE,
  NON_MODEL_COLLAPSE_THRESHOLD,
  collapseComparisonRows,
  collapseLeaderboardForPage,
  collapseToolsList,
  hasModelRecord,
  partitionBoardNotRanked,
  prepareComparisonForClient,
  prepareLeaderboardForClient,
} from "../lib/use-case-collapse";
import UseCaseComparison from "../components/catalogue/UseCaseComparison";
import { UnifiedLeaderboard } from "../components/catalogue/UnifiedLeaderboard";
import { UseCaseBoard } from "../components/catalogue/UseCaseBoard";
import { VARIANT_BOARD, fixtureRow } from "./catalogue/fixtures/leaderboards";

vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    prefetch: _prefetch,
    ...props
  }: {
    children: React.ReactNode;
    href: string;
    prefetch?: boolean;
    [key: string]: unknown;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const record = (id: string, kind: CatalogueRecord["kind"], name = `Record ${id}`): CatalogueRecord =>
  ({ id, kind, name, description: "", status: "source_checked", facets: {}, source_ids: [], links: [], attributes: {} }) as CatalogueRecord;

const row = (id: string, name: string, parentId: string | null = null): ComparisonRow => ({
  id,
  name,
  detail: null,
  parentId,
  methodTypes: [],
  origin: "independent_paper",
  resultIds: [`res-${id}`],
  cells: [
    {
      printed: "0.8",
      numeric: 0.8,
      best: false,
      shown: { text: "0.80", missing: false },
      qualifier: null,
      secondary: [{ label: "Recall", text: "0.75", missing: false, title: "Recall on test set" }],
    },
  ],
});

const comparisonWith = (rows: ComparisonRow[], withProtocol = true): Comparison => ({
  id: "comp-1",
  title: "Challenge Protocol",
  endpoint: "Perturbation response",
  columnEndpoints: [],
  relevance: "direct",
  layout: "metrics",
  headline: { metric: "pearson", label: "Pearson", direction: "higher" },
  columns: [{ label: "Pearson", metric: "pearson", qualifier: null, direction: "higher" }],
  rows,
  origins: ["independent_paper"],
  limitations: [],
  protocols: withProtocol ? [record("prot-vcc", "protocol", "VCC Protocol")] : [],
  mappingIds: ["map-1"],
  legend: [],
});

const RELEASE = "2026-12-01-c49b46a36945";

describe("hasModelRecord", () => {
  const known: Record<string, CatalogueRecord> = {
    "model-a": record("model-a", "model"),
    "method-b": record("method-b", "method"),
    "pipe-c": record("pipe-c", "pipeline"),
    "svc-d": record("svc-d", "service"),
    "cfg-e": record("cfg-e", "configuration"),
  };
  const lookup = (id: string) => known[id] ?? null;

  it("identifies model, method, pipeline and service records and rejects bare configurations", () => {
    expect(hasModelRecord({ id: "cfg-1", parentId: "model-a" }, lookup)).toBe(true);
    expect(hasModelRecord({ id: "cfg-2", parentId: "method-b" }, lookup)).toBe(true);
    expect(hasModelRecord({ id: "cfg-3", parentId: "pipe-c" }, lookup)).toBe(true);
    expect(hasModelRecord({ id: "cfg-4", parentId: "svc-d" }, lookup)).toBe(true);
    expect(hasModelRecord({ id: "cfg-5", parentId: "cfg-e" }, lookup)).toBe(false);
    expect(hasModelRecord({ id: "cfg-e", parentId: null }, lookup)).toBe(false);
    expect(hasModelRecord({ id: "model-a", parentId: null }, lookup)).toBe(true);
    expect(hasModelRecord({ id: "cfg-1", parentId: "missing-parent" }, lookup)).toBe(true);
  });
});

describe("comparison collapse rule", () => {
  const known: Record<string, CatalogueRecord> = {
    "model-scvi": record("model-scvi", "model", "scVI"),
    "base-linear": record("base-linear", "configuration", "Linear baseline"),
  };
  const lookup = (id: string) => known[id] ?? null;

  it("leaves tables with 20 or fewer unranked non-model entries uncollapsed", () => {
    const rows = Array.from({ length: NON_MODEL_COLLAPSE_THRESHOLD }, (_, i) => row(`sub-${i}`, `Submission ${i}`));
    const result = collapseComparisonRows(comparisonWith(rows), { lookup, releaseId: RELEASE });
    expect(result.comparison.rows).toHaveLength(NON_MODEL_COLLAPSE_THRESHOLD);
    expect(result.comparison.collapsedNonModel).toBeUndefined();
    expect(result.omittedIds).toEqual([]);
  });

  it("collapses more than 20 unranked entries without a model record while keeping model records, baselines and ranked rows", () => {
    const submissions = Array.from({ length: 25 }, (_, i) => row(`sub-${i}`, `Submission ${i}`));
    const modelRow = row("cfg-scvi", "scVI", "model-scvi");
    const baselineRow = row("base-linear", "Linear baseline");
    const rankedNonModel = row("cfg-ranked", "Ranked method");
    const { comparison, omittedIds } = collapseComparisonRows(
      comparisonWith([modelRow, baselineRow, rankedNonModel, ...submissions]),
      {
        lookup,
        baselineIds: ["base-linear"],
        rankedIds: new Set(["cfg-ranked"]),
        releaseId: RELEASE,
        returnTo: "/use-cases/test/",
      },
    );

    expect(comparison.rows.map((r) => r.id)).toEqual(["cfg-scvi", "base-linear", "cfg-ranked"]);
    expect(omittedIds).toHaveLength(25);
    expect(comparison.collapsedNonModel).toEqual({
      count: 25,
      href: "/database/protocol/prot-vcc/?return_to=%2Fuse-cases%2Ftest%2F",
      linkLabel: "Open VCC Protocol for all entries",
    });

    const html = renderToStaticMarkup(
      <UseCaseComparison
        comparison={prepareComparisonForClient(comparison, {})}
        useCasePath="/use-cases/test/"
        baselineIds={["base-linear"]}
      />,
    );
    expect(html).toContain("scVI");
    expect(html).toContain("Linear baseline");
    expect(html).toContain("Ranked method");
    expect(html).toContain("25");
    expect(html).toContain("entries with no model record");
    expect(html).toContain(COLLAPSE_RULE_SENTENCE);
    expect(html).toContain("/database/protocol/prot-vcc/");
  });

  it("renders a collapsed count and link without an empty table when no rows remain", () => {
    const submissions = Array.from({ length: 22 }, (_, i) => row(`sub-${i}`, `Submission ${i}`));
    const { comparison } = collapseComparisonRows(comparisonWith(submissions, false), {
      lookup,
      releaseId: RELEASE,
    });
    expect(comparison.rows).toHaveLength(0);
    expect(comparison.collapsedNonModel?.href).toBe(`/omics/releases/${RELEASE}/records.jsonl`);

    const html = renderToStaticMarkup(<UseCaseComparison comparison={comparison} useCasePath="/use-cases/test/" />);
    expect(html).not.toContain("<table");
    expect(html).not.toContain("Single reported result");
    expect(html).toContain("22");
    expect(html).toContain(COLLAPSE_RULE_SENTENCE);
    expect(html).toContain(`/omics/releases/${RELEASE}/records.jsonl`);
  });
});

describe("leaderboard and board collapse rule", () => {
  it("collapses more than 20 unranked entries without a model record in the page leaderboard", () => {
    const known: Record<string, CatalogueRecord> = {
      "model-alpha": record("model-alpha", "model", "Alpha"),
    };
    const lookup = (id: string) => known[id] ?? null;
    const submissions = Array.from({ length: 25 }, (_, i) =>
      fixtureRow({ model_id: `sub-${i}`, model_name: `Sub ${i}`, parent_id: null, rank: i + 2 }),
    );
    const board: LeaderboardResult = {
      ...VARIANT_BOARD,
      rows: [
        fixtureRow({ model_id: "cfg-alpha", model_name: "Alpha", parent_id: "model-alpha", rank: 1 }),
        fixtureRow({ model_id: "cfg-base", model_name: "Base", parent_id: null, is_baseline: true, rank: 27 }),
        ...submissions,
      ],
      unranked: Array.from({ length: 21 }, (_, i) => ({
        model_id: `unranked-sub-${i}`,
        model_name: `Unranked ${i}`,
        model_href: `/database/configuration/unranked-sub-${i}/`,
        coverage: { evaluated: 1, relevant: 2 },
      })),
    };

    const collapsed = collapseLeaderboardForPage(board, {
      lookup,
      baselineIds: ["cfg-base"],
      protocolHref: "/database/protocol/prot-vcc/",
      protocolName: "VCC Protocol",
      releaseId: RELEASE,
    });

    expect(collapsed.rows.map((r) => r.model_id)).toEqual(["cfg-alpha", "cfg-base"]);
    expect(collapsed.collapsedNonModel).toEqual({
      count: 25,
      href: "/database/protocol/prot-vcc/",
      linkLabel: "Open VCC Protocol for all entries",
    });
    expect(collapsed.unranked).toHaveLength(0);
    expect(collapsed.collapsedUnrankedNonModel?.count).toBe(21);

    const html = renderToStaticMarkup(<UnifiedLeaderboard boards={[prepareLeaderboardForClient(collapsed)]} />);
    expect(html).toContain("Alpha");
    expect(html).toContain("Base");
    expect(html).toContain("25");
    expect(html).toContain(COLLAPSE_RULE_SENTENCE);
    expect(html).toContain("/database/protocol/prot-vcc/");
  });

  it("partitions UseCaseBoard not_ranked items while keeping ranked rows and study lists", () => {
    const notRanked = [
      { model_id: "one-study-model", name: "One Study Model", reason: "one study" as const, study_ids: ["s1"] },
      ...Array.from({ length: 25 }, (_, i) => ({
        model_id: `sub-${i}`,
        name: `Submission ${i}`,
        reason: "not a model record" as const,
        study_ids: ["s1"],
      })),
    ];
    const { shown, collapsedCount } = partitionBoardNotRanked(notRanked);
    expect(collapsedCount).toBe(25);
    expect(shown.map((x) => x.model_id)).toEqual(["one-study-model"]);

    const board: Board = {
      use_case: "test",
      use_case_id: "u-test",
      title: "Test",
      release_id: RELEASE,
      released_at: "2026-12-01T00:00:00Z",
      method: "bradley-terry",
      summary: "Summary.",
      counts: { studies: 2, groups: 2, models: 28, ranked: 2, one_study: 1, not_a_model: 25, not_connected: 0, too_few: 0 },
      rows: [
        {
          model_id: "m1",
          record_ids: ["m1"],
          name: "Model 1",
          positions: [1, 1],
          strength: 0.8,
          interval: [0.7, 0.9],
          studies: { s1: 2, s2: 2 },
          opponents: 1,
          comparisons: 4,
          basis: "several studies",
        },
        {
          model_id: "m2",
          record_ids: ["m2"],
          name: "Model 2",
          positions: [2, 2],
          strength: 0.2,
          interval: [0.1, 0.3],
          studies: { s1: 2, s2: 2 },
          opponents: 1,
          comparisons: 4,
          basis: "several studies",
        },
      ],
      not_ranked: notRanked,
      studies: {
        s1: { source_ids: ["src-1"], dois: ["10.1000/1"] },
        s2: { source_ids: ["src-2"], dois: ["10.1000/2"] },
      },
    };

    const html = renderToStaticMarkup(<UseCaseBoard board={board} record={() => null} returnTo="/use-cases/test/" />);
    expect(html).toContain("Model 1");
    expect(html).toContain("Model 2");
    expect(html).toContain("doi:10.1000/1");
    expect(html).toContain("One Study Model: compared in one study only");
    expect(html).not.toContain("Submission 0");
    expect(html).toContain("25 entries with no model record are omitted from this list.");
    expect(html).toContain(COLLAPSE_RULE_SENTENCE);
    expect(html).toContain(`/omics/releases/${RELEASE}/records.jsonl`);
  });

  it("collapses tools without a model record while keeping model records and baselines", () => {
    const tools = [
      { id: "model-1", name: "Model 1", href: "/database/model/model-1/", methodTypes: [], configurations: 1 },
      { id: "base-1", name: "Baseline 1", href: "/database/configuration/base-1/", methodTypes: ["baseline"], configurations: 1 },
      ...Array.from({ length: 22 }, (_, i) => ({
        id: `sub-${i}`,
        name: `Submission ${i}`,
        href: `/database/configuration/sub-${i}/`,
        methodTypes: [],
        configurations: 1,
      })),
    ];
    const res = collapseToolsList(tools, { baselineIds: ["base-1"] });
    expect(res.shown.map((t) => t.id)).toEqual(["model-1", "base-1"]);
    expect(res.collapsedCount).toBe(22);
  });
});

import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { CatalogueRecord } from "../shared/omics/catalogue-query";
import type { Comparison, ComparisonRow } from "../lib/use-case-comparisons";
import type { Board } from "../lib/boards";
import type { LeaderboardResult } from "../lib/use-case-leaderboard";
import { generateLeaderboardItemListJsonLd } from "../lib/catalogue-seo";
import { generateUseCaseTakeaway } from "../lib/geo-takeaway";
import {
  COLLAPSE_THRESHOLD,
  COLLAPSE_TOP_COUNT,
  collapseComparisonRows,
  collapseLeaderboardForPage,
  collapseLongList,
  isLinkedToModel,
  prepareComparisonForClient,
  prepareLeaderboardForClient,
} from "../lib/use-case-collapse";
import UseCaseComparison from "../components/catalogue/UseCaseComparison";
import { UnifiedLeaderboard } from "../components/catalogue/UnifiedLeaderboard";
import { UseCaseBoard } from "../components/catalogue/UseCaseBoard";
import { GeoTakeaway } from "../components/catalogue/GeoTakeaway";
import { CollapsedListNotice } from "../components/catalogue/CollapsedListNotice";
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

const row = (id: string, name: string, score = 0.8, parentId: string | null = null): ComparisonRow => ({
  id,
  name,
  detail: null,
  parentId,
  methodTypes: [],
  origin: "independent_paper",
  resultIds: [`res-${id}`],
  cells: [
    {
      printed: String(score),
      numeric: score,
      value: score,
      best: false,
      shown: { text: score.toFixed(2), missing: false },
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

describe("isLinkedToModel", () => {
  const known: Record<string, CatalogueRecord> = {
    "model-a": record("model-a", "model"),
    "method-b": record("method-b", "method"),
    "pipe-c": record("pipe-c", "pipeline"),
    "svc-d": record("svc-d", "service"),
    "cfg-e": record("cfg-e", "configuration"),
  };
  const lookup = (id: string) => known[id] ?? null;

  it("matches entries linked to a model, method or pipeline record", () => {
    expect(isLinkedToModel({ id: "cfg-1", parentId: "model-a" }, lookup)).toBe(true);
    expect(isLinkedToModel({ id: "cfg-2", parentId: "method-b" }, lookup)).toBe(true);
    expect(isLinkedToModel({ id: "cfg-3", parentId: "pipe-c" }, lookup)).toBe(true);
    expect(isLinkedToModel({ id: "cfg-4", parentId: "svc-d" }, lookup)).toBe(false);
    expect(isLinkedToModel({ id: "cfg-5", parentId: "cfg-e" }, lookup)).toBe(false);
    expect(isLinkedToModel({ id: "cfg-e", parentId: null }, lookup)).toBe(false);
    expect(isLinkedToModel({ id: "model-a", parentId: null }, lookup)).toBe(true);
    expect(isLinkedToModel({ id: "cfg-1", parentId: "missing-parent" }, lookup)).toBe(false);
    expect(isLinkedToModel({ id: "unlisted", href: "/database/method/unlisted/" }, lookup)).toBe(true);
    expect(isLinkedToModel({ id: "unlisted", href: "/database/configuration/unlisted/" }, lookup)).toBe(false);
  });
});

describe("collapseLongList helper", () => {
  it("leaves a list of 100 entries completely unchanged", () => {
    const items = Array.from({ length: COLLAPSE_THRESHOLD }, (_, i) => ({
      id: `item-${i + 1}`,
      rank: i + 1,
      linked: false,
    }));
    const result = collapseLongList(items, {
      rankOf: (x) => x.rank,
      isLinked: (x) => x.linked,
      includesLinkedModels: true,
      href: "/database/protocol/prot-1/",
    });
    expect(result.shown).toHaveLength(COLLAPSE_THRESHOLD);
    expect(result.collapsedCount).toBe(0);
    expect(result.totalCount).toBe(COLLAPSE_THRESHOLD);
    expect(result.notice).toBeUndefined();
  });

  it("collapses 101 entries to top 20 plus linked entries and counts the rest", () => {
    const items = Array.from({ length: COLLAPSE_THRESHOLD + 1 }, (_, i) => ({
      id: `item-${i + 1}`,
      rank: i + 1,
      linked: i + 1 === 45 || i + 1 === 88,
    }));
    const result = collapseLongList(items, {
      rankOf: (x) => x.rank,
      isLinked: (x) => x.linked,
      includesLinkedModels: true,
      href: "/database/protocol/prot-1/",
    });
    expect(result.shown.map((x) => x.rank)).toEqual([
      ...Array.from({ length: COLLAPSE_TOP_COUNT }, (_, i) => i + 1),
      45,
      88,
    ]);
    expect(result.collapsedCount).toBe(COLLAPSE_THRESHOLD + 1 - (COLLAPSE_TOP_COUNT + 2));
    expect(result.notice).toEqual({
      shownCount: COLLAPSE_TOP_COUNT + 2,
      totalCount: COLLAPSE_THRESHOLD + 1,
      topCount: COLLAPSE_TOP_COUNT,
      ranked: true,
      includesLinkedModels: true,
      href: "/database/protocol/prot-1/",
    });
  });

  it("keeps a linked entry at rank 500 with its real rank", () => {
    const items = Array.from({ length: 600 }, (_, i) => ({
      id: `item-${i + 1}`,
      rank: i + 1,
      linked: i + 1 === 500,
    }));
    const result = collapseLongList(items, {
      rankOf: (x) => x.rank,
      isLinked: (x) => x.linked,
      includesLinkedModels: true,
    });
    expect(result.shown).toHaveLength(COLLAPSE_TOP_COUNT + 1);
    const rank500 = result.shown[result.shown.length - 1];
    expect(rank500.id).toBe("item-500");
    expect(rank500.rank).toBe(500);
    expect(result.collapsedCount).toBe(600 - (COLLAPSE_TOP_COUNT + 1));
  });

  it("keeps all entries tied at rank 20", () => {
    const items = Array.from({ length: 120 }, (_, i) => ({
      id: `item-${i + 1}`,
      rank: i === 19 || i === 20 || i === 21 ? 20 : i + 1,
      linked: false,
    }));
    const result = collapseLongList(items, {
      rankOf: (x) => x.rank,
      isLinked: (x) => x.linked,
      includesLinkedModels: true,
    });
    expect(result.shown.filter((x) => x.rank === 20)).toHaveLength(3);
    expect(result.shown).toHaveLength(COLLAPSE_TOP_COUNT + 2);
    expect(result.collapsedCount).toBe(120 - (COLLAPSE_TOP_COUNT + 2));
  });

  it("keeps the first 20 plus linked entries when a list has no ranks", () => {
    const items = Array.from({ length: 110 }, (_, i) => ({
      id: `item-${i + 1}`,
      linked: i === 55,
    }));
    const result = collapseLongList(items, {
      isLinked: (x) => x.linked,
      includesLinkedModels: true,
    });
    expect(result.shown.map((x) => x.id)).toEqual([
      ...Array.from({ length: COLLAPSE_TOP_COUNT }, (_, i) => `item-${i + 1}`),
      "item-56",
    ]);
    expect(result.collapsedCount).toBe(110 - (COLLAPSE_TOP_COUNT + 1));
    expect(result.notice?.ranked).toBe(false);
  });
});

describe("comparison, leaderboard and board collapsing", () => {
  const known: Record<string, CatalogueRecord> = {
    "model-scvi": record("model-scvi", "model", "scVI"),
  };
  const lookup = (id: string) => known[id] ?? null;

  it("leaves comparisons at or below 100 rows untouched", () => {
    const rows = Array.from({ length: COLLAPSE_THRESHOLD }, (_, i) => row(`sub-${i}`, `Submission ${i}`, 1 - i * 0.001));
    const result = collapseComparisonRows(comparisonWith(rows), { lookup, returnTo: "/use-cases/test/" });
    expect(result.rows).toHaveLength(COLLAPSE_THRESHOLD);
    expect(result.collapsed).toBeUndefined();
  });

  it("collapses comparisons over 100 rows and renders the plain-English notice linking to the protocol page", () => {
    const rows = Array.from({ length: 120 }, (_, i) =>
      row(`sub-${i}`, i === 60 ? "scVI" : `Submission ${i}`, 1 - i * 0.005, i === 60 ? "model-scvi" : null),
    );
    const collapsed = collapseComparisonRows(comparisonWith(rows), {
      lookup,
      returnTo: "/use-cases/test/",
    });

    expect(collapsed.rows).toHaveLength(COLLAPSE_TOP_COUNT + 1);
    expect(collapsed.rows.some((r) => r.id === "sub-60")).toBe(true);
    expect(collapsed.collapsed).toEqual({
      shownCount: COLLAPSE_TOP_COUNT + 1,
      totalCount: 120,
      topCount: COLLAPSE_TOP_COUNT,
      ranked: true,
      includesLinkedModels: true,
      href: "/database/protocol/prot-vcc/?return_to=%2Fuse-cases%2Ftest%2F",
    });

    const html = renderToStaticMarkup(
      <UseCaseComparison
        comparison={prepareComparisonForClient(collapsed, {})}
        useCasePath="/use-cases/test/"
      />,
    );
    expect(html).toContain("scVI");
    expect(html).toContain(`Showing 21 of 120 entries: the top ${COLLAPSE_TOP_COUNT} and any that are a model in this database.`);
    expect(html).toContain('href="/database/protocol/prot-vcc/?return_to=%2Fuse-cases%2Ftest%2F"');
    expect(html).toContain("See all 120 on");
    expect(html).not.toContain("Showing the top 10");
    expect(html).not.toContain("Show all 21 rows");
    expect(html).not.toMatch(/non-model|unranked|entries with no model record/i);
  });

  it("preserves full-ranking takeaway, stats and ItemList JSON-LD for a 1,048-entry ranking", () => {
    const rows = Array.from({ length: 1048 }, (_, i) =>
      fixtureRow({
        model_id: `sub-${i + 1}`,
        model_name: i === 0 ? "True First Model [sub 1]" : `Submission ${i + 1}`,
        model_href: `/database/configuration/sub-${i + 1}/`,
        parent_id: null,
        rank: i + 1,
        raw_metric_value: 0.9 - i * 0.0005,
        display_value: (0.9 - i * 0.0005).toFixed(5),
        independent: i % 2 === 0,
      }),
    );
    const fullBoard: LeaderboardResult = {
      ...VARIANT_BOARD,
      rows,
      unranked: [],
    };

    const takeaway = generateUseCaseTakeaway({ leaderboard: fullBoard });
    const takeawayHtml = renderToStaticMarkup(<GeoTakeaway data={takeaway} testId="use-case-geo-takeaway" />);
    expect(takeawayHtml).toContain("True First Model [sub 1]");
    expect(takeawayHtml).toContain("1048 tools have a value on this protocol");

    const collapsed = collapseLeaderboardForPage(fullBoard, {
      lookup,
      protocolHref: "/database/protocol/prot-vcc/?return_to=%2Fuse-cases%2Fgenetic-perturbation-response%2F",
    });
    expect(collapsed.rows).toHaveLength(COLLAPSE_TOP_COUNT);
    expect(collapsed.stats?.rows).toBe(1048);
    expect(collapsed.stats?.independent).toBe(524);

    const prepared = prepareLeaderboardForClient(collapsed);
    const lbHtml = renderToStaticMarkup(<UnifiedLeaderboard boards={[prepared]} />);
    const jsonLdMatch = lbHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    expect(jsonLdMatch).not.toBeNull();
    const jsonLd = JSON.parse(jsonLdMatch![1].replace(/\\u003c/g, "<"));
    expect(jsonLd.numberOfItems).toBe(1048);
    expect(jsonLd.itemListElement).toHaveLength(COLLAPSE_TOP_COUNT);
    expect(jsonLd.itemListElement[0].name).toBe("True First Model [sub 1]");
    expect(jsonLd.itemListElement[0].position).toBe(1);

    expect(lbHtml).toContain("524 of 1048 results (50%) come from an independent study");
    expect(lbHtml).toContain(`Showing the top ${COLLAPSE_TOP_COUNT} of 1,048 entries, and any that are a model in this database.`);
    expect(lbHtml).toContain("See all 1,048 on");
    expect(lbHtml).toContain("/database/protocol/prot-vcc/");

    // Shared generateLeaderboardItemListJsonLd does not cap rows on its own (homepage boards keep all rows);
    // callers such as the use-case page slice rows and pass totalItems when collapsing.
    const directJsonLd = generateLeaderboardItemListJsonLd({
      name: "Full board",
      description: "Full board",
      rows: fullBoard.rows,
    });
    expect(directJsonLd.numberOfItems).toBe(1048);
    expect(directJsonLd.itemListElement).toHaveLength(1048);
    expect(directJsonLd.itemListElement[0].name).toBe("True First Model [sub 1]");
  });

  it("never collapses evaluated-elsewhere by position when not-a-model entries are 100 or fewer", () => {
    const unranked = Array.from({ length: 154 }, (_, i) => ({
      model_id: `tool-${i}`,
      model_name: `Tool ${i}`,
      model_href: `/database/configuration/tool-${i}/`,
      coverage: { evaluated: 1, relevant: 2 },
    }));
    const boardNotRanked = Array.from({ length: 22 }, (_, i) => ({
      model_id: `tool-${i}`,
      name: `Tool ${i}`,
      reason: "not a model record" as const,
      study_ids: ["s1"],
    }));
    const board: LeaderboardResult = { ...VARIANT_BOARD, unranked };
    const collapsed = collapseLeaderboardForPage(board, { lookup, boardNotRanked });
    expect(collapsed.unranked).toHaveLength(154);
    expect(collapsed.collapsedUnranked).toBeUndefined();

    const html = renderToStaticMarkup(<UnifiedLeaderboard boards={[collapsed]} emitJsonLd={false} />);
    expect(html).toContain("154 tools are evaluated elsewhere");
    expect(html).toContain("Tool 153");
    expect(html).not.toContain("not listed");
  });

  it("collapses not-a-model entries in evaluated-elsewhere when more than 100 appear there, linking protocol pages", () => {
    const named = Array.from({ length: 15 }, (_, i) => ({
      model_id: `named-${i}`,
      model_name: `Named Tool ${i}`,
      model_href: `/database/model/named-${i}/`,
      coverage: { evaluated: 1, relevant: 2 },
    }));
    const notModels = Array.from({ length: 105 }, (_, i) => ({
      model_id: `sub-${i}`,
      model_name: `Submission ${i}`,
      model_href: `/database/configuration/sub-${i}/`,
      coverage: { evaluated: 1, relevant: 2 },
    }));
    const boardNotRanked = notModels.map((item) => ({
      model_id: item.model_id,
      name: item.model_name,
      reason: "not a model record" as const,
      study_ids: ["s1"],
    }));
    const comp = comparisonWith(
      notModels.map((item) => row(item.model_id, item.model_name, 0.5)),
    );
    const board: LeaderboardResult = { ...VARIANT_BOARD, unranked: [...notModels, ...named] };
    const collapsed = collapseLeaderboardForPage(board, {
      lookup,
      boardNotRanked,
      comparisons: [comp],
      returnTo: "/use-cases/test/",
    });
    expect(collapsed.unranked.map((u) => u.model_id)).toEqual(named.map((n) => n.model_id));
    expect(collapsed.collapsedUnranked).toEqual({
      count: 105,
      totalCount: 120,
      protocolLinks: [
        {
          label: "Challenge Protocol",
          href: "/database/protocol/prot-vcc/?return_to=%2Fuse-cases%2Ftest%2F",
        },
      ],
    });

    const html = renderToStaticMarkup(<UnifiedLeaderboard boards={[collapsed]} emitJsonLd={false} />);
    expect(html).toContain("120 tools are evaluated elsewhere");
    for (let i = 0; i < 15; i++) expect(html).toContain(`Named Tool ${i}`);
    expect(html).not.toContain("Submission 0");
    expect(html).toContain("105 entries that are not models in this database are not listed.");
    expect(html).toContain('href="/database/protocol/prot-vcc/?return_to=%2Fuse-cases%2Ftest%2F"');
  });

  it("shows all non-model-reason entries and collapses all not-a-model entries on UseCaseBoard when over 100", () => {
    const named = Array.from({ length: 15 }, (_, i) => ({
      model_id: `named-${i}`,
      name: `Named Model ${i}`,
      reason: (i === 14 ? "not compared with the main group" : "one study") as Board["not_ranked"][number]["reason"],
      study_ids: ["s1"],
    }));
    const notModelsA = Array.from({ length: 1000 }, (_, i) => ({
      model_id: `sub-a-${i}`,
      name: `Submission A ${i}`,
      reason: "not a model record" as const,
      study_ids: ["s1"],
    }));
    const notModelsB = Array.from({ length: 69 }, (_, i) => ({
      model_id: `sub-b-${i}`,
      name: `Submission B ${i}`,
      reason: "not a model record" as const,
      study_ids: ["s2"],
    }));
    // Not models either, but no test on the page lists them: they must stay in the list.
    const notModelsUnlisted = Array.from({ length: 7 }, (_, i) => ({
      model_id: `sub-unlisted-${i}`,
      name: `Unlisted Method ${i}`,
      reason: "not a model record" as const,
      study_ids: ["s3"],
    }));
    const compA = comparisonWith(
      notModelsA.map((m) => row(m.model_id, m.name, 0.5)),
    );
    const compB: Comparison = {
      ...comparisonWith(notModelsB.map((m) => row(m.model_id, m.name, 0.4))),
      id: "comp-2",
      title: "Second Benchmark",
      protocols: [record("prot-second", "protocol", "Second Protocol")],
    };
    const board: Board = {
      use_case: "test",
      use_case_id: "u-test",
      title: "Test",
      release_id: RELEASE,
      released_at: "2026-12-01T00:00:00Z",
      method: "bradley-terry",
      summary: "Summary.",
      counts: { studies: 2, groups: 2, models: 1086, ranked: 2, one_study: 14, not_a_model: 1069, not_connected: 1, too_few: 0 },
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
      not_ranked: [...notModelsA, ...named, ...notModelsB, ...notModelsUnlisted],
      studies: {
        s1: { source_ids: ["src-1"], dois: ["10.1000/1"] },
        s2: { source_ids: ["src-2"], dois: ["10.1000/2"] },
      },
    };

    const html = renderToStaticMarkup(
      <UseCaseBoard board={board} record={() => null} returnTo="/use-cases/test/" comparisons={[compA, compB]} />,
    );
    expect(html).toContain("Model 1");
    expect(html).toContain("doi:10.1000/1");
    for (let i = 0; i < 15; i++) expect(html).toContain(`Named Model ${i}`);
    expect(html).toContain("Named Model 14: not compared with the main group of models");
    expect(html).not.toContain("Submission A 0");
    expect(html).not.toContain("Submission B 0");
    for (let i = 0; i < 7; i++) expect(html).toContain(`Unlisted Method ${i}`);
    expect(html).toContain("1,069 entries that are not models in this database are not listed.");
    expect(html).toContain("See them on the test pages:");
    expect(html).toContain('href="/database/protocol/prot-vcc/?return_to=%2Fuse-cases%2Ftest%2F"');
    expect(html).toContain('href="/database/protocol/prot-second/?return_to=%2Fuse-cases%2Ftest%2F"');
  });

  it("always includes a link in CollapsedListNotice when href is absent", () => {
    const html = renderToStaticMarkup(
      <CollapsedListNotice
        notice={{ shownCount: 20, totalCount: 101, topCount: 20, ranked: true, includesLinkedModels: true }}
        as="p"
      />,
    );
    expect(html).toContain('href="#evidence"');
    expect(html).not.toContain("not listed here");
  });
});

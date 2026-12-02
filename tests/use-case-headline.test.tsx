import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Board, BoardRow, BoardsFile } from "../lib/boards";
import { GeoTakeaway } from "../components/catalogue/GeoTakeaway";
import {
  homepageTakeaway,
  noOrderText,
  placeOfText,
  positionsLabel,
  headlineForUseCase,
  singleTestNote,
} from "../lib/use-case-headline";
import { EMPTY_BOARD, VARIANT_BOARD } from "./catalogue/fixtures/leaderboards";
import fixture from "./fixtures/boards.json";

// The splicing board from tests/fixtures/boards.json, with positions and bases set per test.
const splicing = () => structuredClone((fixture as unknown as BoardsFile).boards.find((b) => b.use_case === "splicing-follow-up")!);
type Shape = [name: string, positions: [number, number], basis?: BoardRow["basis"]];
function boardOf(shape: Shape[]): Board {
  const board = splicing();
  const template = board.rows[0];
  board.rows = shape.map(([name, positions, basis = "several studies"], i) => ({ ...template, model_id: `m${i}`, record_ids: [`m${i}`], name, positions, basis }));
  board.counts = { ...board.counts, ranked: board.rows.length };
  return board;
}
const headline = (board?: Board | null, leaderboard = VARIANT_BOARD, singleTestStudies?: number) => headlineForUseCase({ leaderboard, board, singleTestStudies });
const text = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();

describe("which ranking leads a use case", () => {
  it("names one model when it alone holds first place, settled", () => {
    const h = headline(boardOf([["CADD", [1, 1]], ["phyloP", [2, 6]], ["Enformer", [2, 4]]]));
    expect(h.lead).toBe("order");
    expect(h.leaders.map((r) => r.name)).toEqual(["CADD"]);
    expect(h.takeaway.primaryStatement).toBe(
      'For "Fixture variant effect", CADD comes first in the ranking across 9 studies, and no other model could be first. Its place rests on comparisons from several studies.',
    );
    expect(h.takeaway.highlights).toBeUndefined();
    // A settled first place needs no explanation of ranges; the counts are left to the section.
    expect(h.takeaway.secondaryStatement).toBe("A second ranking, below this one, shows the results of one test.");
    expect(h.noOrder).toBeNull();
  });

  it("never names a single winner when three models share the top places", () => {
    const h = headline(boardOf([["Pangolin", [1, 3]], ["AlphaGenome", [1, 3]], ["SpliceAI", [1, 3]], ["MMSplice", [4, 5]]]));
    const statement = h.takeaway.primaryStatement;
    expect(h.leaders).toHaveLength(3);
    expect(statement).toBe(
      'For "Fixture variant effect", no single model comes first in the ranking across 9 studies. Pangolin (positions 1 to 3), AlphaGenome (positions 1 to 3) and SpliceAI (positions 1 to 3) could each be first; the studies do not separate them. Each rests on comparisons from several studies.',
    );
    expect(statement).not.toMatch(/(Pangolin|AlphaGenome|SpliceAI) comes first/);
    expect(statement).not.toContain("MMSplice");
    // The first range a reader meets is explained where it appears, once.
    expect(h.takeaway.secondaryStatement).toBe("A range such as 1 to 3 means the studies support any of those places. A second ranking, below this one, shows the results of one test.");
  });

  it("finds every row that could be first, not only the first rows, and counts the ones it does not name", () => {
    const h = headline(boardOf([["A", [1, 4]], ["B", [2, 8]], ["C", [1, 6]], ["D", [1, 7]], ["E", [1, 9]], ["F", [1, 9]]]));
    expect(h.leaders.map((r) => r.name)).toEqual(["A", "C", "D", "E", "F"]);
    expect(h.takeaway.primaryStatement).toContain("A (positions 1 to 4), C (positions 1 to 6), D (positions 1 to 7) and 2 other models could each be first");
    expect(h.takeaway.primaryStatement).not.toContain("B (");
  });

  it("says when the top rows rest mostly on one study", () => {
    const alone = headline(boardOf([["CADD", [1, 1], "mostly one study"], ["phyloP", [2, 2]]]));
    expect(alone.takeaway.primaryStatement).toContain("CADD comes first in the ranking across 9 studies, and no other model could be first. Most of CADD's comparisons come from one study.");
    const all = headline(boardOf([["AlphaFold 3", [1, 2], "mostly one study"], ["RhoFold+", [1, 2], "mostly one study"]]));
    expect(all.takeaway.primaryStatement).toMatch(/could each be first; the studies do not separate them\. For each of them, most comparisons come from one study\.$/);
    const some = headline(boardOf([["GEARS", [1, 4]], ["scGPT", [1, 4], "mostly one study"], ["CPA", [1, 4], "mostly one study"], ["scFoundation", [1, 4], "mostly one study"]]));
    expect(some.takeaway.primaryStatement).toMatch(/For scGPT, CPA and scFoundation, most comparisons come from one study\.$/);
  });

  it("gives the range when one model alone could be first but its place is not settled", () => {
    const h = headline(boardOf([["Alpha", [1, 2]], ["Beta", [2, 3]]]));
    expect(h.takeaway.primaryStatement).toContain("Alpha is the only model that could come first in the ranking across 9 studies, but the studies place it anywhere from 1 to 2.");
  });

  it("falls back to the single-test ranking when the board ranks one model only, and says why there is no ranking across studies", () => {
    const board = boardOf([["Alone", [1, 1]]]);
    board.counts = { ...board.counts, studies: 1 };
    const h = headline(board);
    expect(h.lead).toBe("single-test");
    expect(h.board).toBeNull();
    expect(h.noOrder).toBe("There is no ranking across studies for this use case: only one study in this release compares models for it.");
    expect(h.takeaway.primaryStatement).toMatch(/^For "Fixture variant effect", on Fixture DMS substitutions.* These are results on one test\.$/);
    expect(h.takeaway.highlights).toBeUndefined();
  });

  it("keeps the single-test summary, with its best value, metric, baseline and counts, for the single-test heading", () => {
    for (const h of [headline(boardOf([["CADD", [1, 1]], ["phyloP", [2, 6]]]), VARIANT_BOARD, 1), headline(null, VARIANT_BOARD, 1)]) {
      const summary = h.singleTest!;
      expect(summary.title).toBe("Best on this test");
      expect(summary.highlights!.map((item) => item.label)).toEqual(["Best reported value", "Spearman", "Baseline on this protocol", "Ranked tools"]);
      expect(summary.highlights![0].value).toBe("Alpha");
      expect(summary.secondaryStatement).toMatch(/^This is one study's result on one test\. 4 tools have a value on this protocol;/);
      expect(summary.secondaryStatement).toContain("Fixture alignment baseline, scored 0.400 on the same protocol");
    }
    expect(headline(null, EMPTY_BOARD).singleTest).toBeNull();
  });

  it("says one study's result only when the results come from one study, and otherwise how many", () => {
    expect(singleTestNote(1)).toBe("This is one study's result on one test.");
    expect(singleTestNote(2)).toBe("These are results on one test, from more than one source.");
    expect(singleTestNote()).toBe("These are results on one test.");
    expect(headline(null, VARIANT_BOARD, 2).takeaway.primaryStatement).toMatch(/These are results on one test, from more than one source\.$/);
    expect(headline(null, VARIANT_BOARD, 2).singleTest!.secondaryStatement).toMatch(/^These are results on one test, from more than one source\. /);
  });

  it("falls back to the single-test ranking with no board, and has no ranking at all without either", () => {
    const h = headline(null);
    expect(h.lead).toBe("single-test");
    expect(h.noOrder).toBeNull();
    const none = headline(undefined, EMPTY_BOARD);
    expect(none.lead).toBe("none");
    expect(none.takeaway.primaryStatement).toContain("No ranking");
  });

  it("adds no second no-ranking sentence when no study compares models at all", () => {
    const board = boardOf([]);
    board.counts = { ...board.counts, studies: 0, ranked: 0 };
    expect(headline(board, EMPTY_BOARD).noOrder).toBeNull();
    expect(headline(board).noOrder).toBeNull();
  });

  it("says in one sentence why a board ranks nobody, from its counts", () => {
    const counts = splicing().counts;
    expect(noOrderText({ counts: { ...counts, studies: 0 } })).toBe("There is no ranking across studies for this use case: no study in this release compares models for it yet.");
    expect(noOrderText({ counts: { ...counts, studies: 1 } })).toBe("There is no ranking across studies for this use case: only one study in this release compares models for it.");
    expect(noOrderText({ counts: { ...counts, studies: 2 } })).toBe("There is no ranking across studies for this use case: its 2 studies have fewer than two models in common.");
  });

  it("prints positions in plain words", () => {
    expect(positionsLabel([1, 3])).toBe("positions 1 to 3");
    expect(positionsLabel([2, 2])).toBe("position 2");
    expect(placeOfText({ positions: [1, 5] }, 10)).toBe("1 to 5 of 10");
  });
});

describe("homepage cards", () => {
  const tied = { ...VARIANT_BOARD, use_case_slug: "tied", use_case_title: "Tied use case" };
  const data = homepageTakeaway([
    headline(boardOf([["Pangolin", [1, 5]], ["AlphaGenome", [1, 8]], ["SpliceAI", [1, 5]], ["MMSplice", [3, 8]]]), tied),
    headline(boardOf([["CADD", [1, 1], "mostly one study"], ["phyloP", [2, 6]]])),
    headline(undefined, EMPTY_BOARD),
  ]);

  it("show the top of each ranking across studies with position ranges, and never one winner in a tie", () => {
    expect(data.highlights).toHaveLength(2);
    const [tie, clear] = data.highlights!;
    expect(tie).toMatchObject({ label: "Tied use case", href: "/use-cases/tied/", value: "3 models could be first", subtext: "4 models ranked across 9 studies" });
    expect(tie.rows).toEqual([{ position: "1 to 5", name: "Pangolin" }, { position: "1 to 8", name: "AlphaGenome" }, { position: "1 to 5", name: "SpliceAI" }]);
    expect(clear.value).toBe("CADD comes first");
    expect(clear.subtext).toBe("2 models ranked across 9 studies; most of CADD's comparisons come from one study");
    expect(clear.rows![0]).toEqual({ position: "1", name: "CADD" });
  });

  it("say which of the models that could be first rest mostly on one study, not every ranked model", () => {
    const card = (shape: Shape[]) => homepageTakeaway([headline(boardOf(shape))]).highlights![0].subtext;
    expect(card([["A", [1, 4], "mostly one study"], ["B", [1, 6], "mostly one study"], ["C", [2, 8]]])).toBe("3 models ranked across 9 studies; the 2 that could be first each rest mostly on one study");
    expect(card([["A", [1, 4], "mostly one study"], ["B", [1, 6]], ["C", [1, 8]]])).toBe("3 models ranked across 9 studies; 1 of the 3 that could be first rests mostly on one study");
  });

  it("list the takeaway one use case per item", () => {
    expect(data.statements).toHaveLength(2);
    const html = renderToStaticMarkup(<GeoTakeaway data={data} testId="home-geo-takeaway" />);
    expect(html.match(/<ul[^>]*>([\s\S]*?)<\/ul>/)![1].split("<li>").length - 1).toBe(2);
  });

  it("render as cards with a linked use case and an ordered list of rows", () => {
    const html = renderToStaticMarkup(<GeoTakeaway data={data} testId="home-geo-takeaway" />);
    const cards = html.split('data-testid="order-card"').slice(1);
    expect(cards).toHaveLength(2);
    expect(cards[0]).toContain('<a href="/use-cases/tied/">Tied use case</a>');
    expect(text(cards[0])).toContain("3 models could be first 1 to 5 Pangolin 1 to 8 AlphaGenome 1 to 5 SpliceAI 4 models ranked across 9 studies");
    expect(text(html)).toContain("A range such as 1 to 3 means the studies support any of those places.");
  });

  it("fall back to the single-test result, labelled by how many studies it comes from, for a use case without a ranking across studies", () => {
    const [card] = homepageTakeaway([headline(null, VARIANT_BOARD, 1)]).highlights!;
    expect(card.rows).toBeUndefined();
    expect(card.value).toBe("Alpha");
    expect(card.subtext).toBe("One study's result on one test: Spearman 0.600");
    expect(homepageTakeaway([headline(null, VARIANT_BOARD, 2)]).highlights![0].subtext).toBe("Results on one test, from more than one source: Spearman 0.600");
  });
});

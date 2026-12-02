import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Board, BoardRow, BoardsFile } from "../lib/boards";
import { GeoTakeaway } from "../components/catalogue/GeoTakeaway";
import {
  SINGLE_TEST_NOTE,
  homepageTakeaway,
  noOrderText,
  placeOfText,
  positionsLabel,
  headlineForUseCase,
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
const headline = (board?: Board | null, leaderboard = VARIANT_BOARD) => headlineForUseCase({ leaderboard, board });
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
    expect(h.takeaway.secondaryStatement).toBe(
      "3 models are ranked. A model is included only when two or more studies compared it with other models. Below it, a second ranking shows one study's result on one test.",
    );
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
    expect(h.takeaway.primaryStatement).toMatch(/^For "Fixture variant effect", on Fixture DMS substitutions/);
    expect(h.takeaway.secondaryStatement).toMatch(new RegExp(`^${SINGLE_TEST_NOTE.replace(".", "\\.")} `));
  });

  it("falls back to the single-test ranking with no board, and has no ranking at all without either", () => {
    const h = headline(null);
    expect(h.lead).toBe("single-test");
    expect(h.noOrder).toBeNull();
    expect(h.takeaway.secondaryStatement).toContain("This is one study's result on one test.");
    const none = headline(undefined, EMPTY_BOARD);
    expect(none.lead).toBe("none");
    expect(none.takeaway.primaryStatement).toContain("No ranking");
  });

  it("says in one sentence why a board ranks nobody, from its counts", () => {
    const counts = splicing().counts;
    expect(noOrderText({ counts: { ...counts, studies: 0 } })).toBe("There is no ranking across studies for this use case: no study in this release compares models for it yet.");
    expect(noOrderText({ counts: { ...counts, studies: 3 } })).toBe("There is no ranking across studies for this use case: fewer than two models were compared in two or more of its 3 studies.");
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
    expect(clear.subtext).toBe("2 models ranked across 9 studies; most of its comparisons come from one study");
    expect(clear.rows![0]).toEqual({ position: "1", name: "CADD" });
  });

  it("render as cards with a linked use case and an ordered list of rows", () => {
    const html = renderToStaticMarkup(<GeoTakeaway data={data} testId="home-geo-takeaway" />);
    const cards = html.split('data-testid="order-card"').slice(1);
    expect(cards).toHaveLength(2);
    expect(cards[0]).toContain('<a href="/use-cases/tied/">Tied use case</a>');
    expect(text(cards[0])).toContain("3 models could be first 1 to 5 Pangolin 1 to 8 AlphaGenome 1 to 5 SpliceAI 4 models ranked across 9 studies");
    expect(text(html)).toContain("A range such as 1 to 3 means the studies support any of those places.");
  });

  it("fall back to the single-test result, labelled as one study's, for a use case without a ranking across studies", () => {
    const [card] = homepageTakeaway([headline(null)]).highlights!;
    expect(card.rows).toBeUndefined();
    expect(card.value).toBe("Alpha");
    expect(card.subtext).toBe("One study's result on one test: Spearman 0.600");
  });
});

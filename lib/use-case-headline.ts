/**
 * Which ranking leads for a use case, and the takeaway built from it. The use-case page, the
 * homepage, the use-case page's ItemList JSON-LD and the LLM text files all call headlineForUseCase,
 * so the rule lives here only.
 *
 * The ranking across studies (the release's use-case board, lib/boards.ts) leads whenever it ranks
 * two or more models. Otherwise the single-test ranking (lib/use-case-leaderboard.ts) leads. Either
 * way the single-test ranking says how many studies its results come from. Pure: no file access.
 */

import type { Board, BoardRow } from "./boards";
import { generateUseCaseTakeaway, leadStatement, type GeoHighlightItem, type GeoTakeawayData } from "./geo-takeaway";
import type { LeaderboardResult } from "./use-case-leaderboard";

/** Heading of the ranking across studies wherever the site shows it. */
export const ORDER_HEADING = "Ranking across studies";
/** Heading of the single-test ranking wherever it follows the ranking across studies, or stands alone. */
export const SINGLE_TEST_HEADING = "Ranking on one test";

/**
 * What a single-test ranking rests on. The count (lib/single-test-studies.ts) is only trusted when
 * it is one: it treats a source with no DOI and no companion link as a study of its own, so a larger
 * number can overstate how many studies there are and disagree with the count the release gives.
 */
export function singleTestNote(studies?: number): string {
  if (studies === 1) return "This is one study's result on one test.";
  if (studies && studies > 1) return "These are results on one test, from more than one source.";
  return "These are results on one test.";
}
/** A tie at the top names at most this many models; the rest are counted. */
export const MAX_NAMED = 3;
/** The homepage cards show this many rows of each ranking across studies. */
export const HOME_TOP_ROWS = 3;

export type UseCaseHeadline = {
  slug: string;
  title: string;
  /** "order": the ranking across studies leads. "single-test": only the one-test ranking exists. "none": neither. */
  lead: "order" | "single-test" | "none";
  /** The ranking across studies, only when it ranks two or more models. */
  board: Board | null;
  /** Rows of the ranking across studies that could be first: every row whose best position is 1. */
  leaders: BoardRow[];
  leaderboard: LeaderboardResult;
  /** How many studies the single-test ranking's results come from, when the caller counted them. */
  singleTestStudies?: number;
  takeaway: GeoTakeawayData;
  /** The single-test ranking's own summary, shown under its heading; null when it ranks nothing. */
  singleTest: GeoTakeawayData | null;
  /** Why there is no ranking across studies, when the release has a board for the use case that ranks fewer than two models. */
  noOrder: string | null;
};

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** "A, B and C" */
export function listText(items: readonly string[]): string {
  return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** "1 to 3", or one number when the position is settled. */
export function placesText([best, worst]: BoardRow["positions"]): string {
  return best === worst ? String(best) : `${best} to ${worst}`;
}

/** "1 to 3 of 10": a row's position range out of the rows in its ranking. */
export function placeOfText(row: Pick<BoardRow, "positions">, size: number): string {
  return `${placesText(row.positions)} of ${size}`;
}

/** "positions 1 to 3", or "position 2" when the position is settled. */
export function positionsLabel(positions: BoardRow["positions"]): string {
  return `${positions[0] === positions[1] ? "position" : "positions"} ${placesText(positions)}`;
}

/** A short label for a single-test value: "One study's result on one test". */
export function singleTestLabel(studies?: number): string {
  if (studies === 1) return "One study's result on one test";
  if (studies && studies > 1) return "Results on one test, from more than one source";
  return "Result on one test";
}

/** Names, capped at MAX_NAMED, with the rest counted: "A, B, C and 2 other models". */
function namesText(rows: readonly BoardRow[], name: (row: BoardRow) => string = (row) => row.name): string {
  const named = rows.slice(0, MAX_NAMED).map(name);
  const rest = rows.length - named.length;
  return listText(rest > 0 ? [...named, plural(rest, "other model")] : named);
}

/** One plain sentence on why a use case has no ranking across studies, from its board's counts. */
export function noOrderText(board: Pick<Board, "counts">): string {
  const studies = board.counts.studies;
  if (studies === 0) return "There is no ranking across studies for this use case: no study in this release compares models for it yet.";
  if (studies === 1) return "There is no ranking across studies for this use case: only one study in this release compares models for it.";
  return `There is no ranking across studies for this use case: its ${studies} studies have fewer than two models in common.`;
}

/** The sentences that say which model or models could be first, and how sure that is. */
function orderStatement(title: string, board: Board, leaders: BoardRow[]): string {
  const studies = plural(board.counts.studies, "study", "studies");
  const oneStudy = leaders.filter((row) => row.basis === "mostly one study");
  if (leaders.length === 1) {
    const [top] = leaders;
    const first = top.positions[1] === 1
      ? `${top.name} comes first in the ranking across ${studies}, and no other model could be first.`
      : `${top.name} is the only model that could come first in the ranking across ${studies}, but the studies place it anywhere from ${placesText(top.positions)}.`;
    const basis = oneStudy.length ? `Most of ${top.name}'s comparisons come from one study.` : "Its place rests on comparisons from several studies.";
    return `For "${title}", ${first} ${basis}`;
  }
  const tied = namesText(leaders, (row) => `${row.name} (${positionsLabel(row.positions)})`);
  const basis = oneStudy.length === leaders.length
    ? "For each of them, most comparisons come from one study."
    : oneStudy.length
      ? `For ${namesText(oneStudy)}, most comparisons come from one study.`
      : "Each rests on comparisons from several studies.";
  return `For "${title}", no single model comes first in the ranking across ${studies}. ${tied} could each be first; the studies do not separate them. ${basis}`;
}

const hasSingleTest = (leaderboard: LeaderboardResult) => !!leaderboard.protocol && leaderboard.rows.length > 0;

function orderTakeaway(title: string, board: Board, leaders: BoardRow[], leaderboard: LeaderboardResult): GeoTakeawayData {
  // The first position range a reader meets is in this takeaway, so it is explained here.
  const ranged = leaders.find((row) => row.positions[0] !== row.positions[1]);
  const range = ranged ? `A range such as ${placesText(ranged.positions)} means the studies support any of those places.` : "";
  const below = hasSingleTest(leaderboard) ? "A second ranking, below this one, shows the results of one test." : "";
  return {
    title: "Executive Takeaway",
    primaryStatement: orderStatement(title, board, leaders),
    ...(range || below ? { secondaryStatement: [range, below].filter(Boolean).join(" ") } : {}),
  };
}

/** The single-test ranking's summary: its best value, metric, baseline and counts, and how many studies it rests on. */
function singleTestSummary(leaderboard: LeaderboardResult, studies?: number): GeoTakeawayData | null {
  if (!hasSingleTest(leaderboard)) return null;
  const single = generateUseCaseTakeaway({ leaderboard });
  return { ...single, title: "Best on this test", secondaryStatement: `${singleTestNote(studies)} ${single.secondaryStatement ?? ""}`.trim() };
}

/**
 * Decides which ranking leads for one use case and builds its takeaway. `board` is the release's raw
 * board, if any; `singleTestStudies` is how many studies the single-test results come from.
 */
export function headlineForUseCase({ leaderboard, board, singleTestStudies }: {
  leaderboard: LeaderboardResult;
  board?: Board | null;
  singleTestStudies?: number;
}): UseCaseHeadline {
  const base = { slug: leaderboard.use_case_slug, title: leaderboard.use_case_title, leaderboard, singleTestStudies, singleTest: singleTestSummary(leaderboard, singleTestStudies) };
  if (board && board.rows.length >= 2) {
    const leaders = board.rows.filter((row) => row.positions[0] === 1);
    return { ...base, lead: "order", board, leaders, takeaway: orderTakeaway(base.title, board, leaders, leaderboard), noOrder: null };
  }
  // With no study at all, the takeaway's own "No ranking" sentence already says so.
  const noOrder = board && board.counts.studies > 0 ? noOrderText(board) : null;
  if (!hasSingleTest(leaderboard)) return { ...base, lead: "none", board: null, leaders: [], takeaway: generateUseCaseTakeaway({ leaderboard }), noOrder };
  return {
    ...base,
    lead: "single-test",
    board: null,
    leaders: [],
    takeaway: { title: "Executive Takeaway", primaryStatement: headlineSentence({ ...base, lead: "single-test" }) },
    noOrder,
  };
}

/** The first sentence of a headline's takeaway, for lists that give one line per use case. */
export function headlineSentence(headline: Pick<UseCaseHeadline, "lead" | "title" | "leaderboard" | "singleTestStudies"> & Partial<Pick<UseCaseHeadline, "board" | "leaders">>): string {
  if (headline.lead === "order") return orderStatement(headline.title, headline.board!, headline.leaders!);
  if (headline.lead === "single-test") return `For "${headline.title}", ${leadStatement(headline.leaderboard)}. ${singleTestNote(headline.singleTestStudies)}`;
  return `No ranking for "${headline.title}" in this release.`;
}

/** Why a use case has no ranking across studies, for the text files: the page's sentence, or that the release has no board. */
export function noOrderReason(board: Board | null | undefined): string {
  return board ? noOrderText(board) : "There is no ranking across studies for this use case in this release.";
}

/** A homepage card: the top of the ranking across studies, or the one-test lead when there is none. */
function homeCard(headline: UseCaseHeadline): GeoHighlightItem {
  const href = `/use-cases/${headline.slug}/`;
  if (headline.lead === "order") {
    const board = headline.board!;
    const settled = headline.leaders.length === 1 && headline.leaders[0].positions[1] === 1;
    // About the models that could be first, not every ranked model.
    const leaders = headline.leaders.length;
    const oneStudy = headline.leaders.filter((row) => row.basis === "mostly one study").length;
    const basis = !oneStudy
      ? ""
      : leaders === 1
        ? `; most of ${headline.leaders[0].name}'s comparisons come from one study`
        : oneStudy === leaders
          ? `; the ${leaders} that could be first each rest mostly on one study`
          : `; ${oneStudy} of the ${leaders} that could be first ${oneStudy === 1 ? "rests" : "rest"} mostly on one study`;
    return {
      label: headline.title,
      href,
      value: settled ? `${headline.leaders[0].name} comes first` : headline.leaders.length > 1 ? `${headline.leaders.length} models could be first` : `${headline.leaders[0].name} could be first`,
      rows: board.rows.slice(0, HOME_TOP_ROWS).map((row) => ({ position: placesText(row.positions), name: row.name })),
      subtext: `${plural(board.rows.length, "model")} ranked across ${plural(board.counts.studies, "study", "studies")}${basis}`,
    };
  }
  const board = headline.leaderboard;
  const top = board.rows[0];
  return {
    label: headline.title,
    href,
    value: top.model_name,
    subtext: `${singleTestLabel(headline.singleTestStudies)}: ${board.protocol!.metric_label} ${top.display_value}`,
  };
}

/** The homepage takeaway: one card per use case, led by its ranking across studies. */
export function homepageTakeaway(headlines: readonly UseCaseHeadline[]): GeoTakeawayData {
  const shown = headlines.filter((h) => h.lead !== "none");
  if (!shown.length) return { title: "Benchmark Takeaway", primaryStatement: "No use case has a ranking in this release yet." };
  return {
    title: "Benchmark Takeaway",
    primaryStatement: shown.map(headlineSentence).join(" "),
    statements: shown.map(headlineSentence),
    secondaryStatement:
      "Each card ranks models across every published study that compared them. A range such as 1 to 3 means the studies support any of those places. Open a use case for the studies behind each place.",
    highlights: shown.map(homeCard),
  };
}

/**
 * Which ranking leads for a use case, and the takeaway built from it. The use-case page, the
 * homepage, the use-case page's ItemList JSON-LD and the LLM text files all call headlineForUseCase,
 * so the rule lives here only.
 *
 * The ranking across studies (the release's use-case board, lib/boards.ts) leads whenever it ranks
 * two or more models. Otherwise the single-test ranking (lib/use-case-leaderboard.ts) leads, and is
 * described as one study's result on one test. Pure: no file access.
 */

import type { Board, BoardRow } from "./boards";
import { generateUseCaseTakeaway, leadStatement, type GeoHighlightItem, type GeoTakeawayData } from "./geo-takeaway";
import type { LeaderboardResult } from "./use-case-leaderboard";

/** Heading of the ranking across studies wherever the site shows it. */
export const ORDER_HEADING = "Ranking across studies";
/** Heading of the single-test ranking wherever it follows the ranking across studies, or stands alone. */
export const SINGLE_TEST_HEADING = "Ranking on one test, from one study";
/** How a single-test result is described when it is all a use case has. */
export const SINGLE_TEST_NOTE = "This is one study's result on one test.";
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
  takeaway: GeoTakeawayData;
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
  return `There is no ranking across studies for this use case: fewer than two models were compared in two or more of its ${studies} studies.`;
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

function orderTakeaway(title: string, board: Board, leaders: BoardRow[], leaderboard: LeaderboardResult): GeoTakeawayData {
  const below = leaderboard.protocol && leaderboard.rows.length ? " Below it, a second ranking shows one study's result on one test." : "";
  return {
    title: "Executive Takeaway",
    primaryStatement: orderStatement(title, board, leaders),
    secondaryStatement: `${plural(board.rows.length, "model is", "models are")} ranked. A model is included only when two or more studies compared it with other models.${below}`,
  };
}

/** Decides which ranking leads for one use case and builds its takeaway. `board` is the release's raw board, if any. */
export function headlineForUseCase({ leaderboard, board }: { leaderboard: LeaderboardResult; board?: Board | null }): UseCaseHeadline {
  const base = { slug: leaderboard.use_case_slug, title: leaderboard.use_case_title, leaderboard };
  if (board && board.rows.length >= 2) {
    const leaders = board.rows.filter((row) => row.positions[0] === 1);
    return { ...base, lead: "order", board, leaders, takeaway: orderTakeaway(base.title, board, leaders, leaderboard), noOrder: null };
  }
  const noOrder = board ? noOrderText(board) : null;
  const single = generateUseCaseTakeaway({ leaderboard });
  if (!leaderboard.protocol || !leaderboard.rows.length) return { ...base, lead: "none", board: null, leaders: [], takeaway: single, noOrder };
  return {
    ...base,
    lead: "single-test",
    board: null,
    leaders: [],
    takeaway: {
      ...single,
      secondaryStatement: `${SINGLE_TEST_NOTE} ${single.secondaryStatement ?? ""}`.trim(),
    },
    noOrder,
  };
}

/** The first sentence of a headline's takeaway, for lists that give one line per use case. */
export function headlineSentence(headline: UseCaseHeadline): string {
  if (headline.lead === "order") return orderStatement(headline.title, headline.board!, headline.leaders);
  if (headline.lead === "single-test") return `For "${headline.title}", ${leadStatement(headline.leaderboard)}. ${SINGLE_TEST_NOTE}`;
  return `No ranking for "${headline.title}" in this release.`;
}

/** A homepage card: the top of the ranking across studies, or the one-test lead when there is none. */
function homeCard(headline: UseCaseHeadline): GeoHighlightItem {
  const href = `/use-cases/${headline.slug}/`;
  if (headline.lead === "order") {
    const board = headline.board!;
    const settled = headline.leaders.length === 1 && headline.leaders[0].positions[1] === 1;
    const oneStudy = headline.leaders.filter((row) => row.basis === "mostly one study").length;
    const basis = !oneStudy
      ? ""
      : oneStudy === headline.leaders.length
        ? headline.leaders.length === 1 ? "; most of its comparisons come from one study" : "; each of them rests mostly on one study"
        : "; some of them rest mostly on one study";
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
    subtext: `One study's result on one test: ${board.protocol!.metric_label} ${top.display_value}`,
  };
}

/** The homepage takeaway: one card per use case, led by its ranking across studies. */
export function homepageTakeaway(headlines: readonly UseCaseHeadline[]): GeoTakeawayData {
  const shown = headlines.filter((h) => h.lead !== "none");
  if (!shown.length) return { title: "Benchmark Takeaway", primaryStatement: "No use case has a ranking in this release yet." };
  return {
    title: "Benchmark Takeaway",
    primaryStatement: shown.map(headlineSentence).join(" "),
    secondaryStatement:
      "Each card ranks models across every published study that compared them. A range such as 1 to 3 means the studies support any of those places. Open a use case for the studies behind each place.",
    highlights: shown.map(homeCard),
  };
}

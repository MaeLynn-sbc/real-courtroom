import type {
  TournamentDisplayBoardMatch,
  TournamentDisplayCategoryBoard,
  TournamentDisplayPlayoff,
  TournamentDisplayPodium,
  TournamentDisplayResult,
  TournamentDisplayStandingRow,
  TournamentDisplayWildcards,
} from "@/services/display/tournament-display.service";

// Owner request (2026-12-02): "we only have 1 tv and small 1 … i want
// that it be alternate with the brackets and the points system." What
// the one screen takes turns showing. Pure — no React — so the paging
// rules can be tested.

export const TV_COURTS_SLIDE_MS = 15_000;
export const TV_BOARD_SLIDE_MS = 10_000;

// Sized for the venue's small TV: more than this on one screen and the
// names have to shrink past what can be read from the courts.
const POOLS_PER_SLIDE = 2;
const MATCHES_PER_SLIDE = 8;
const COLUMNS_PER_SLIDE = 3;
const MATCHES_PER_COLUMN = 4;
// The courts come back after this many boards, so nobody waits through
// the whole tournament to see who is on court.
const BOARDS_BETWEEN_COURTS = 2;

export interface TvMatchColumn {
  label: string;
  matches: TournamentDisplayBoardMatch[];
}

// A match of a schedule listed by time carries its bracket's name, since
// the list is no longer split by bracket.
export type TvScheduleMatch = TournamentDisplayBoardMatch & { groupLabel?: string };

export type TvSlide =
  | { kind: "courts" }
  // Owner request (2026-12-02): "a screen for the latest games and the
  // scores. maybe 4-5 games history."
  | { kind: "results"; results: TournamentDisplayResult[] }
  | {
      kind: "standings";
      title: string;
      pools: { label: string | null; rows: TournamentDisplayStandingRow[] }[];
    }
  // Owner request (2026-12-04): the third-placed teams ranked for the
  // wildcard places, straight after the standings they come from.
  | { kind: "wildcards"; title: string; wildcards: TournamentDisplayWildcards }
  // Owner request (2026-12-05): the winners of a finished category.
  | { kind: "podium"; title: string; podium: TournamentDisplayPodium }
  // Owner request (2026-12-04): the quarterfinals (or semifinals) as the
  // standings stand, and the road from there to the final.
  | { kind: "playoff"; title: string; playoff: TournamentDisplayPlayoff }
  // One long list (a pool's matches), laid out in two columns.
  | { kind: "matches"; title: string; subtitle: string; matches: TvScheduleMatch[] }
  // Short lists side by side — the knockout rounds, left to right.
  | { kind: "bracket"; title: string; columns: TvMatchColumn[] };

export function isStillToPlay(match: TournamentDisplayBoardMatch): boolean {
  return match.status !== "COMPLETED" && match.status !== "WALKOVER";
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

function pageLabel(label: string, page: number, pages: number): string {
  return pages > 1 ? `${label} (${page + 1}/${pages})` : label;
}

function boardSlides(board: TournamentDisplayCategoryBoard, scheduleByTime: boolean): TvSlide[] {
  const slides: TvSlide[] = [];

  // Owner request (2026-12-05): "once all matches are done can we stop
  // the scroll and only show the podium winners. no need to show the
  // latest results and all." A category's podium only exists once every
  // one of its matches is finished, and from then on the winners are ALL
  // the TV shows for it — no standings, schedule, wildcard race or
  // playoff chart of a category that is over.
  if (board.podium) {
    return board.podium.showOnTv !== false
      ? [{ kind: "podium", title: board.name, podium: board.podium }]
      : [];
  }

  chunk(
    board.standings.filter((pool) => pool.rows.length > 0),
    POOLS_PER_SLIDE,
  ).forEach((pools) => slides.push({ kind: "standings", title: board.name, pools }));
  // `?.`: a screen still running the previous version of the feed has
  // no such field.
  if (board.wildcards?.rows.length) {
    slides.push({ kind: "wildcards", title: board.name, wildcards: board.wildcards });
  }

  let columns: TvMatchColumn[] = [];
  const flushColumns = () => {
    if (columns.length > 0) {
      slides.push({ kind: "bracket", title: board.name, columns });
      columns = [];
    }
  };

  // Owner request (2026-12-05): "in the scroll and the sched lists,
  // remove the matches that are already done." A finished match has its
  // moment in Latest results and in the standings; the schedule shows
  // only what is still to be played, and a bracket with nothing left
  // drops off the screen.
  const upcomingGroups = board.groups
    .map((group) => ({ ...group, matches: group.matches.filter(isStillToPlay) }))
    .filter((group) => group.matches.length > 0);

  // Owner request (2026-12-11): "in the game schedule can it be by time
  // not by brackets" — on the scrolling screen every bracket's games
  // still to play go in ONE list, earliest first (games without a time
  // last), each line naming its bracket. The playoff rounds follow as
  // before.
  const timed = scheduleByTime ? upcomingGroups.filter((group) => !group.playoff) : [];
  if (timed.length > 0) {
    const startsAt = (match: TournamentDisplayBoardMatch) =>
      match.scheduledAt ? new Date(match.scheduledAt).getTime() : Number.POSITIVE_INFINITY;
    slides.push({
      kind: "matches",
      title: board.name,
      subtitle: "By time",
      matches: timed
        .flatMap((group) =>
          group.matches.map((match) => ({
            ...match,
            groupLabel: timed.length > 1 ? group.label : undefined,
          })),
        )
        // Array.sort is stable: games at the same time keep bracket order.
        .sort((a, b) => startsAt(a) - startsAt(b)),
    });
  }

  for (const group of upcomingGroups) {
    if (timed.includes(group)) {
      continue;
    }
    if (group.matches.length > MATCHES_PER_COLUMN) {
      // Too long for a column (a pool's round robin, a big first round):
      // gets screens of its own.
      flushColumns();
      const pages = chunk(group.matches, MATCHES_PER_SLIDE);
      pages.forEach((matches, page) =>
        slides.push({
          kind: "matches",
          title: board.name,
          subtitle: pageLabel(group.label, page, pages.length),
          matches,
        }),
      );
      continue;
    }
    if (columns.length === COLUMNS_PER_SLIDE) {
      flushColumns();
    }
    columns.push({ label: group.label, matches: group.matches });
  }
  flushColumns();

  // Owner request (2026-12-11): "the quarters and semis and finals will
  // be at the end of the sched. as of now its before the whole sched" —
  // the playoff chart closes the category, after every game still to
  // play.
  if (board.playoff) {
    slides.push({ kind: "playoff", title: board.name, playoff: board.playoff });
  }

  return slides;
}

// Always starts with the courts (index 0 is where an announcement jumps
// back to). With no boards the courts are the only slide and nothing
// rotates — the screen behaves exactly as it did before.
//
// The latest results, when there are any, are the first board shown
// after the courts — the freshest news on the screen.
export function buildTvSlides(
  boards: TournamentDisplayCategoryBoard[],
  recentResults: TournamentDisplayResult[] = [],
  { scheduleByTime = false }: { scheduleByTime?: boolean } = {},
): TvSlide[] {
  // Categories switched off for the TV on the tournament page are left
  // out here — and only here: the phone page builds from the same
  // boards and shows them all.
  const shown = boards.filter((board) => !board.hiddenOnTv);
  const all: TvSlide[] = shown.flatMap((board) => boardSlides(board, scheduleByTime));
  // When every category on the TV is finished, the winners stand alone:
  // no Latest results either.
  const everythingFinished = shown.length > 0 && shown.every((board) => !!board.podium);
  const shownResults = recentResults.filter((result) => !result.hiddenOnTv);
  if (shownResults.length > 0 && !everythingFinished) {
    all.unshift({ kind: "results", results: shownResults });
  }
  const slides: TvSlide[] = [{ kind: "courts" }];
  all.forEach((slide, index) => {
    if (index > 0 && index % BOARDS_BETWEEN_COURTS === 0) {
      slides.push({ kind: "courts" });
    }
    slides.push(slide);
  });
  return slides;
}

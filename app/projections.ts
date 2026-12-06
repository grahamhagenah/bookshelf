// Where the numbers are heading if they keep on as lately: the maths
// behind the dashboard's Trends, apart from the database so it can be
// tested. Weekly points, counted back from now so every step is a week.

export const WEEK = 7 * 24 * 60 * 60 * 1000;

// What the page lets you pick: how far ahead, in months, and how many
// recent weeks set the pace
export const HORIZONS = [3, 6, 12, 24] as const;
export const WINDOWS = [4, 8, 12] as const;
export type Horizon = (typeof HORIZONS)[number];
export type Window = (typeof WINDOWS)[number];

export const horizonWeeks = (months: number) => Math.round((months * 52) / 12);

// A count that grows by one at each start and, where there's an end,
// falls by one there: how many at each of `times`
export function totalsAt(times: number[], starts: number[], ends: (number | null)[] = []) {
  const sortedStarts = [...starts].sort((a, b) => a - b);
  const sortedEnds = ends.filter((end): end is number => end !== null).sort((a, b) => a - b);
  const upTo = (sorted: number[], time: number) => {
    // How many are at or before `time`
    let low = 0;
    let high = sorted.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (sorted[mid] <= time) low = mid + 1;
      else high = mid;
    }
    return low;
  };
  return times.map((time) => upTo(sortedStarts, time) - upTo(sortedEnds, time));
}

// Weekly points from the first week anything happened (at most `maxWeeks`
// back) to now, the last one being now
export function weeklyTimes(now: number, earliest: number | null, maxWeeks = 104) {
  const weeks = earliest === null ? 0 : Math.min(maxWeeks, Math.max(1, Math.ceil((now - earliest) / WEEK)));
  return Array.from({ length: weeks + 1 }, (_, index) => now - (weeks - index) * WEEK);
}

// The most a week's compound growth is allowed: past this, a lucky week or
// two early on would have the projection run off to the millions
export const MAX_WEEKLY_GROWTH = 0.1;

export interface Projection {
  // Added a week lately, on average (can be negative)
  perWeek: number;
  // The weekly growth rate lately, as a share
  growth: number;
  // Week by week from now: at the recent weekly pace, and if growth keeps
  // compounding at the recent rate. Each starts one week ahead.
  steady: number[];
  compounding: number[];
}

// Carries the last `window` weeks on for `ahead` weeks, two ways
export function project(values: number[], ahead: number, window: number): Projection {
  const last = values.at(-1) ?? 0;
  const span = Math.min(window, values.length - 1);
  const first = span > 0 ? values[values.length - 1 - span] : last;
  const perWeek = span > 0 ? (last - first) / span : 0;
  const growth =
    span > 0 && first > 0 && last > 0
      ? Math.min(MAX_WEEKLY_GROWTH, Math.max(-MAX_WEEKLY_GROWTH, (last / first) ** (1 / span) - 1))
      : 0;
  const steady = Array.from({ length: ahead }, (_, index) => Math.max(0, last + perWeek * (index + 1)));
  // From nothing there's no rate to compound: the steady pace stands in
  const compounding = Array.from({ length: ahead }, (_, index) =>
    first > 0 ? Math.max(0, last * (1 + growth) ** (index + 1)) : steady[index],
  );
  return { perWeek, growth, steady, compounding };
}

// The round numbers worth watching for
const STEPS = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000];

export interface Milestone {
  value: number;
  // Weeks from now each way gets there; null if not within the time asked
  steady: number | null;
  compounding: number | null;
}

// The next `count` round numbers above where it is, and when each way of
// projecting reaches them
export function milestones(current: number, projection: Projection, count = 2): Milestone[] {
  const reaches = (series: number[], value: number) => {
    const index = series.findIndex((point) => point >= value);
    return index === -1 ? null : index + 1;
  };
  return STEPS.filter((step) => step > current)
    .slice(0, count)
    .map((value) => ({
      value,
      steady: reaches(projection.steady, value),
      compounding: reaches(projection.compounding, value),
    }));
}

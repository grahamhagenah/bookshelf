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

// Growth is projected from how many are added each week, never as a
// percentage of the total compounding: a young app's weekly percentage is
// big only because its total is small, and carried on for two years it
// multiplies the total hundreds of times over.

// Slowing down: the weekly additions halve every this many weeks
export const FADE_WEEKS = 26;
// Picking up: the weekly additions grow by at most this share each week
// (about eight times over in two years)
export const MAX_PICKUP = 0.02;

export interface Projection {
  // Added a week lately, on average (can be negative)
  perWeek: number;
  // How fast the weekly additions themselves have been changing, each week:
  // above zero picking up, below slowing down. Not capped.
  trend: number;
  // Week by week from now, each starting one week ahead: the same number
  // added every week as lately; the weekly additions fading; and the
  // weekly additions growing as they have lately (capped)
  steady: number[];
  slowing: number[];
  rising: number[];
}

// How the weekly additions changed across the window: the later half's
// weekly average against the earlier half's, as a weekly rate
function additionsTrend(values: number[], span: number) {
  const half = Math.floor(span / 2);
  if (half < 1) return 0;
  const end = values.length - 1;
  const late = (values[end] - values[end - half]) / half;
  const early = (values[end - half] - values[end - 2 * half]) / half;
  if (early <= 0 || late <= 0) return 0;
  return (late / early) ** (1 / half) - 1;
}

// Carries the last `window` weeks on for `ahead` weeks, three ways
export function project(values: number[], ahead: number, window: number): Projection {
  const last = values.at(-1) ?? 0;
  const span = Math.min(window, values.length - 1);
  const first = span > 0 ? values[values.length - 1 - span] : last;
  const perWeek = span > 0 ? (last - first) / span : 0;
  const trend = additionsTrend(values, span);
  const weeks = Array.from({ length: ahead }, (_, index) => index + 1);
  const steady = weeks.map((week) => Math.max(0, last + perWeek * week));
  // Falling already: no slowdown or pickup to add to that
  if (perWeek <= 0) return { perWeek, trend, steady, slowing: steady, rising: steady };
  const pickup = Math.min(MAX_PICKUP, Math.max(0, trend));
  const fade = 0.5 ** (1 / FADE_WEEKS);
  // Running totals of each week's additions
  const run = (rate: number) => {
    let total = last;
    let added = perWeek;
    return weeks.map(() => {
      added *= rate;
      total += added;
      return total;
    });
  };
  return { perWeek, trend, steady, slowing: run(fade), rising: pickup ? run(1 + pickup) : steady };
}

// The round numbers worth watching for
const STEPS = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000];

export interface Milestone {
  value: number;
  // Weeks from now each way gets there; null if not within the time asked
  steady: number | null;
  slowing: number | null;
  rising: number | null;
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
      slowing: reaches(projection.slowing, value),
      rising: reaches(projection.rising, value),
    }));
}

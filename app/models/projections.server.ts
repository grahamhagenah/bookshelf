import { prisma } from "~/db.server";
import { PLUS_PRICES } from "~/plan";
import type { Horizon, Window } from "~/projections";
import { horizonWeeks, milestones, project, totalsAt, WEEK, weeklyTimes } from "~/projections";

// The dashboard's Trends: how many people, paying subscribers, books and
// loans there have been week by week, and where each is heading if the
// last few weeks' pace keeps up. Demo sandboxes, invited people who never
// joined and name-only household members don't count. People and books
// since deleted aren't in the past either, so growth reads a little low.

const real = { demoGroup: null, invitedAt: null, nameOnly: false } as const;

// Milestones look further ahead than the chart, so "when do we reach
// 1,000" has an answer beyond the months shown
const MILESTONE_WEEKS = horizonWeeks(36);

// A year's revenue worth aiming for, in cents, before costs and fees
export const REVENUE_GOAL = 10000 * 100;

export async function getProjections({ horizon, window }: { horizon: Horizon; window: Window }) {
  const now = Date.now();
  const [people, books, loans, subscribers, revenue] = await Promise.all([
    prisma.user.findMany({ where: real, select: { createdAt: true } }),
    prisma.book.findMany({ where: { user: real }, select: { createdAt: true } }),
    prisma.lendingHistory.findMany({ where: { book: { user: real } }, select: { borrowedAt: true } }),
    // Paid at some point: from when it began to when it ended, if it has
    prisma.user.findMany({
      where: { ...real, stripeSubscriptionId: { not: null }, planStartedAt: { not: null } },
      select: { plan: true, planStartedAt: true, planEndsAt: true },
    }),
    // What paying subscribers bring in a month, on average, in cents
    prisma.user.findMany({
      where: { ...real, plan: "plus", stripeSubscriptionId: { not: null } },
      select: { planAmount: true, planInterval: true },
    }),
  ]);

  const peopleTimes = people.map((user) => user.createdAt.getTime());
  const earliest = peopleTimes.length ? Math.min(...peopleTimes) : null;
  const times = weeklyTimes(now, earliest);
  const ahead = horizonWeeks(horizon);
  const future = Array.from({ length: ahead }, (_, index) => now + (index + 1) * WEEK);

  // A subscription that lapsed without a known end can't be placed: left out
  const paid = subscribers.filter((user) => user.plan === "plus" || user.planEndsAt);
  const series = {
    people: totalsAt(times, peopleTimes),
    paying: totalsAt(
      times,
      paid.map((user) => (user.planStartedAt as Date).getTime()),
      paid.map((user) => (user.plan === "plus" ? null : (user.planEndsAt as Date).getTime())),
    ),
    books: totalsAt(times, books.map((book) => book.createdAt.getTime())),
    loans: totalsAt(times, loans.map((loan) => loan.borrowedAt.getTime())),
  };

  const metrics = (Object.keys(series) as (keyof typeof series)[]).map((key) => {
    const values = series[key];
    const shown = project(values, ahead, window);
    const longer = project(values, MILESTONE_WEEKS, window);
    return {
      key,
      current: values.at(-1) ?? 0,
      history: values,
      perWeek: shown.perWeek,
      growth: shown.growth,
      steady: shown.steady,
      compounding: shown.compounding,
      milestones: milestones(values.at(-1) ?? 0, longer),
    };
  });

  const perMonth = (user: (typeof revenue)[number]) =>
    (user.planAmount ?? 0) / (user.planInterval === "year" ? 12 : 1);
  const mrr = revenue.reduce((sum, user) => sum + perMonth(user), 0);
  const revenuePerPaying = revenue.length ? mrr / revenue.length : PLUS_PRICES.monthly * 100;
  // How many paying subscribers the goal takes, and when each way gets there
  const payingNeeded = Math.ceil(REVENUE_GOAL / 12 / revenuePerPaying);
  const payingLonger = project(series.paying, MILESTONE_WEEKS, window);
  const reaches = (points: number[]) => {
    const index = points.findIndex((point) => point >= payingNeeded);
    return index === -1 ? null : index + 1;
  };
  return {
    now,
    times,
    future,
    horizon,
    window,
    metrics,
    // Per paying subscriber a month, in cents: what they pay now, or the
    // monthly price before anyone does
    revenuePerPaying,
    revenueAssumed: revenue.length === 0,
    goal: {
      yearly: REVENUE_GOAL,
      payingNeeded,
      // Weeks from now; null if not within three years, 0 if already there
      steady: (series.paying.at(-1) ?? 0) >= payingNeeded ? 0 : reaches(payingLonger.steady),
      compounding: (series.paying.at(-1) ?? 0) >= payingNeeded ? 0 : reaches(payingLonger.compounding),
    },
  };
}

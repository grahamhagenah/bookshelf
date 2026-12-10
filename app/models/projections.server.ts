import { prisma } from "~/db.server";
import { PLUS_PRICES } from "~/plan";
import type { Horizon, Window } from "~/projections";
import { horizonWeeks, milestones, project, totalsAt, WEEK, weeklyTimes } from "~/projections";

// The dashboard's Trends: how many people, paying subscribers, books and
// loans there have been week by week, and where each is heading if the
// last few weeks' pace keeps up. Demo sandboxes, invited people who never
// joined and name-only household members don't count, and neither do the
// admins' own accounts or ones marked as test accounts, nor their books
// and loans. People and books
// since deleted aren't in the past either, so growth reads a little low.

const real = { demoGroup: null, invitedAt: null, nameOnly: false } as const;
// Admins run Stacks and don't pay, even on a subscription, and their
// lending (and test accounts') is trying things out, not growth
const customer = { ...real, isAdmin: false, testAccount: false } as const;
// Whoever's on the other end of a loan: anyone but an admin or a test
// account (a name lent to counts, as its lender's loan)
const notOurs = { isAdmin: false, testAccount: false } as const;

// Milestones look further ahead than the chart, so "when do we reach
// 1,000" has an answer beyond the months shown
const MILESTONE_WEEKS = horizonWeeks(36);

export async function getProjections({ horizon, window }: { horizon: Horizon; window: Window }) {
  const now = Date.now();
  const [people, books, loans, subscribers, revenue] = await Promise.all([
    prisma.user.findMany({ where: customer, select: { createdAt: true } }),
    prisma.book.findMany({ where: { user: customer }, select: { createdAt: true } }),
    prisma.lendingHistory.findMany({
      where: { book: { user: customer }, borrower: notOurs },
      select: { borrowedAt: true },
    }),
    // Paid at some point: from when it began to when it ended, if it has
    prisma.user.findMany({
      where: { ...customer, stripeSubscriptionId: { not: null }, planStartedAt: { not: null } },
      select: { plan: true, planStartedAt: true, planEndsAt: true },
    }),
    // What paying subscribers bring in a month, in cents: the same people
    // the paying line counts now, where Stripe has told us what they pay
    prisma.user.findMany({
      where: {
        ...customer,
        plan: "plus",
        stripeSubscriptionId: { not: null },
        planStartedAt: { not: null },
        planAmount: { not: null },
      },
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
      trend: shown.trend,
      steady: shown.steady,
      slowing: shown.slowing,
      rising: shown.rising,
      milestones: milestones(values.at(-1) ?? 0, longer),
    };
  });

  const perMonth = (user: (typeof revenue)[number]) =>
    (user.planAmount ?? 0) / (user.planInterval === "year" ? 12 : 1);
  const mrr = revenue.reduce((sum, user) => sum + perMonth(user), 0);
  // An unknown amount isn't counted as nothing: it would drag the average down
  const revenuePerPaying = revenue.length ? mrr / revenue.length : PLUS_PRICES.monthly * 100;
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
    // What subscribers pay now, a month, in cents
    mrr,
    revenueAssumed: revenue.length === 0,
  };
}

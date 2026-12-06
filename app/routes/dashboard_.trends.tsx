import { Link, useLoaderData, useNavigation } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";

import { DashboardTabs } from "~/components/dashboard-tabs";
import Layout from "~/components/layout";
import ProjectionChart, { formatCount, monthYear } from "~/components/projection-chart";
import { getProjections } from "~/models/projections.server";
import { isUserAdmin } from "~/models/user.server";
import { pageUrl } from "~/page-url";
import { HORIZONS, WEEK, WINDOWS } from "~/projections";
import type { Horizon, Window } from "~/projections";
import { seo } from "~/seo";
import { requireUserId } from "~/session.server";

// Where Stacks is heading if the last few weeks' pace keeps up: people,
// paying subscribers, books and loans, each carried on two ways

export const meta: MetaFunction = () => seo({ title: "Trends · Admin", noindex: true });

export const handle = {
  breadcrumb: () => <span>Admin Dashboard</span>,
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const userId = await requireUserId(request);
  if (!(await isUserAdmin(userId))) throw new Response("Forbidden", { status: 403 });
  const params = pageUrl(request).searchParams;
  const horizon = HORIZONS.find((value) => String(value) === params.get("months")) ?? 12;
  const window = WINDOWS.find((value) => String(value) === params.get("pace")) ?? 8;
  return getProjections({ horizon, window });
};

const muted = "text-stone-500 dark:text-stone-400";
const chip = (on: boolean) =>
  `whitespace-nowrap rounded-full px-3 py-1 text-sm transition-colors ${
    on
      ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900"
      : "text-stone-600 ring-1 ring-inset ring-stone-200 hover:bg-stone-50 dark:text-stone-300 dark:ring-stone-700 dark:hover:bg-stone-900"
  }`;

const METRICS = {
  people: { title: "People", noun: ["person", "people"] },
  paying: { title: "Paying subscribers", noun: ["subscriber", "subscribers"] },
  books: { title: "Books on shelves", noun: ["book", "books"] },
  loans: { title: "Loans", noun: ["loan", "loans"] },
} as const satisfies Record<string, { title: string; noun: [string, string] }>;

const horizonLabel = (months: number) => (months < 12 ? `${months} months` : months === 12 ? "1 year" : `${months / 12} years`);
const money = (cents: number) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

// "Mar 2027", from weeks ahead of now; "not within 3 years" without one
function when(now: number, weeks: number | null) {
  if (weeks === null) return "not within 3 years";
  if (weeks === 0) return "already there";
  return monthYear(now + weeks * WEEK);
}

function pace(perWeek: number, trend: number, noun: readonly [string, string]) {
  // A tenth only matters for small numbers
  const rounded = Math.abs(perWeek) >= 10 ? Math.round(perWeek) : Math.round(perWeek * 10) / 10;
  if (rounded === 0) return "no change lately";
  const count = Math.abs(rounded);
  const sign = rounded > 0 ? "+" : "−";
  // Whether the weekly number has been going up or down across the weeks
  const direction = rounded > 0 && trend > 0.01 ? ", picking up" : rounded > 0 && trend < -0.01 ? ", slowing" : "";
  return `${sign}${count.toLocaleString("en-US")} ${count === 1 ? noun[0] : noun[1]} a week lately${direction}`;
}

// " ($3,500 if it slows, $9,000 if it keeps picking up)", leaving out
// an outlook that comes to the same as the steady pace
function revenueRange(slowing: number, steady: number, rising: number) {
  const parts = [
    Math.round(slowing) !== Math.round(steady) ? `${money(slowing)} if it slows` : null,
    Math.round(rising) !== Math.round(steady) ? `${money(rising)} if it keeps picking up` : null,
  ].filter(Boolean);
  return parts.length ? ` (${parts.join(", ")})` : "";
}

// When a milestone comes, each way, said once where they agree
function milestoneWhen(now: number, milestone: { steady: number | null; slowing: number | null; rising: number | null }) {
  const steady = when(now, milestone.steady);
  const rising = when(now, milestone.rising);
  const slowing = when(now, milestone.slowing);
  if (steady === rising && steady === slowing) return `${steady} either way`;
  const parts = [`${steady} at the steady pace`];
  if (rising !== steady) parts.push(`${rising} if it keeps picking up`);
  if (slowing !== steady) parts.push(`${slowing} if it slows`);
  return parts.join("; ");
}

export default function Trends() {
  const data = useLoaderData<typeof loader>();
  const { now, times, future, horizon, window, metrics } = data;
  const navigation = useNavigation();
  const href = (months: Horizon, weeks: Window) => `?months=${months}&pace=${weeks}`;
  const paying = metrics.find((metric) => metric.key === "paying");
  const people = metrics.find((metric) => metric.key === "people");
  const monthly = (count: number) => count * data.revenuePerPaying;

  return (
    <Layout title="Trends" header={<DashboardTabs current="trends" />}>
      <section aria-labelledby="trends-heading">
        <h2 id="trends-heading" className="text-lg font-semibold text-stone-900 dark:text-stone-100">
          Trends
        </h2>
        <p className={`mt-1 text-sm ${muted}`}>
          Where Stacks is heading if the last {window} weeks&rsquo; pace keeps up. A guide, not a forecast: one good
          week or a quiet month moves it a lot.
        </p>

        {/* The choices, in one row above the charts */}
        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
          <nav aria-label="Look ahead" className="flex items-center gap-2">
            <span className={`text-sm ${muted}`}>Ahead</span>
            {HORIZONS.map((months) => (
              <Link
                key={months}
                to={href(months, window)}
                preventScrollReset
                aria-current={months === horizon ? "page" : undefined}
                className={chip(months === horizon)}
              >
                {horizonLabel(months)}
              </Link>
            ))}
          </nav>
          <nav aria-label="Pace from" className="flex items-center gap-2">
            <span className={`text-sm ${muted}`}>Pace from the last</span>
            {WINDOWS.map((weeks) => (
              <Link
                key={weeks}
                to={href(horizon, weeks)}
                preventScrollReset
                aria-current={weeks === window ? "page" : undefined}
                className={chip(weeks === window)}
              >
                {weeks} weeks
              </Link>
            ))}
          </nav>
        </div>

        {/* What the marks mean, once for every chart */}
        <ul className={`mt-4 flex flex-wrap gap-x-5 gap-y-1 text-xs ${muted}`} aria-label="Key">
          <li className="flex items-center gap-1.5">
            <svg width="20" height="6" aria-hidden="true" className="text-forest-600 dark:text-forest-400">
              <line x1="1" x2="19" y1="3" y2="3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            So far
          </li>
          <li className="flex items-center gap-1.5">
            <svg width="20" height="6" aria-hidden="true" className="text-forest-600 dark:text-forest-400">
              <line x1="1" x2="19" y1="3" y2="3" stroke="currentColor" strokeWidth="2" strokeDasharray="5 4" strokeLinecap="round" />
            </svg>
            Steady pace: the same number added each week
          </li>
          <li className="flex items-center gap-1.5">
            <svg width="20" height="10" aria-hidden="true" className="text-forest-600 dark:text-forest-400">
              <rect x="1" y="1" width="18" height="8" rx="2" fill="currentColor" fillOpacity="0.14" />
            </svg>
            Range: from growth slowing (half as many a week every six months) to it picking up as lately
          </li>
        </ul>

        <div className={`mt-6 grid gap-x-10 gap-y-10 sm:grid-cols-2 ${navigation.state === "loading" ? "opacity-60" : ""}`}>
          {metrics.map((metric) => {
            const { title, noun } = METRICS[metric.key];
            const steadyEnd = metric.steady.at(-1) ?? metric.current;
            const risingEnd = metric.rising.at(-1) ?? metric.current;
            const slowingEnd = metric.slowing.at(-1) ?? metric.current;
            return (
              <figure key={metric.key} className="min-w-0">
                <figcaption>
                  <span className="text-sm font-semibold text-stone-500 dark:text-stone-400">{title}</span>
                  <p className="mt-1 text-2xl font-semibold tabular-nums text-stone-900 dark:text-stone-50">
                    {formatCount(metric.current)}
                  </p>
                  <p className={`text-sm ${muted}`}>{pace(metric.perWeek, metric.trend, noun)}</p>
                </figcaption>
                <ProjectionChart
                  label={title}
                  noun={noun}
                  times={times}
                  future={future}
                  history={metric.history}
                  steady={metric.steady}
                  slowing={metric.slowing}
                  rising={metric.rising}
                />
                <p className="mt-2 text-sm text-stone-700 dark:text-stone-300">
                  In {horizonLabel(horizon)}:{" "}
                  <span className="font-semibold tabular-nums">{formatCount(steadyEnd)}</span> at the steady pace
                  {Math.round(slowingEnd) !== Math.round(risingEnd) ? (
                    <>
                      {" "}
                      (<span className="tabular-nums">{formatCount(slowingEnd)}</span> if it slows
                      {Math.round(risingEnd) !== Math.round(steadyEnd) ? (
                        <>
                          , <span className="tabular-nums">{formatCount(risingEnd)}</span> if it keeps picking up
                        </>
                      ) : null}
                      )
                    </>
                  ) : null}
                  .
                </p>
                {metric.milestones.length ? (
                  <ul className={`mt-1 space-y-0.5 text-sm ${muted}`}>
                    {metric.milestones.map((milestone) => (
                      <li key={milestone.value}>
                        {formatCount(milestone.value)} {noun[1]}:{" "}
                        {milestoneWhen(now, milestone)}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </figure>
            );
          })}
        </div>

        {paying && people ? (
          <section aria-labelledby="revenue-heading" className="mt-10 rounded-lg px-5 py-4 ring-1 ring-inset ring-stone-200 dark:ring-stone-800">
            <h3 id="revenue-heading" className="text-sm font-semibold text-stone-500 dark:text-stone-400">
              Revenue
            </h3>
            <p className="mt-2 text-stone-700 dark:text-stone-300">
              In {horizonLabel(horizon)}, Plus would bring in about{" "}
              <span className="font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                {money(monthly(paying.steady.at(-1) ?? paying.current) * 12)}
              </span>{" "}
              a year at the steady pace
              {revenueRange(
                monthly(paying.slowing.at(-1) ?? paying.current) * 12,
                monthly(paying.steady.at(-1) ?? paying.current) * 12,
                monthly(paying.rising.at(-1) ?? paying.current) * 12,
              )}
              . Now: {money((data.revenueAssumed ? monthly(paying.current) : data.mrr) * 12)} a year.
            </p>
            <p className={`mt-2 text-sm ${muted}`}>
              {data.revenueAssumed
                ? "No one pays yet, so this assumes the monthly price for each subscriber."
                : `Each subscriber brings in ${money(data.revenuePerPaying)} a month on average.`}{" "}
              {people.current
                ? `${((paying.current / people.current) * 100).toFixed(1)}% of people pay now.`
                : ""}{" "}
              Before Stripe&rsquo;s fees, tax and server costs.
            </p>
          </section>
        ) : null}

        <p className={`mt-6 text-sm ${muted}`}>
          Counts leave out demo sandboxes and people invited who never joined. People and books since deleted
          aren&rsquo;t in the past either, so growth reads a little low. Every outlook works from how many are added
          each week, not a percentage of the total: a small app&rsquo;s weekly percentage is big only because it&rsquo;s
          small, and can&rsquo;t keep up for long. Picking up is capped at 2% more each week.
        </p>

        <details className="mt-6 text-sm">
          <summary className={`cursor-pointer ${muted}`}>The numbers, month by month</summary>
          <NumbersTable data={data} />
        </details>
      </section>
    </Layout>
  );
}

// Every chart's numbers about every four weeks, for reading without hovering
function NumbersTable({ data }: { data: ReturnType<typeof useLoaderData<typeof loader>> }) {
  const { times, future, metrics } = data;
  const pastRows = times
    .map((time, index) => ({ time, index }))
    .filter(({ index }) => (times.length - 1 - index) % 4 === 0);
  const futureRows = future
    .map((time, index) => ({ time, index }))
    .filter(({ index }) => (index + 1) % 4 === 0 || index === future.length - 1);
  const cell = "px-2 py-1 text-right tabular-nums";
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[32rem] text-stone-700 dark:text-stone-300">
        <thead>
          <tr className="border-b border-stone-200 text-stone-500 dark:border-stone-800 dark:text-stone-400">
            <th scope="col" className="px-2 py-1 text-left font-medium">
              Week of
            </th>
            {metrics.map((metric) => (
              <th key={metric.key} scope="col" className={`${cell} font-medium`}>
                {METRICS[metric.key].title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {pastRows.map(({ time, index }) => (
            <tr key={time} className="border-b border-stone-100 dark:border-stone-900">
              <th scope="row" className="px-2 py-1 text-left font-normal">
                {index === times.length - 1 ? "Today" : monthYear(time)}
              </th>
              {metrics.map((metric) => (
                <td key={metric.key} className={cell}>
                  {formatCount(metric.history[index])}
                </td>
              ))}
            </tr>
          ))}
          {futureRows.map(({ time, index }) => (
            <tr key={time} className="border-b border-stone-100 italic dark:border-stone-900">
              <th scope="row" className="px-2 py-1 text-left font-normal">
                {monthYear(time)} (projected)
              </th>
              {metrics.map((metric) => {
                const low = Math.min(metric.steady[index], metric.slowing[index]);
                const high = Math.max(metric.steady[index], metric.rising[index]);
                return (
                  <td key={metric.key} className={cell}>
                    {Math.round(low) === Math.round(high) ? formatCount(low) : `${formatCount(low)}–${formatCount(high)}`}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

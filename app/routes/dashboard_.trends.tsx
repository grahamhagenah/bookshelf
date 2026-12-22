import { Link, useLoaderData, useNavigation } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";

import { DashboardTabs } from "~/components/dashboard-tabs";
import FirstLoanSteps from "~/components/first-loan-steps";
import Layout from "~/components/layout";
import ProjectionChart, {
  formatCount,
  monthYear,
} from "~/components/projection-chart";
import { getTabCounts } from "~/models/admin.server";
import { getFirstLoanSteps } from "~/models/first-loan.server";
import { getProjections } from "~/models/projections.server";
import { isUserAdmin } from "~/models/user.server";
import { pageUrl } from "~/page-url";
import { HORIZONS, WEEK, WINDOWS } from "~/projections";
import type { Horizon, Window } from "~/projections";
import { seo } from "~/seo";
import { requireUserId } from "~/session.server";

// Where Stacks is heading if the last few weeks' pace keeps up: people,
// paying subscribers, books and loans, each carried on two ways

export const meta: MetaFunction = () =>
  seo({ title: "Trends · Admin", noindex: true });

export const handle = {
  breadcrumb: () => <span>Admin Dashboard</span>,
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const userId = await requireUserId(request);
  if (!(await isUserAdmin(userId)))
    throw new Response("Forbidden", { status: 403 });
  const params = pageUrl(request).searchParams;
  const horizon =
    HORIZONS.find((value) => String(value) === params.get("months")) ?? 12;
  const window =
    WINDOWS.find((value) => String(value) === params.get("pace")) ?? 8;
  const [projections, firstLoan, tabCounts] = await Promise.all([
    getProjections({ horizon, window }),
    getFirstLoanSteps(),
    getTabCounts(),
  ]);
  return { ...projections, firstLoan, tabCounts };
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

const horizonLabel = (months: number) =>
  months < 12
    ? `${months} months`
    : months === 12
      ? "1 year"
      : `${months / 12} years`;
const money = (cents: number) =>
  (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });

// "Mar 2027", from weeks ahead of now; "not within 3 years" without one
function when(now: number, weeks: number | null) {
  if (weeks === null) return "not within 3 years";
  if (weeks === 0) return "already there";
  return monthYear(now + weeks * WEEK);
}

function pace(perWeek: number, trend: number, noun: readonly [string, string]) {
  // A tenth only matters for small numbers
  const rounded =
    Math.abs(perWeek) >= 10
      ? Math.round(perWeek)
      : Math.round(perWeek * 10) / 10;
  if (rounded === 0) return "No change lately";
  const count = Math.abs(rounded);
  const sign = rounded > 0 ? "+" : "−";
  // Whether the weekly number has been going up or down across the weeks
  const direction =
    rounded > 0 && trend > 0.01
      ? ", picking up"
      : rounded > 0 && trend < -0.01
        ? ", slowing"
        : "";
  return `${sign}${count.toLocaleString("en-US")} ${count === 1 ? noun[0] : noun[1]} a week${direction}`;
}

// " (1,569–11.6k)": from slowing to picking up, around the steady pace;
// nothing when they come to the same
function outlookRange(
  slowing: number,
  steady: number,
  rising: number,
  format: (value: number) => string,
) {
  const low = format(Math.min(slowing, steady));
  const high = format(Math.max(rising, steady));
  return low === high ? "" : ` (${low}–${high})`;
}

// "Mar 2027 (Jan–Aug 2027)": at the steady pace, then from picking up to
// slowing; said once where they agree
function milestoneWhen(
  now: number,
  milestone: {
    steady: number | null;
    slowing: number | null;
    rising: number | null;
  },
) {
  const steady = when(now, milestone.steady);
  const early = when(now, milestone.rising);
  const late =
    milestone.slowing === null ? "later" : when(now, milestone.slowing);
  if (milestone.steady === null)
    return milestone.rising === null
      ? steady
      : `${steady} (${early} if it picks up)`;
  return early === steady && late === steady
    ? steady
    : `${steady} (${early}–${late})`;
}

export default function Trends() {
  const data = useLoaderData<typeof loader>();
  const { now, times, future, horizon, window, metrics } = data;
  const navigation = useNavigation();
  const href = (months: Horizon, weeks: Window) =>
    `?months=${months}&pace=${weeks}`;
  const paying = metrics.find((metric) => metric.key === "paying");
  const people = metrics.find((metric) => metric.key === "people");
  const yearly = (count: number) => count * data.revenuePerPaying * 12;
  const revenueNow =
    paying && data.revenueAssumed ? yearly(paying.current) : data.mrr * 12;

  return (
    <Layout
      title="Trends"
      header={<DashboardTabs current="trends" counts={data.tabCounts} />}
    >
      <FirstLoanSteps {...data.firstLoan} />
      <section aria-labelledby="trends-heading">
        <h2
          id="trends-heading"
          className="text-lg font-semibold text-stone-900 dark:text-stone-100"
        >
          Trends
        </h2>
        <p className={`mt-1 text-sm ${muted}`}>
          From the last {window} weeks&rsquo; pace. A guide, not a forecast.
        </p>

        {/* The choices first, since every number below follows them */}
        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
          <nav
            aria-label="Look ahead"
            className="flex flex-wrap items-center gap-2"
          >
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
          <nav
            aria-label="Pace from"
            className="flex flex-wrap items-center gap-2"
          >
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

        {/* Where everything stands, and where it's heading, at a glance */}
        <ul
          aria-label="At a glance"
          className={`mt-6 grid grid-cols-2 gap-3 lg:grid-cols-5 ${navigation.state === "loading" ? "opacity-60" : ""}`}
        >
          {paying && people ? (
            <StatCard
              className="col-span-2 lg:col-span-1"
              label="Revenue"
              value={money(revenueNow)}
              unit="a year"
              ahead={`${money(yearly(paying.steady.at(-1) ?? paying.current))} in ${horizonLabel(horizon)}`}
              detail={`${data.revenueAssumed ? "Assumes " : ""}${money(data.revenuePerPaying)} a month each${
                people.current
                  ? ` · ${((paying.current / people.current) * 100).toFixed(1)}% pay`
                  : ""
              }`}
            />
          ) : null}
          {metrics.map((metric) => {
            const { title, noun } = METRICS[metric.key];
            return (
              <StatCard
                key={metric.key}
                label={title}
                value={formatCount(metric.current)}
                ahead={`${formatCount(metric.steady.at(-1) ?? metric.current)} in ${horizonLabel(horizon)}`}
                detail={pace(metric.perWeek, metric.trend, noun)}
              />
            );
          })}
        </ul>
        {paying ? (
          <p className={`mt-2 text-xs ${muted}`}>
            Revenue is before fees and tax
            {paying.steady.at(-1) !== undefined
              ? `; in ${horizonLabel(horizon)}, from ${money(
                  yearly(paying.slowing.at(-1) ?? paying.current),
                )} if it slows to ${money(
                  yearly(paying.rising.at(-1) ?? paying.current),
                )} if it picks up.`
              : "."}
          </p>
        ) : null}

        {/* What the marks mean, once for every chart */}
        <ul
          className={`mt-4 flex flex-wrap gap-x-5 gap-y-1 text-xs ${muted}`}
          aria-label="Key"
        >
          <li className="flex items-center gap-1.5">
            <svg
              width="20"
              height="6"
              aria-hidden="true"
              className="text-forest-600 dark:text-forest-400"
            >
              <line
                x1="1"
                x2="19"
                y1="3"
                y2="3"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
            So far
          </li>
          <li className="flex items-center gap-1.5">
            <svg
              width="20"
              height="6"
              aria-hidden="true"
              className="text-forest-600 dark:text-forest-400"
            >
              <line
                x1="1"
                x2="19"
                y1="3"
                y2="3"
                stroke="currentColor"
                strokeWidth="2"
                strokeDasharray="5 4"
                strokeLinecap="round"
              />
            </svg>
            Steady pace
          </li>
          <li className="flex items-center gap-1.5">
            <svg
              width="20"
              height="10"
              aria-hidden="true"
              className="text-forest-600 dark:text-forest-400"
            >
              <rect
                x="1"
                y="1"
                width="18"
                height="8"
                rx="2"
                fill="currentColor"
                fillOpacity="0.14"
              />
            </svg>
            Range: slowing to picking up
          </li>
        </ul>

        <div
          className={`mt-6 grid gap-x-10 gap-y-10 sm:grid-cols-2 ${navigation.state === "loading" ? "opacity-60" : ""}`}
        >
          {metrics.map((metric) => {
            const { title, noun } = METRICS[metric.key];
            const steadyEnd = metric.steady.at(-1) ?? metric.current;
            const risingEnd = metric.rising.at(-1) ?? metric.current;
            const slowingEnd = metric.slowing.at(-1) ?? metric.current;
            return (
              <figure key={metric.key} className="min-w-0">
                <figcaption>
                  <span className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                    {title}
                  </span>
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
                  <span className="font-semibold tabular-nums">
                    {formatCount(steadyEnd)}
                  </span>
                  <span className="tabular-nums">
                    {outlookRange(
                      slowingEnd,
                      steadyEnd,
                      risingEnd,
                      formatCount,
                    )}
                  </span>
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

        <p className={`mt-6 text-sm ${muted}`}>
          Leaves out demo sandboxes, unaccepted invites, admins&rsquo; and test accounts (with their books and loans), and anything deleted.
          Outlooks carry forward the number added each week, not a percentage;
          slowing halves it every six months, and picking up adds at most 2% a
          week.
        </p>

        <details className="mt-6 text-sm">
          <summary className={`cursor-pointer ${muted}`}>
            The numbers, month by month
          </summary>
          <NumbersTable data={data} />
        </details>
      </section>
    </Layout>
  );
}

// One number at a glance: what it is now, where it's heading, and a line
// on how it's getting there
function StatCard({
  label,
  value,
  unit,
  ahead,
  detail,
  className = "",
}: {
  label: string;
  value: string;
  unit?: string;
  ahead: string;
  detail: string;
  className?: string;
}) {
  return (
    <li
      className={`min-w-0 rounded-lg px-4 py-3 ring-1 ring-inset ring-stone-200 dark:ring-stone-800 ${className}`}
    >
      <p className={`text-sm ${muted}`}>{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-stone-900 dark:text-stone-50">
        {value}
        {unit ? (
          <span className={`ml-1 text-sm font-normal ${muted}`}>{unit}</span>
        ) : null}
      </p>
      <p className="mt-1 text-sm tabular-nums text-stone-700 dark:text-stone-300">
        <span aria-hidden="true">→ </span>
        {ahead}
      </p>
      <p className={`mt-0.5 text-xs ${muted}`}>{detail}</p>
    </li>
  );
}

// Every chart's numbers about every four weeks, for reading without hovering
function NumbersTable({
  data,
}: {
  data: ReturnType<typeof useLoaderData<typeof loader>>;
}) {
  const { times, future, metrics } = data;
  const pastRows = times
    .map((time, index) => ({ time, index }))
    .filter(({ index }) => (times.length - 1 - index) % 4 === 0);
  const futureRows = future
    .map((time, index) => ({ time, index }))
    .filter(
      ({ index }) => (index + 1) % 4 === 0 || index === future.length - 1,
    );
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
              <th
                key={metric.key}
                scope="col"
                className={`${cell} font-medium`}
              >
                {METRICS[metric.key].title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {pastRows.map(({ time, index }) => (
            <tr
              key={time}
              className="border-b border-stone-100 dark:border-stone-900"
            >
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
            <tr
              key={time}
              className="border-b border-stone-100 italic dark:border-stone-900"
            >
              <th scope="row" className="px-2 py-1 text-left font-normal">
                {monthYear(time)} (projected)
              </th>
              {metrics.map((metric) => {
                const low = Math.min(
                  metric.steady[index],
                  metric.slowing[index],
                );
                const high = Math.max(
                  metric.steady[index],
                  metric.rising[index],
                );
                return (
                  <td key={metric.key} className={cell}>
                    {Math.round(low) === Math.round(high)
                      ? formatCount(low)
                      : `${formatCount(low)}–${formatCount(high)}`}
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

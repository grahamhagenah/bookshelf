import { useEffect, useMemo, useState } from "react";
import {
  data,
  Link,
  useFetcher,
  useLoaderData,
  useLocation,
  useRevalidator,
  useSearchParams,
} from "react-router";
import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
  MetaFunction,
} from "react-router";

import Avatar from "~/components/avatar";
import BookCover from "~/components/book-cover";
import { DashboardTabs, TABS, type Tab } from "~/components/dashboard-tabs";
import {
  BookIcon,
  CheckCircleIcon,
  ClockIcon,
  DashboardIcon,
  GroupIcon,
  GroupsIcon,
  HeartIcon,
  LentIcon,
  LinkIcon,
  UserIcon,
} from "~/components/icons";
import Layout from "~/components/layout";
import {
  dueToneText,
  primaryButton,
  quietButton,
  sectionHeading,
} from "~/components/ui";
import { useDates, useTimeZone } from "~/components/use-time-zone";
import { formatDate, monthDay } from "~/dates";
import { sendAnnouncementEmail } from "~/email.server";
import {
  getAdminUsers,
  getDataQuality,
  getFunnel,
  getAdminGroups,
  getGroupStats,
  getBookOverview,
  getHealth,
  getLending,
  getTabCounts,
  getNearLimit,
  getRevenue,
  setPlan,
  getAdminEmailChoices,
  isSignupEmailChoice,
  setAdminEmailChoices,
  getRefillStatus,
  refillMissingDetails,
} from "~/models/admin.server";
import { getCoverStatus, keepCovers } from "~/models/cover-keeper.server";
import { deleteExpiredDemoGroups } from "~/models/demo.server";
import {
  deleteFeedback,
  getFeedback,
  setFeedbackDone,
} from "~/models/feedback.server";
import {
  deleteUsers,
  getUserByEmail,
  getUserById,
  isUserAdmin,
  updateUser,
  createAnnouncement,
  getAnnouncementRecipients,
} from "~/models/user.server";
import { NEAR_LIMIT_SHARE } from "~/plan";
import { seo } from "~/seo";
import { getServerStats } from "~/server-stats.server";
import { requireUserId } from "~/session.server";
import { type LoaderData, validateEmail, workPath } from "~/utils";

// One announcement email per person, spaced out, logging any that don't go
async function emailAnnouncement(
  recipients: Awaited<ReturnType<typeof getAnnouncementRecipients>>,
  headline: string,
  message: string,
) {
  for (const person of recipients) {
    const result = await sendAnnouncementEmail({
      toEmail: person.email,
      toUserId: person.id,
      toName: person.firstname || "there",
      headline,
      message,
    });
    if (!result.success)
      console.error("Announcement email not sent:", person.email, result.error);
    await new Promise((resolve) => setTimeout(resolve, 600));
  }
}

export const meta: MetaFunction = () => seo({ title: "Admin", noindex: true });

export const handle = {
  breadcrumb: () => <span>Admin Dashboard</span>,
};

async function requireAdmin(request: Request) {
  const userId = await requireUserId(request);
  if (!(await isUserAdmin(userId))) {
    throw new Response("Forbidden", { status: 403 });
  }
  return userId;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const userId = await requireAdmin(request);
  const [
    health,
    revenue,
    nearLimit,
    funnel,
    feedback,
    lending,
    users,
    quality,
    emailChoices,
    groups,
    groupList,
    server,
    tabCounts,
  ] = await Promise.all([
    getHealth(),
    getRevenue(),
    getNearLimit(),
    getFunnel(),
    getFeedback(),
    Promise.all([getLending(), getBookOverview()]).then(
      ([lending, overview]) => ({ ...lending, overview }),
    ),
    getAdminUsers(),
    Promise.all([getDataQuality(), getCoverStatus()]).then(
      ([quality, covers]) => ({
        ...quality,
        refill: getRefillStatus(),
        covers,
      }),
    ),
    getAdminEmailChoices(userId),
    getGroupStats(),
    getAdminGroups(),
    getServerStats(),
    getTabCounts(),
  ]);
  return data({
    userId,
    tabCounts,
    emailChoices,
    health,
    revenue,
    nearLimit,
    funnel,
    feedback,
    lending,
    users,
    quality,
    groups,
    groupList,
    server,
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const userId = await requireAdmin(request);
  const form = await request.formData();
  const intent = form.get("intent");

  if (intent === "refillDetails") {
    await refillMissingDetails();
    return data({ ok: true });
  }

  if (intent === "keepCovers") {
    await keepCovers();
    return data({ ok: true });
  }

  if (intent === "clearDemos") {
    await deleteExpiredDemoGroups();
    return data({ ok: true });
  }

  if (intent === "announce" || intent === "announceTest") {
    const message = String(form.get("message") ?? "").trim();
    const headline = String(form.get("headline") ?? "").trim();
    if (headline.length > HEADLINE_MAX) {
      return data(
        {
          announceError: `Keep the headline under ${HEADLINE_MAX} characters.`,
        },
        { status: 400 },
      );
    }
    if (!message)
      return data(
        { announceError: "Write the announcement first." },
        { status: 400 },
      );
    if (message.length > ANNOUNCEMENT_MAX) {
      return data(
        { announceError: `Keep it under ${ANNOUNCEMENT_MAX} characters.` },
        { status: 400 },
      );
    }
    // Just the email, to the admin sending it, to see it in an inbox
    // before everyone does. Not in anyone's Activity.
    if (intent === "announceTest") {
      const me = await getUserById(userId);
      if (!me) throw new Response("Not Found", { status: 404 });
      const result = await sendAnnouncementEmail({
        toEmail: me.email,
        toUserId: userId,
        toName: me.firstname || "there",
        headline,
        message,
      });
      return result.success
        ? data({ tested: me.email })
        : data(
            { announceError: `The test didn't send: ${String(result.error)}` },
            { status: 502 },
          );
    }
    // In Activity the headline leads the message on one line; the email
    // sets it as a title
    const sentTo = await createAnnouncement(
      userId,
      headline ? `${headline}: ${message}` : message,
    );
    const recipients = await getAnnouncementRecipients();
    // The emails go out one at a time behind the response, well under
    // the email service's rate limit, so the dashboard answers at once
    void emailAnnouncement(recipients, headline, message);
    return data({ announced: sentTo, emailed: recipients.length });
  }

  // This admin's own email choices; each setting saves on its own
  if (intent === "adminEmails") {
    const signups = form.get("signups");
    const feedbackEmails = form.get("feedback");
    await setAdminEmailChoices(userId, {
      signups: isSignupEmailChoice(signups) ? signups : undefined,
      feedback:
        feedbackEmails === "on"
          ? true
          : feedbackEmails === "off"
            ? false
            : undefined,
    });
    return data({ ok: true });
  }

  if (intent === "deleteFeedback") {
    const id = form.get("feedbackId");
    if (typeof id !== "string")
      return data({ error: "No feedback given" }, { status: 400 });
    await deleteFeedback(id);
    return data({ ok: true });
  }

  if (intent === "feedbackDone") {
    const id = form.get("feedbackId");
    if (typeof id !== "string")
      return data({ error: "No feedback given" }, { status: 400 });
    await setFeedbackDone(id, form.get("done") === "true");
    return data({ ok: true });
  }

  const targetId = form.get("userId");
  if (typeof targetId !== "string" || !targetId) {
    return data({ error: "No account given" }, { status: 400 });
  }

  if (intent === "updateUser") {
    const firstname = String(form.get("firstname") ?? "").trim();
    const surname = String(form.get("surname") ?? "").trim();
    const email = String(form.get("email") ?? "").trim();
    if (!firstname || !surname) {
      return data({ error: "Both names are needed" }, { status: 400 });
    }
    if (!validateEmail(email)) {
      return data({ error: "That email doesn't look right" }, { status: 400 });
    }
    const existing = await getUserByEmail(email);
    if (existing && existing.id !== targetId) {
      return data(
        { error: `${email} belongs to another account` },
        { status: 400 },
      );
    }
    await updateUser(targetId, { firstname, surname, email });
    return data({ ok: true, saved: true });
  }

  if (intent === "setPlan") {
    await setPlan(targetId, form.get("plus") === "true");
    return data({ ok: true });
  }

  // Admins can't delete their own account from here
  if (targetId === userId) {
    return data(
      { error: "You can't delete your own account here" },
      { status: 400 },
    );
  }
  if (intent === "deleteUser") {
    await deleteUsers([targetId]);
    return data({ ok: true });
  }
  return data({ error: "Unknown action" }, { status: 400 });
};

type Data = LoaderData<typeof loader>;

const subheadingClass =
  "text-sm font-semibold text-stone-500 dark:text-stone-400";
const mutedClass = "text-stone-500 dark:text-stone-400";
const outlineButton =
  "rounded-md px-2.5 py-1 text-sm font-medium ring-1 ring-inset ring-stone-300 dark:ring-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-900 disabled:opacity-50 transition-colors";
const bookLink =
  "hover:underline underline-offset-2 decoration-stone-300 dark:decoration-stone-600";

const DAY = 24 * 60 * 60 * 1000;
// "Oct 22", with the year when it isn't this one ("Oct 22, 2027")
const shortDate = (date: string | Date, timeZone: string) =>
  monthDay(date, timeZone);

// "today", "3d ago", "5w ago", or the month once it's older than a few months
// Where a book in these lists opens. Its owner's copy is private, even
// here, so the book's own public page, or failing that the owner's shelf
// as their friends see it.
function bookHref(book: { openLibraryKey: string | null; userId: string }) {
  return workPath(book.openLibraryKey) ?? `/dashboard/users/${book.userId}`;
}

function ago(date: string | Date, timeZone: string) {
  const days = Math.floor((Date.now() - new Date(date).getTime()) / DAY);
  if (days < 1) return "today";
  if (days < 14) return `${days}d ago`;
  if (days < 90) return `${Math.floor(days / 7)}w ago`;
  return formatDate(
    date,
    {
      month: "short",
      year: "numeric",
    },
    timeZone,
  );
}

// The stat's icon tile and its chart: the accent for the page's headline
// numbers, gray for the rest. Nothing else gets color (see CLAUDE.md).
const tones = {
  forest: {
    tile: "bg-forest-600/10 text-forest-700 dark:bg-forest-400/15 dark:text-forest-400",
    bar: "bg-forest-600 group-hover:bg-forest-700 dark:bg-forest-400 dark:group-hover:bg-forest-500",
  },
  stone: {
    tile: "bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300",
    bar: "bg-stone-400 group-hover:bg-stone-600 dark:bg-stone-500 dark:group-hover:bg-stone-300",
  },
};
type Tone = keyof typeof tones;

// Overdue loans and open feedback: something to look at
const warnText = "text-danger-700 dark:text-danger-400";

function Stat({
  label,
  value,
  note,
  noteClass = mutedClass,
  icon: Icon,
  tone = "stone",
  className = "",
}: {
  label: string;
  // A count, or something already formatted, like an amount of money
  value: number | string;
  note?: string;
  noteClass?: string;
  icon?: (props: { size?: number }) => React.JSX.Element;
  tone?: Tone;
  className?: string;
}) {
  return (
    // A card of its own: label, figure, then a line for the note, kept
    // even when empty so every card in a row lines up
    <div
      className={`flex flex-col rounded-xl border border-stone-200 bg-white p-3 dark:border-stone-800 dark:bg-stone-900/60 sm:p-4 ${className}`}
    >
      {/* A label that wraps takes up the slack, so the figures in a row
          still line up */}
      <dt className={`flex flex-1 items-start gap-2 text-sm ${mutedClass}`}>
        {Icon ? (
          <span
            className={`flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg ${tones[tone].tile}`}
            aria-hidden
          >
            <Icon size={16} />
          </span>
        ) : null}
        <span
          className={`min-w-0 break-words ${Icon ? "flex min-h-7 items-center" : ""}`}
        >
          {label}
        </span>
      </dt>
      <dd className="mt-2 text-2xl font-semibold leading-tight tabular-nums text-stone-900 dark:text-stone-50">
        {typeof value === "number" ? value.toLocaleString() : value}
      </dd>
      <dd
        className={`mt-0.5 min-h-5 truncate text-sm ${note ? noteClass : ""}`}
      >
        {note ?? ""}
      </dd>
    </div>
  );
}

// A thin bar per day for the last 30 days. One series, so the title names
// it and there's no legend; hovering a day shows its count.
function DailyBars({
  title,
  total,
  days,
  noun,
  tone,
}: {
  tone: Tone;
  title: string;
  total: number;
  days: { day: string; count: number }[];
  noun: [string, string];
}) {
  const timeZone = useTimeZone();
  const peak = Math.max(...days.map((d) => d.count));
  const max = Math.max(1, peak);
  const label = (count: number) =>
    `${count} ${count === 1 ? noun[0] : noun[1]}`;
  // Noon UTC, so the date reads the same in every timezone
  const dayDate = (day: string) => shortDate(`${day}T12:00:00Z`, timeZone);
  return (
    <figure>
      <figcaption className="flex items-baseline justify-between gap-3">
        <span className={subheadingClass}>{title}</span>
        <span className={`text-sm tabular-nums ${mutedClass}`}>
          {total} in 30 days
        </span>
      </figcaption>
      <div className="relative mt-3 flex h-24 items-end gap-0.5 border-b border-stone-200 dark:border-stone-800">
        {days.map((d) => (
          <div
            key={d.day}
            className="group relative flex h-full flex-1 items-end"
          >
            <div
              className={`w-full rounded-t-sm ${tones[tone].bar}`}
              style={{ height: d.count ? `${(d.count / max) * 100}%` : 0 }}
            />
            <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded bg-stone-900 px-2 py-1 text-xs text-white group-hover:block dark:bg-stone-100 dark:text-stone-900">
              {dayDate(d.day)}: {label(d.count)}
            </div>
          </div>
        ))}
      </div>
      <div className={`mt-1 flex justify-between text-xs ${mutedClass}`}>
        <span>{dayDate(days[0].day)}</span>
        {peak ? <span>Busiest day: {label(peak)}</span> : null}
        <span>Today</span>
      </div>
      {/* The same numbers for screen readers */}
      <table className="sr-only">
        <tbody>
          {days.map((d) => (
            <tr key={d.day}>
              <td>{d.day}</td>
              <td>{d.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

const money = (cents: number) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

function DollarIcon({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3v18" />
      <path d="M16.5 7.5c0-1.7-2-3-4.5-3s-4.5 1.3-4.5 3 2 2.6 4.5 3 4.5 1.3 4.5 3-2 3-4.5 3-4.5-1.3-4.5-3" />
    </svg>
  );
}

// Who pays for Stacks Plus and what it comes to; gifts are Plus without pay
function Plus({
  revenue,
  nearLimit,
}: {
  revenue: Data["revenue"];
  nearLimit: Data["nearLimit"];
}) {
  const timeZone = useTimeZone();
  const split = [
    revenue.monthly ? `${revenue.monthly} monthly` : null,
    revenue.yearly ? `${revenue.yearly} yearly` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <section aria-labelledby="plus">
      <h2 id="plus" className={sectionHeading}>
        Stacks Plus
      </h2>
      <dl className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Paying"
          value={revenue.paying}
          note={split || undefined}
          icon={CheckCircleIcon}
          tone="stone"
        />
        <Stat
          label="Monthly revenue"
          value={money(revenue.mrr)}
          note="before fees and tax"
          icon={DollarIcon}
          tone="forest"
        />
        <Stat
          label="Gifted"
          value={revenue.gifted}
          icon={HeartIcon}
          tone="stone"
        />
        <Stat
          label="Canceling"
          value={revenue.canceling}
          note={
            revenue.pastDue
              ? `${revenue.pastDue} ${revenue.pastDue === 1 ? "payment" : "payments"} failing`
              : revenue.ended
                ? `${revenue.ended} ended`
                : undefined
          }
          noteClass={revenue.pastDue ? warnText : mutedClass}
          icon={ClockIcon}
        />
      </dl>
      {revenue.subscribers.length ? (
        <ul className="mt-4 divide-y divide-stone-100 text-sm dark:divide-stone-800">
          {revenue.subscribers.map((user) => (
            <li
              key={user.id}
              className="flex items-baseline justify-between gap-4 py-2.5"
            >
              <span className="min-w-0">
                <span className="font-medium text-stone-900 dark:text-stone-100">
                  {user.name}
                </span>
                <span className={`block truncate ${mutedClass}`}>
                  {user.email}
                </span>
              </span>
              <span className="flex-shrink-0 text-right">
                <span className="block tabular-nums text-stone-800 dark:text-stone-200">
                  {user.gift
                    ? "Gift"
                    : user.amount
                      ? `${money(user.amount)} a ${user.interval ?? "month"}`
                      : "Plus"}
                </span>
                <span
                  className={`block text-xs ${user.pastDue ? warnText : user.endsAt ? "font-medium text-stone-800 dark:text-stone-200" : mutedClass}`}
                >
                  {user.pastDue
                    ? "Payment failing"
                    : user.endsAt
                      ? `Ends ${shortDate(user.endsAt, timeZone)}`
                      : user.renewsAt
                        ? `${user.startedAt ? `Since ${shortDate(user.startedAt, timeZone)} · ` : ""}renews ${shortDate(user.renewsAt, timeZone)}`
                        : user.gift
                          ? "From the dashboard"
                          : ""}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={`mt-4 text-sm ${mutedClass}`}>
          Nobody&apos;s on Plus yet.
        </p>
      )}

      {/* Where the next subscribers come from: free shelves filling up */}
      <h3 className="mt-8 text-sm font-semibold text-stone-900 dark:text-stone-100">
        Close to the free limit{" "}
        <span className={`font-normal ${mutedClass}`}>
          {nearLimit.count}
          {nearLimit.atLimit ? ` · ${nearLimit.atLimit} at it` : ""}
        </span>
      </h3>
      <p className={`mt-1 text-sm ${mutedClass}`}>
        Free shelves at {Math.round(NEAR_LIMIT_SHARE * 100)}% or more of their
        limit (100 books, 200 shared), fullest first.
      </p>
      {nearLimit.shelves.length ? (
        <ul className="mt-2 divide-y divide-stone-100 text-sm dark:divide-stone-800">
          {nearLimit.shelves.map((shelf) => (
            <li
              key={shelf.id}
              className="flex items-baseline justify-between gap-4 py-2.5"
            >
              <span className="min-w-0">
                <span className="font-medium text-stone-900 dark:text-stone-100">
                  {shelf.names.join(" & ")}
                </span>
                <span className={`block truncate ${mutedClass}`}>
                  {shelf.email}
                </span>
              </span>
              <span
                className={`flex-shrink-0 tabular-nums ${
                  shelf.books >= shelf.limit
                    ? "font-semibold text-stone-900 dark:text-stone-50"
                    : "text-stone-800 dark:text-stone-200"
                }`}
              >
                {shelf.books} of {shelf.limit}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={`mt-2 text-sm ${mutedClass}`}>
          No free shelf is close yet.
        </p>
      )}
    </section>
  );
}

function Health({ health }: { health: Data["health"] }) {
  return (
    <section aria-labelledby="health">
      <h2 id="health" className={sectionHeading}>
        Health
      </h2>
      {/* Two to a row on phones and tablets, with the fifth spanning the
          last row; all five in one row on wide screens */}
      <dl className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat
          label="People"
          value={health.users}
          note={`+${health.newUsers7} this week`}
          icon={UserIcon}
          tone="stone"
        />
        <Stat
          label="Books"
          value={health.books}
          note={`+${health.booksAdded7} this week`}
          icon={BookIcon}
          tone="stone"
        />
        <Stat
          label="On loan"
          value={health.onLoan}
          note={health.overdue ? `${health.overdue} overdue` : undefined}
          noteClass={warnText}
          icon={LentIcon}
          tone="forest"
        />
        <Stat
          label="Friendships"
          value={health.friendships}
          icon={GroupIcon}
          tone="stone"
        />
        <Stat
          // People who looked around; bots that only press the button
          // stay in the note
          label="Demo visits"
          value={health.demosExploredToday}
          note={`today, of ${health.demosToday} started`}
          icon={DashboardIcon}
          className="col-span-2 lg:col-span-1"
        />
      </dl>
      <div className="mt-8 grid gap-8 sm:grid-cols-2 sm:gap-10">
        <DailyBars
          title="Sign-ups"
          total={health.newUsers30}
          days={health.signupsPerDay}
          noun={["sign-up", "sign-ups"]}
          tone="stone"
        />
        <DailyBars
          title="Loans started"
          total={health.loansStarted30}
          days={health.loansPerDay}
          noun={["loan", "loans"]}
          tone="forest"
        />
      </div>
    </section>
  );
}

// Whether groups are catching on
// When the server's numbers call for doing something: more memory past
// 80% of it or with swap in real use, a bigger disk past 70%, and a look
// at what's busy when the CPU stays near full
const SERVER_LIMITS = { memory: 0.8, swapMb: 64, disk: 0.7, load: 90 };

const megabytes = (mb: number) =>
  mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`;

function upFor(seconds: number) {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  if (days) return `${days}d ${hours}h`;
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours ? `${hours}h ${minutes}m` : `${minutes}m`;
}

// The machine itself: whether it needs more memory or disk yet. Read when
// the page loads, from the server's own view of itself
function Server({ server }: { server: Data["server"] }) {
  const memoryShare = server.memory.usedMb / Math.max(1, server.memory.totalMb);
  const diskShare = server.disk
    ? server.disk.usedMb / Math.max(1, server.disk.totalMb)
    : 0;
  const memoryTight =
    memoryShare >= SERVER_LIMITS.memory ||
    server.swap.usedMb >= SERVER_LIMITS.swapMb;
  const diskTight = diskShare >= SERVER_LIMITS.disk;
  const busy = server.load >= SERVER_LIMITS.load;
  return (
    <section aria-labelledby="server">
      <h2 id="server" className={sectionHeading}>
        Server
      </h2>
      <dl className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Memory"
          value={`${Math.round(memoryShare * 100)}%`}
          note={
            memoryTight
              ? "Time to add memory"
              : `${megabytes(server.memory.usedMb)} of ${megabytes(server.memory.totalMb)}${server.swap.usedMb ? ` · ${megabytes(server.swap.usedMb)} swapped` : ""}`
          }
          noteClass={memoryTight ? warnText : mutedClass}
        />
        <Stat
          label="Disk"
          value={server.disk ? `${Math.round(diskShare * 100)}%` : "–"}
          note={
            !server.disk
              ? "Couldn't read the disk"
              : diskTight
                ? "Time for a bigger volume"
                : `${megabytes(server.disk.usedMb)} of ${megabytes(server.disk.totalMb)}`
          }
          noteClass={diskTight ? warnText : mutedClass}
        />
        <Stat
          label="CPU"
          value={`${server.load}%`}
          note={busy ? "Busy: worth a look" : "over the last minute"}
          noteClass={busy ? warnText : mutedClass}
        />
        <Stat
          label="Up for"
          value={upFor(server.upSeconds)}
          note="since the last deploy or restart"
        />
      </dl>
      <p className={`mt-3 text-sm ${mutedClass}`}>
        Right now, as of this page loading: {megabytes(server.memory.usedMb)} of{" "}
        {megabytes(server.memory.totalMb)} memory
        {server.disk
          ? `, ${megabytes(server.disk.usedMb)} of ${megabytes(server.disk.totalMb)} disk`
          : ""}
        . A short &ldquo;up for&rdquo; with no deploy behind it means it has
        been restarting. Fly&apos;s own Metrics page shows these over time.
      </p>
    </section>
  );
}

function Groups({ groups }: { groups: Data["groups"] }) {
  return (
    <section aria-labelledby="groups">
      <h2 id="groups" className={sectionHeading}>
        Groups
      </h2>
      <dl className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Groups"
          value={groups.groups}
          note={`+${groups.newGroups30} this month`}
          icon={GroupsIcon}
          tone="stone"
        />
        <Stat
          label="People in groups"
          value={groups.people}
          icon={UserIcon}
          tone="stone"
        />
        <Stat
          label="Joined by a link"
          value={groups.joinedByLink}
          note={`${groups.newToStacks} new to Stacks`}
          icon={LinkIcon}
          tone="forest"
        />
        <Stat
          label="Average size"
          value={groups.averageSize}
          note="people"
          icon={GroupIcon}
          tone="stone"
        />
      </dl>
    </section>
  );
}

// A day, the same wherever the page is read, so the server's page and the
// browser's agree
const day = (date: string | Date) =>
  new Date(date).toLocaleDateString("en-US", {
    dateStyle: "medium",
    timeZone: "UTC",
  });

// Every group: what it's called, what it's for, who's in it and how they
// got there, and whether it's reading or meeting
function GroupList({ groups }: { groups: Data["groupList"] }) {
  const timeZone = useTimeZone();
  return (
    <section aria-labelledby="group-list">
      <h2 id="group-list" className={sectionHeading}>
        Every group{" "}
        <span className={`font-normal ${mutedClass}`}>{groups.length}</span>
      </h2>
      {groups.length ? (
        <ul className="mt-2 divide-y divide-stone-100 dark:divide-stone-800">
          {groups.map((group) => (
            <li key={group.id} className="py-4 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 className="font-semibold text-stone-900 dark:text-stone-100">
                  {group.name}{" "}
                  <span className={`font-normal ${mutedClass}`}>
                    · {group.members.length}{" "}
                    {group.members.length === 1 ? "person" : "people"}
                  </span>
                </h3>
                <span className={mutedClass}>
                  Started {day(group.createdAt)} · active{" "}
                  {ago(group.lastActive, timeZone)}
                </span>
              </div>
              {group.description ? (
                <p className={`mt-1 line-clamp-2 ${mutedClass}`}>
                  {group.description}
                </p>
              ) : null}
              {group.pick || group.meetsAt || !group.planning ? (
                <p className="mt-1 text-stone-700 dark:text-stone-300">
                  {[
                    group.pick
                      ? `Reading ${group.pick.title}${group.pick.author ? ` by ${group.pick.author}` : ""}`
                      : null,
                    group.meetsAt ? `meets ${day(group.meetsAt)}` : null,
                    group.planning ? null : "plans in its own chat",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              ) : null}
              <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1.5">
                {group.members.map((member) => (
                  <li key={member.id} title={`Joined ${day(member.joinedAt)}`}>
                    <Link
                      to={`/dashboard/users/${member.id}`}
                      className="text-stone-900 underline-offset-2 hover:underline dark:text-stone-100"
                    >
                      {member.name}
                    </Link>
                    {member.started ? (
                      <span className={mutedClass}> (started it)</span>
                    ) : member.newToStacks ? (
                      <span className={mutedClass}> (new, by its link)</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      ) : (
        <p className={`mt-4 text-sm ${mutedClass}`}>No groups yet.</p>
      )}
    </section>
  );
}

// How far people get after signing up. Each bar is out of everyone who
// signed up, labeled with that share; the chip on the right is how many
// made it from the step before.
function Funnel({ funnel }: { funnel: Data["funnel"] }) {
  const [range, setRange] = useState<"last30" | "allTime">("allTime");
  const steps = funnel[range];
  const total = steps[0].count;
  const percent = (part: number, whole: number) =>
    whole ? Math.round((part / whole) * 100) : 0;
  return (
    <section aria-labelledby="funnel">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="funnel" className={sectionHeading}>
          Funnel
        </h2>
        <div className="flex gap-1.5" role="group" aria-label="Who to count">
          {(
            [
              ["allTime", "Everyone"],
              ["last30", "Joined in the last 30 days"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={range === value}
              onClick={() => setRange(value)}
              className={`rounded-full px-2.5 py-1 text-sm transition-colors ${
                range === value
                  ? "bg-forest-600/10 dark:bg-forest-400/15 text-forest-700 dark:text-forest-400 font-medium"
                  : "text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {total === 0 ? (
        <p className={`mt-4 ${mutedClass}`}>Nobody signed up in this window.</p>
      ) : (
        <ol className="mt-4 space-y-2.5">
          {steps.map((step, index) => {
            const share = percent(step.count, total);
            return (
              <li
                key={step.label}
                className="grid grid-cols-[minmax(0,1fr)_4.5rem] items-center gap-x-3 gap-y-1 text-sm sm:grid-cols-[9rem_minmax(0,1fr)_4.5rem]"
              >
                <span className="col-span-2 font-medium text-stone-800 dark:text-stone-200 sm:col-span-1">
                  {step.label}
                </span>
                <span className="flex h-7 items-center rounded-md bg-forest-600/[0.07] dark:bg-forest-400/10">
                  {/* The figures ride inside a wide bar, just past the end of a short one */}
                  <span
                    className="flex h-full items-center justify-end rounded-md bg-forest-600 dark:bg-forest-400"
                    style={{ width: `${share}%` }}
                  >
                    {share >= 40 ? (
                      <span className="px-2 text-xs font-semibold tabular-nums text-white dark:text-stone-950">
                        {step.count.toLocaleString()}
                        {index === 0 ? null : (
                          <span className="font-normal opacity-80">
                            {" "}
                            · {share}%
                          </span>
                        )}
                      </span>
                    ) : null}
                  </span>
                  {share < 40 ? (
                    <span className="px-2 text-xs tabular-nums">
                      <span className="font-semibold text-stone-900 dark:text-stone-50">
                        {step.count.toLocaleString()}
                      </span>
                      {index === 0 ? null : (
                        <span className={mutedClass}> · {share}%</span>
                      )}
                    </span>
                  ) : null}
                </span>
                <span className="text-right">
                  {index === 0 ? null : (
                    <span
                      className="inline-block rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium tabular-nums text-stone-700 dark:bg-stone-800 dark:text-stone-200"
                      title="Made it from the step above"
                    >
                      ↓{" "}
                      {/* Nobody at the step above: a share of nothing isn't 0% */}
                      {steps[index - 1].count
                        ? `${percent(step.count, steps[index - 1].count)}%`
                        : "–"}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
      )}
      <p className={`mt-3 text-xs ${mutedClass}`}>
        Real accounts only. Each bar is a share of everyone who signed up; the ↓
        figure is how many made it from the step above.
      </p>
    </section>
  );
}

// What people have sent from the feedback page, open ones first
// A word to everyone: lands in each person's Activity as a notification
const ANNOUNCEMENT_MAX = 500;
const HEADLINE_MAX = 80;

function Announce({ people }: { people: number }) {
  const fetcher = useFetcher<{
    announced?: number;
    emailed?: number;
    tested?: string;
    announceError?: string;
  }>();
  const [text, setText] = useState("");
  const sending = fetcher.state !== "idle";
  const sent = fetcher.state === "idle" ? fetcher.data?.announced : undefined;
  const emailed = fetcher.state === "idle" ? fetcher.data?.emailed : undefined;
  const tested = fetcher.state === "idle" ? fetcher.data?.tested : undefined;
  const testing = sending && fetcher.formData?.get("intent") === "announceTest";
  const error =
    fetcher.state === "idle" ? fetcher.data?.announceError : undefined;
  return (
    <section aria-labelledby="announce-heading" id="announce">
      <h2 id="announce-heading" className={sectionHeading}>
        Announcement
      </h2>
      <p className={`mt-1 text-sm ${mutedClass}`}>
        Goes to everyone with an account ({people}{" "}
        {people === 1 ? "person" : "people"}) as a notification in their
        Activity, from Stacks, and by email to those who&apos;ve confirmed their
        address and kept email notifications on. Demo visitors don&apos;t get
        it.
      </p>
      <fetcher.Form
        method="post"
        className="mt-4 max-w-xl"
        onSubmit={(event) => {
          // A test goes only to you: no need to ask
          const submitter = (event.nativeEvent as SubmitEvent).submitter;
          if (submitter?.getAttribute("value") === "announceTest") return;
          if (
            !confirm(
              `Send this to ${people} ${people === 1 ? "person" : "people"}? It can't be taken back.`,
            )
          ) {
            event.preventDefault();
          }
        }}
      >
        <label htmlFor="announcement-headline" className="sr-only">
          Headline
        </label>
        <input
          id="announcement-headline"
          name="headline"
          type="text"
          maxLength={HEADLINE_MAX}
          placeholder="Headline (optional): the email's title, and the first words in Activity"
          className="mb-2 w-full rounded-md border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 py-2 text-sm font-medium text-stone-900 dark:text-stone-100 placeholder:font-normal placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none focus:border-stone-400 dark:focus:border-stone-500 focus:ring-2 focus:ring-stone-900/10 dark:focus:ring-white/10"
        />
        <label htmlFor="announcement" className="sr-only">
          Announcement
        </label>
        <textarea
          id="announcement"
          name="message"
          rows={3}
          maxLength={ANNOUNCEMENT_MAX}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Something new, something fixed, or a heads-up about downtime"
          className="w-full resize-none rounded-md border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 py-2 text-sm leading-relaxed text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none focus:border-stone-400 dark:focus:border-stone-500 focus:ring-2 focus:ring-stone-900/10 dark:focus:ring-white/10"
        />
        <div className="mt-2 flex flex-wrap items-center gap-3">
          {/* First, so Enter in the headline sends this one */}
          <button
            type="submit"
            name="intent"
            value="announce"
            disabled={sending || !text.trim()}
            className={`${primaryButton("lg")} disabled:opacity-60`}
          >
            {sending && !testing ? "Sending…" : "Send to everyone"}
          </button>
          <button
            type="submit"
            name="intent"
            value="announceTest"
            disabled={sending || !text.trim()}
            className={`${quietButton("lg")} disabled:opacity-60`}
          >
            {testing ? "Sending test…" : "Send a test to me"}
          </button>
          <span className={`text-xs tabular-nums ${mutedClass}`}>
            {text.length}/{ANNOUNCEMENT_MAX}
          </span>
          <span role="status" className="text-sm">
            {error ? (
              <span className="text-danger-700 dark:text-danger-400">
                {error}
              </span>
            ) : tested ? (
              <span className={mutedClass}>Test sent to {tested}.</span>
            ) : sent !== undefined ? (
              <span className="text-forest-700 dark:text-forest-400">
                Sent to {sent} {sent === 1 ? "person" : "people"}
                {emailed ? `, emailing ${emailed}` : ""}.
              </span>
            ) : null}
          </span>
        </div>
      </fetcher.Form>
    </section>
  );
}

// A setting with a few options, side by side like segments of one
// button, saved as soon as one is picked (like the Settings page's)
function EmailChoice({
  name,
  value,
  label,
  hint,
  options,
}: {
  name: string;
  value: string;
  label: string;
  hint: string;
  options: [string, string][];
}) {
  const fetcher = useFetcher();
  const current = (fetcher.formData?.get(name) as string | undefined) ?? value;
  const id = `admin-email-${name}`;
  return (
    <div className="rounded-lg border border-stone-200 dark:border-stone-800 px-4 py-3">
      <p
        id={id}
        className="text-sm font-medium text-stone-900 dark:text-stone-100"
      >
        {label}
      </p>
      <p className={`text-sm ${mutedClass}`}>{hint}</p>
      <div
        role="radiogroup"
        aria-labelledby={id}
        className="mt-3 grid auto-cols-fr grid-flow-col gap-1 rounded-md bg-stone-100 dark:bg-stone-800 p-1"
      >
        {options.map(([option, text]) => (
          <label
            key={option}
            className={`flex cursor-pointer items-center justify-center rounded px-2 py-1 text-sm transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-stone-400 ${
              current === option
                ? "bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-50 shadow-sm"
                : "text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200"
            }`}
          >
            <input
              type="radio"
              name={name}
              value={option}
              checked={current === option}
              onChange={() =>
                fetcher.submit(
                  { intent: "adminEmails", [name]: option },
                  { method: "post" },
                )
              }
              className="sr-only"
            />
            {text}
          </label>
        ))}
      </div>
    </div>
  );
}

function AdminEmails({ choices }: { choices: Data["emailChoices"] }) {
  return (
    <section aria-labelledby="admin-emails-heading" id="emails">
      <h2 id="admin-emails-heading" className={sectionHeading}>
        Your admin emails
      </h2>
      <p className={`mt-1 text-sm ${mutedClass}`}>
        Just for you; each admin chooses their own.
      </p>
      <div className="mt-4 grid max-w-2xl gap-3 sm:grid-cols-2">
        <EmailChoice
          name="signups"
          value={choices.signups}
          label="New sign-ups"
          hint="The daily summary comes each morning, only on days someone joins"
          options={[
            ["each", "Each one"],
            ["daily", "Daily"],
            ["off", "Off"],
          ]}
        />
        <EmailChoice
          name="feedback"
          value={choices.feedback ? "on" : "off"}
          label="Feedback"
          hint="An email whenever someone sends feedback"
          options={[
            ["on", "On"],
            ["off", "Off"],
          ]}
        />
      </div>
    </section>
  );
}

function Feedback({ feedback }: { feedback: Data["feedback"] }) {
  const open = feedback.filter((item) => !item.done);
  const dismissed = feedback.filter((item) => item.done);
  return (
    <section aria-labelledby="feedback-heading" id="feedback">
      <h2 id="feedback-heading" className={sectionHeading}>
        Feedback
        {open.length ? (
          <span className="ml-2 rounded-full bg-stone-100 px-2 py-0.5 align-middle text-xs font-medium text-stone-700 dark:bg-stone-800 dark:text-stone-300">
            {open.length} open
          </span>
        ) : null}
      </h2>
      {feedback.length === 0 ? (
        <p className={`mt-4 ${mutedClass}`}>
          Nothing yet. It&apos;s linked from the footer and the account menu.
        </p>
      ) : (
        <>
          {open.length ? (
            <ul className="mt-4 divide-y divide-stone-100 dark:divide-stone-800 rounded-xl border border-stone-200 dark:border-stone-800">
              {open.map((item) => (
                <FeedbackItem key={item.id} item={item} />
              ))}
            </ul>
          ) : (
            <p className={`mt-4 ${mutedClass}`}>All caught up.</p>
          )}
          {/* Dismissed feedback stays out of the way until it's wanted */}
          {dismissed.length ? (
            <details className="group mt-3">
              <summary
                className={`cursor-pointer select-none text-sm ${mutedClass} hover:text-stone-900 dark:hover:text-stone-100`}
              >
                Dismissed ({dismissed.length})
              </summary>
              <ul className="mt-2 divide-y divide-stone-100 dark:divide-stone-800 rounded-xl border border-stone-200 dark:border-stone-800">
                {dismissed.map((item) => (
                  <FeedbackItem key={item.id} item={item} />
                ))}
              </ul>
            </details>
          ) : null}
        </>
      )}
    </section>
  );
}

function FeedbackItem({ item }: { item: Data["feedback"][number] }) {
  const timeZone = useTimeZone();
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();
  // Delete asks on the page rather than with confirm(), which Safari can
  // silently stop showing; it then answers "cancel" and nothing happens
  const [confirming, setConfirming] = useState(false);
  const deleting = fetcher.formData?.get("intent") === "deleteFeedback";
  const done =
    fetcher.formData?.get("intent") === "feedbackDone"
      ? fetcher.formData.get("done") === "true"
      : item.done;
  const who = item.user
    ? `${item.user.firstname} ${item.user.surname}${item.user.demoGroup ? " (demo)" : ""}`
    : "A visitor";
  const replyTo =
    item.user && !item.user.demoGroup ? item.user.email : item.email;
  // Hidden at once while it's deleted, rather than waiting for the reload
  if (deleting) return null;
  return (
    <li className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:gap-4">
      <div className="min-w-0 flex-1">
        <p className="whitespace-pre-wrap text-pretty text-stone-800 dark:text-stone-200">
          {item.body}
        </p>
        <p className={`mt-1 text-xs ${mutedClass}`}>
          {who}
          {replyTo ? (
            <>
              {" · "}
              <a href={`mailto:${replyTo}`} className={bookLink}>
                {replyTo}
              </a>
            </>
          ) : null}
          {item.page ? <> · from {item.page}</> : null} ·{" "}
          {ago(item.createdAt, timeZone)}
        </p>
      </div>
      <div className="flex flex-shrink-0 items-start gap-2">
        <fetcher.Form method="post">
          <input type="hidden" name="intent" value="feedbackDone" />
          <input type="hidden" name="feedbackId" value={item.id} />
          <input type="hidden" name="done" value={done ? "false" : "true"} />
          <button type="submit" className={outlineButton}>
            {done ? "Reopen" : "Dismiss"}
          </button>
        </fetcher.Form>
        {confirming ? (
          <fetcher.Form method="post" className="flex gap-2">
            <input type="hidden" name="intent" value="deleteFeedback" />
            <input type="hidden" name="feedbackId" value={item.id} />
            <button
              type="submit"
              className="rounded-md bg-danger-600 px-2.5 py-1 text-sm font-medium text-white hover:bg-danger-700 dark:bg-danger-600 dark:hover:bg-danger-700 transition-colors"
            >
              Delete for good
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className={outlineButton}
            >
              Cancel
            </button>
          </fetcher.Form>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className={outlineButton}
          >
            Delete
          </button>
        )}
      </div>
      {fetcher.state === "idle" && fetcher.data?.error ? (
        <p
          role="alert"
          className="text-sm text-danger-700 dark:text-danger-400"
        >
          {fetcher.data.error}
        </p>
      ) : null}
    </li>
  );
}

// Who has a book: a name only is someone the owner lent to who isn't on Stacks
function Borrower({
  person,
}: {
  person: { firstname: string; surname: string; nameOnly: boolean } | null;
}) {
  if (!person) return <>someone</>;
  return (
    <>
      {person.firstname} {person.surname}
      {person.nameOnly ? " (not on Stacks)" : ""}
    </>
  );
}

type Lending = Data["lending"];
interface ShelfBook {
  id: string;
  title: string;
  author: string | null;
  cover: string;
  openLibraryKey: string | null;
  userId: string;
}

// A cover with its title and a line under it, for the strips of covers
function CoverTile({
  book,
  note,
  className = "",
}: {
  book: Omit<ShelfBook, "id"> & { id?: string };
  note: React.ReactNode;
  className?: string;
}) {
  return (
    <li className={`min-w-0 ${className}`}>
      <Link to={bookHref(book)} className="group block">
        <BookCover
          cover={book.cover || null}
          title={book.title}
          author={book.author}
          className="aspect-[2/3] w-full rounded-sm transition-opacity group-hover:opacity-85"
          frame="shadow-sm"
          stands
        />
        <p className="mt-1.5 truncate text-xs font-medium text-stone-800 dark:text-stone-200">
          {book.title}
        </p>
      </Link>
      <p className={`truncate text-xs ${mutedClass}`}>{note}</p>
    </li>
  );
}

// One loan as a row: the cover, the book, whose it is and who has it
function LoanRow({
  book,
  owner,
  borrower,
  when,
  status,
}: {
  book: ShelfBook;
  owner: { firstname: string; surname: string; profileEmoji: string | null };
  borrower: {
    firstname: string;
    surname: string;
    nameOnly: boolean;
    profileEmoji: string | null;
  } | null;
  when: string;
  status: React.ReactNode;
}) {
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-0.5 py-2.5 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
      <Link
        to={bookHref(book)}
        className="row-span-2 shrink-0 self-start sm:row-span-1 sm:self-center"
      >
        <BookCover
          cover={book.cover || null}
          title={book.title}
          author={book.author}
          compact
          className="aspect-[2/3] w-9 rounded-sm"
        />
      </Link>
      <div className="min-w-0 text-sm">
        <Link
          to={bookHref(book)}
          className={`block truncate font-medium text-stone-900 dark:text-stone-100 ${bookLink}`}
        >
          {book.title}
        </Link>
        {/* Wraps onto a second line on a phone instead of cutting both names short */}
        <p
          className={`mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 ${mutedClass}`}
        >
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <Avatar
              firstname={owner.firstname}
              surname={owner.surname}
              icon={owner.profileEmoji}
              size="xs"
            />
            <span className="truncate">{owner.firstname}</span>
          </span>
          <span className="inline-flex min-w-0 max-w-full items-center gap-1.5">
            <span aria-label="lent to">→</span>
            {borrower ? (
              <Avatar
                firstname={borrower.firstname}
                surname={borrower.surname}
                icon={borrower.nameOnly ? null : borrower.profileEmoji}
                size="xs"
              />
            ) : null}
            <span className="truncate">
              <Borrower person={borrower} />
            </span>
          </span>
          <span className="hidden whitespace-nowrap sm:inline">· {when}</span>
        </p>
      </div>
      <div className="col-start-2 text-sm tabular-nums sm:col-start-3 sm:row-start-1 sm:text-right">
        {status}
      </div>
    </li>
  );
}

// The Books tab's headline numbers and covers: what's coming in, what's
// popular, then lending
function BookOverview({
  overview,
  out,
}: {
  overview: Lending["overview"];
  out: Lending["out"];
}) {
  const timeZone = useTimeZone();
  // Counted as the list below counts them: a day or more past due
  const late = out.filter(
    (loan) =>
      loan.dueDate &&
      Math.floor((Date.now() - new Date(loan.dueDate).getTime()) / DAY) >= 1,
  ).length;
  return (
    <section aria-labelledby="books-overview">
      <h2 id="books-overview" className={sectionHeading}>
        Books
      </h2>
      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat
          label="On shelves"
          value={overview.total}
          note={`+${overview.addedWeek.toLocaleString()} this week`}
          icon={BookIcon}
          tone="forest"
        />
        <Stat label="Added in 30 days" value={overview.addedMonth} />
        <Stat
          label="Have a cover"
          value={`${Math.round(overview.coverShare * 100)}%`}
          note="of all books"
        />
        <Stat
          label="Out on loan"
          value={out.length}
          note={late ? `${late} late` : "none late"}
          noteClass={late ? warnText : mutedClass}
          icon={LentIcon}
        />
        <Stat label="Loans in 30 days" value={overview.loansMonth} />
        <Stat
          label="Typical loan"
          value={
            overview.typicalLoanDays === null
              ? "–"
              : `${overview.typicalLoanDays} days`
          }
          note="last 90 days"
        />
      </dl>

      {overview.recent.length ? (
        <div className="mt-8">
          <h3 className={subheadingClass}>Just added</h3>
          <ul className="mt-3 grid grid-cols-4 gap-3 sm:grid-cols-6 lg:grid-cols-12">
            {overview.recent.map((book, index) => (
              <CoverTile
                key={book.id}
                book={book}
                // Two rows on a phone
                className={index >= 8 ? "hidden sm:block" : ""}
                note={`${book.user.firstname} · ${ago(book.createdAt, timeZone)}`}
              />
            ))}
          </ul>
        </div>
      ) : null}

      {overview.popular.length ? (
        <div className="mt-8">
          <h3 className={subheadingClass}>On the most shelves</h3>
          <ul className="mt-3 grid grid-cols-4 gap-3 sm:grid-cols-8">
            {overview.popular.map(({ book, copies }) => (
              <CoverTile
                key={book.openLibraryKey}
                book={book}
                note={`${copies} shelves`}
              />
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function Lending({ lending }: { lending: Lending }) {
  const timeZone = useTimeZone();
  const { dueTone } = useDates();
  return (
    <section aria-labelledby="lending">
      <h2 id="lending" className={sectionHeading}>
        Lending
      </h2>
      {/* Borrowers who aren't on Stacks: names only, and invites waiting */}
      <p className={`mt-1 text-sm ${mutedClass}`}>
        {lending.overview.nameOnlyBorrowers.toLocaleString()} lent to by name
        only ({lending.overview.nameOnlyOut} with a book now) ·{" "}
        {lending.overview.waitingInvites.toLocaleString()} invited by email, not
        signed up yet
      </p>
      <div className="mt-4 grid gap-8 lg:grid-cols-2 lg:gap-10">
        <div>
          <h3 className={subheadingClass}>
            Out on loan now{" "}
            <span className="font-normal tabular-nums">
              ({lending.out.length})
            </span>
          </h3>
          {lending.out.length ? (
            <ul className="mt-1 divide-y divide-stone-100 dark:divide-stone-800">
              {lending.out.map((loan) => {
                const late = loan.dueDate
                  ? Math.floor(
                      (Date.now() - new Date(loan.dueDate).getTime()) / DAY,
                    )
                  : null;
                const tone = loan.dueDate ? dueTone(loan.dueDate) : null;
                return (
                  <LoanRow
                    key={loan.id}
                    book={loan}
                    owner={loan.user}
                    borrower={loan.borrower}
                    when={
                      loan.borrowedAt
                        ? `since ${shortDate(loan.borrowedAt, timeZone)}`
                        : ""
                    }
                    status={
                      late !== null && late >= 1 ? (
                        <span className={`font-medium ${dueToneText.late}`}>
                          {late}d late
                        </span>
                      ) : loan.dueDate ? (
                        <span
                          className={
                            tone === "soon"
                              ? `font-medium ${dueToneText.soon}`
                              : mutedClass
                          }
                        >
                          due {shortDate(loan.dueDate, timeZone)}
                        </span>
                      ) : null
                    }
                  />
                );
              })}
            </ul>
          ) : (
            <p className={`mt-2 text-sm ${mutedClass}`}>Nothing out on loan.</p>
          )}
        </div>
        <div>
          <h3 className={subheadingClass}>Recently returned</h3>
          {lending.returned.length ? (
            <ul className="mt-1 divide-y divide-stone-100 dark:divide-stone-800">
              {lending.returned.map((loan) => (
                <LoanRow
                  key={loan.id}
                  book={loan.book}
                  owner={loan.book.user}
                  borrower={loan.borrower}
                  when={`lent ${shortDate(loan.borrowedAt, timeZone)}`}
                  status={
                    loan.returnedAt ? (
                      <span className={mutedClass}>
                        back {shortDate(loan.returnedAt, timeZone)}
                        <span className="text-xs sm:block">
                          <span className="sm:hidden"> · </span>kept{" "}
                          {Math.max(
                            1,
                            Math.round(
                              (new Date(loan.returnedAt).getTime() -
                                new Date(loan.borrowedAt).getTime()) /
                                DAY,
                            ),
                          )}
                          d
                        </span>
                      </span>
                    ) : null
                  }
                />
              ))}
            </ul>
          ) : (
            <p className={`mt-2 text-sm ${mutedClass}`}>
              Nothing returned yet.
            </p>
          )}
        </div>
      </div>
      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-10">
        <div>
          <h3 className={subheadingClass}>Most lent</h3>
          {lending.mostLent.length ? (
            <ul className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-6">
              {lending.mostLent.map((book) => (
                <CoverTile
                  key={book.id}
                  book={book}
                  note={`${book.user.firstname} · lent ${book.lendCount}×`}
                />
              ))}
            </ul>
          ) : (
            <p className={`mt-2 text-sm ${mutedClass}`}>No loans yet.</p>
          )}
        </div>
        <div>
          <h3 className={subheadingClass}>Top lenders</h3>
          {lending.topLenders.length ? (
            <ol className="mt-3 space-y-2 text-sm">
              {lending.topLenders.map((lender) => (
                <li key={lender.id} className="flex items-center gap-2.5">
                  <Avatar
                    firstname={lender.firstname}
                    surname={lender.surname}
                    icon={lender.icon}
                    size="sm"
                  />
                  <Link
                    to={`/dashboard/users/${lender.id}`}
                    className={`min-w-0 flex-1 truncate text-stone-800 dark:text-stone-200 ${bookLink}`}
                  >
                    {lender.name}
                  </Link>
                  <span className={`tabular-nums ${mutedClass}`}>
                    {lender.loans} {lender.loans === 1 ? "loan" : "loans"}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className={`mt-2 text-sm ${mutedClass}`}>No loans yet.</p>
          )}
        </div>
      </div>
    </section>
  );
}

type AdminUser = Data["users"][number];

const sorts = {
  newest: {
    label: "Newest",
    compare: (a: AdminUser, b: AdminUser) =>
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  },
  active: {
    label: "Last active",
    compare: (a: AdminUser, b: AdminUser) =>
      new Date(b.lastActive).getTime() - new Date(a.lastActive).getTime(),
  },
  books: {
    label: "Most books",
    compare: (a: AdminUser, b: AdminUser) => b.bookCount - a.bookCount,
  },
  name: {
    label: "Name",
    compare: (a: AdminUser, b: AdminUser) => a.name.localeCompare(b.name),
  },
};

const fieldLabel = `block text-xs font-medium ${mutedClass}`;
const field =
  "mt-1 w-full rounded-md bg-transparent px-3 py-1.5 text-sm text-stone-900 ring-1 ring-inset ring-stone-300 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-forest-600 dark:text-stone-100 dark:ring-stone-700 dark:focus:ring-forest-400";
const saveButton =
  "rounded-md bg-forest-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-forest-700 disabled:opacity-50 transition-colors";

// Name and email, right there to change. Delete takes two clicks: the
// first arms it and says what goes, the second deletes. Your own account
// can't be deleted from here.
function EditUser({ user, isYou }: { user: AdminUser; isYou: boolean }) {
  const fetcher = useFetcher<typeof action>({ key: `admin-${user.id}` });
  const busy = fetcher.state !== "idle";
  const deleting = busy && fetcher.formData?.get("intent") === "deleteUser";
  const error =
    fetcher.data && "error" in fetcher.data ? fetcher.data.error : null;
  const saved =
    fetcher.state === "idle" && fetcher.data && "saved" in fetcher.data;
  const [armed, setArmed] = useState(false);

  // Disarm on its own after a few seconds
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 5000);
    return () => clearTimeout(timer);
  }, [armed]);

  return (
    <div className="space-y-2">
      {/* Both forms share one row: the edit form's fields sit straight in the
          grid, and Delete takes the last cell */}
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1.6fr_auto_auto] sm:items-end">
        <fetcher.Form method="post" className="contents">
          <input type="hidden" name="intent" value="updateUser" />
          <input type="hidden" name="userId" value={user.id} />
          <label className={fieldLabel}>
            First name
            <input
              name="firstname"
              defaultValue={user.firstname}
              required
              className={field}
            />
          </label>
          <label className={fieldLabel}>
            Surname
            <input
              name="surname"
              defaultValue={user.surname}
              required
              className={field}
            />
          </label>
          <label className={fieldLabel}>
            Email
            <input
              name="email"
              type="email"
              defaultValue={user.email}
              required
              className={field}
            />
          </label>
          <button type="submit" disabled={busy} className={saveButton}>
            {busy && !deleting ? "Saving…" : "Save"}
          </button>
        </fetcher.Form>
        {isYou ? null : (
          <fetcher.Form
            method="post"
            onSubmit={(event) => {
              if (!armed) {
                event.preventDefault();
                setArmed(true);
              }
            }}
          >
            <input type="hidden" name="intent" value="deleteUser" />
            <input type="hidden" name="userId" value={user.id} />
            <button
              type="submit"
              disabled={busy}
              onBlur={() => setArmed(false)}
              // Same width either way, so the fields beside it don't move
              className={`w-full whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium ring-1 ring-inset disabled:opacity-50 transition-colors sm:w-32 ${
                armed || deleting
                  ? "bg-danger-600 text-white ring-danger-600 hover:bg-danger-700"
                  : "text-danger-700 ring-danger-200 hover:bg-danger-50 dark:text-danger-400 dark:ring-danger-900 dark:hover:bg-danger-950/40"
              }`}
            >
              {deleting
                ? "Deleting…"
                : armed
                  ? "Click to confirm"
                  : "Delete account"}
            </button>
          </fetcher.Form>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm" role="status">
          {error ? (
            <span className={warnText}>{error}</span>
          ) : armed ? (
            <span className={warnText}>
              Click again to delete {user.name} with their {user.bookCount}{" "}
              {user.bookCount === 1 ? "book" : "books"}, notes and friendships.
              This can&apos;t be undone.
            </span>
          ) : saved ? (
            <span className="text-forest-700 dark:text-forest-400">Saved</span>
          ) : isYou ? (
            <span className={mutedClass}>
              This is you, so it can&apos;t be deleted here.
            </span>
          ) : null}
        </p>
        <PlanSwitch user={user} />
      </div>
    </div>
  );
}

// Give someone Plus for free, or take back a gift
function PlanSwitch({ user }: { user: AdminUser }) {
  const fetcher = useFetcher<typeof action>({ key: `plan-${user.id}` });
  const plus = fetcher.formData
    ? fetcher.formData.get("plus") === "true"
    : user.plus;
  return (
    <fetcher.Form method="post" className="flex items-center gap-2 text-sm">
      <input type="hidden" name="intent" value="setPlan" />
      <input type="hidden" name="userId" value={user.id} />
      <input type="hidden" name="plus" value={plus ? "false" : "true"} />
      <span className={mutedClass}>
        {plus ? "On Stacks Plus" : "Free plan"}
      </span>
      <button type="submit" className={outlineButton}>
        {plus ? "End Plus" : "Give Plus"}
      </button>
    </fetcher.Form>
  );
}

const userColumns = "sm:grid-cols-[minmax(0,1fr)_4rem_4rem_4.5rem_6rem_4.5rem]";

function UserRow({ user, isYou }: { user: AdminUser; isYou: boolean }) {
  const timeZone = useTimeZone();
  const [open, setOpen] = useState(false);
  return (
    <li>
      <div
        className={`grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-4 py-3 text-sm ${userColumns}`}
      >
        <span className="min-w-0">
          {/* Their shelf, as their friends see it */}
          <Link
            to={`/dashboard/users/${user.id}`}
            className="font-medium text-stone-900 dark:text-stone-100 underline-offset-2 hover:underline"
          >
            {user.name}
          </Link>
          {user.isAdmin ? (
            <span className="ml-2 rounded px-1.5 py-0.5 text-xs font-medium bg-forest-600/10 text-forest-700 dark:bg-forest-400/15 dark:text-forest-400">
              Admin
            </span>
          ) : null}
          {user.plus ? (
            <span className="ml-2 rounded px-1.5 py-0.5 text-xs font-medium bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300">
              Plus
            </span>
          ) : null}
          {user.testAccount ? (
            <span className="ml-2 rounded px-1.5 py-0.5 text-xs font-medium bg-stone-100 text-stone-500 dark:bg-stone-800 dark:text-stone-400">
              Test
            </span>
          ) : null}
          <span className={`block truncate ${mutedClass}`}>{user.email}</span>
        </span>
        <span className="hidden text-right tabular-nums sm:block">
          {user.bookCount}
        </span>
        <span className="hidden text-right tabular-nums sm:block">
          {user.friendCount}
        </span>
        <span className="hidden text-right tabular-nums sm:block">
          {user.borrowedCount}
        </span>
        <span className={`text-right ${mutedClass}`}>
          {ago(user.lastActive, timeZone)}
        </span>
        {/* Fixed width, so Edit and Close don't nudge the row */}
        <button
          type="button"
          aria-expanded={open}
          aria-label={`${open ? "Close" : "Edit"} ${user.name}`}
          onClick={() => setOpen(!open)}
          className={`${outlineButton} w-16 justify-self-end text-center ${
            open ? "bg-stone-100 dark:bg-stone-800" : ""
          }`}
        >
          {open ? "Close" : "Edit"}
        </button>
      </div>
      {open ? (
        <div className="space-y-3 pb-4 text-sm text-stone-800 dark:text-stone-200">
          <p className={mutedClass}>
            Joined{" "}
            {formatDate(user.createdAt, { dateStyle: "medium" }, timeZone)}
            <span className="sm:hidden">
              {" "}
              · {user.bookCount} books · {user.friendCount} friends · borrowed{" "}
              {user.borrowedCount}
            </span>
          </p>
          {user.bookTitles.length ? (
            <p>
              <span className={mutedClass}>Latest books: </span>
              {user.bookTitles.join(", ")}
              {user.bookCount > user.bookTitles.length ? "…" : ""}
            </p>
          ) : null}
          {user.friendNames.length ? (
            <p>
              <span className={mutedClass}>Friends: </span>
              {user.friendNames.join(", ")}
            </p>
          ) : null}
          <p>
            <Link
              to={`/dashboard/users/${user.id}`}
              className="font-medium text-stone-900 dark:text-stone-100 underline underline-offset-2 decoration-stone-300 dark:decoration-stone-600 hover:decoration-current"
            >
              View their shelf →
            </Link>
          </p>
          <EditUser user={user} isYou={isYou} />
        </div>
      ) : null}
    </li>
  );
}

function People({ users, userId }: { users: Data["users"]; userId: string }) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<keyof typeof sorts>("newest");
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users
      .filter(
        (user) =>
          !q ||
          user.name.toLowerCase().includes(q) ||
          user.email.toLowerCase().includes(q),
      )
      .sort(sorts[sort].compare);
  }, [users, query, sort]);

  const control =
    "rounded-md bg-transparent px-3 py-1.5 text-sm text-stone-900 ring-1 ring-inset ring-stone-300 placeholder:text-stone-400 focus:outline-none focus:ring-stone-500 dark:text-stone-100 dark:ring-stone-700";
  return (
    <section aria-labelledby="people">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="people" className={sectionHeading}>
          People{" "}
          <span className={`font-normal ${mutedClass}`}>{users.length}</span>
        </h2>
        <div className="flex w-full gap-2 sm:w-auto">
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search name or email"
            aria-label="Search people"
            className={`${control} min-w-0 flex-1 sm:w-56`}
          />
          <select
            value={sort}
            onChange={(event) =>
              setSort(event.target.value as keyof typeof sorts)
            }
            aria-label="Sort people"
            className={`${control} dark:bg-stone-950`}
          >
            {Object.entries(sorts).map(([key, { label }]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div
        className={`mt-4 hidden gap-x-4 border-b border-stone-200 pb-2 text-xs font-medium sm:grid dark:border-stone-800 ${userColumns} ${mutedClass}`}
      >
        <span>Name</span>
        <span className="text-right">Books</span>
        <span className="text-right">Friends</span>
        <span className="text-right">Borrowed</span>
        <span className="text-right">Last active</span>
        <span />
      </div>
      {shown.length ? (
        <ul className="divide-y divide-stone-100 dark:divide-stone-800">
          {shown.map((user) => (
            <UserRow key={user.id} user={user} isYou={user.id === userId} />
          ))}
        </ul>
      ) : (
        <p className={`mt-4 text-sm ${mutedClass}`}>
          Nobody matches “{query}”.
        </p>
      )}
    </section>
  );
}

// The profile picture icons as files, to redraw in a design app
function IconFiles() {
  return (
    <section aria-labelledby="icon-files">
      <h2 id="icon-files" className={sectionHeading}>
        Picture icons
      </h2>
      <p className={`mt-1 text-sm ${mutedClass}`}>
        Every profile picture icon as its own SVG, the retired ones in a folder
        of their own. Edit them anywhere; send the files back to swap them in.
      </p>
      <a
        href="/dashboard/icons.zip"
        download
        className="mt-3 inline-flex h-9 items-center rounded-md border border-stone-200 dark:border-stone-700 px-3 text-sm text-stone-700 dark:text-stone-200 hover:border-stone-400 dark:hover:border-stone-500 transition-colors"
      >
        Download icons (.zip)
      </a>
    </section>
  );
}

type GoogleStatus = Data["quality"]["refill"]["google"];

// Whether the Google Books key is doing its job, from its last answer
function googleProblem(google: GoogleStatus) {
  return (
    !google.configured || (google.last !== null && google.last.status !== 200)
  );
}

function googleLine(google: GoogleStatus) {
  if (!google.configured) return "no key set, so only Open Library is asked.";
  const last = google.last;
  if (!last) return "key set, not asked yet since the last restart.";
  const minutes = Math.round(
    (Date.now() - new Date(last.at).getTime()) / 60000,
  );
  const when =
    minutes < 1
      ? "just now"
      : minutes < 120
        ? `${minutes} min ago`
        : `${Math.round(minutes / 60)}h ago`;
  if (last.status === 200) return `working (last answered ${when}).`;
  if (last.status === 429)
    return `out of quota for today (${when}). It resets at midnight Pacific.`;
  if (last.status === 400 || last.status === 403)
    return `refused the key (${last.status}, ${when}). Check the Books API is enabled and the key isn't restricted to websites.`;
  if (last.status === "unreachable") return `didn't answer in time (${when}).`;
  return `answered with an error (${last.status}, ${when}).`;
}

type CoverStatus = Data["quality"]["covers"];

function coverBackupLine({ backup, run }: CoverStatus) {
  if (!backup.enabled) return "off, since the R2 backup secrets aren't set.";
  if (run?.backupFailed)
    return "couldn't reach the R2 bucket on the last run. Check the token can read and write it.";
  if (run && !run.finishedAt && run.toBackUp !== null)
    return `copying to R2: ${run.backedUp} of ${Math.min(run.toBackUp, 1500)} so far.`;
  if (backup.count === null)
    return "on, copied to R2 after each hourly run (not checked since the last restart).";
  return `${backup.count} covers copied to R2${run?.toBackUp ? `, ${run.backedUp} on the last run` : ""}. New ones are copied as they're kept.`;
}

function DataQuality({ quality }: { quality: Data["quality"] }) {
  const fetcher = useFetcher<typeof action>({ key: "clear-demos" });
  const clearing = fetcher.state !== "idle";
  const refill = useFetcher({ key: "refill-details" });
  const { run, google } = quality.refill;
  const running = refill.state !== "idle" || Boolean(run && !run.finishedAt);
  const keep = useFetcher({ key: "keep-covers" });
  const covers = quality.covers;
  const coverRun = covers.run;
  const keeping =
    keep.state !== "idle" || Boolean(coverRun && !coverRun.finishedAt);
  // While a run is going, the numbers above count down by themselves
  const revalidator = useRevalidator();
  const going = Boolean(
    (run && !run.finishedAt) || (coverRun && !coverRun.finishedAt),
  );
  useEffect(() => {
    if (!going) return;
    const timer = setInterval(() => {
      if (revalidator.state === "idle") void revalidator.revalidate();
    }, 4000);
    return () => clearInterval(timer);
  }, [going, revalidator]);
  return (
    <section aria-labelledby="data-quality">
      <h2 id="data-quality" className={sectionHeading}>
        Data quality
      </h2>
      <dl className="mt-4 grid grid-cols-3 gap-6">
        <Stat label="No cover" value={quality.noCover} />
        <Stat label="No description" value={quality.noDescription} />
        <Stat label="No subjects" value={quality.noSubjects} />
      </dl>
      {quality.noDescription || quality.noSubjects || run ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <refill.Form method="post">
            <input type="hidden" name="intent" value="refillDetails" />
            <button type="submit" disabled={running} className={outlineButton}>
              {running ? "Looking up…" : "Look up missing details again"}
            </button>
          </refill.Form>
          <p className={`text-sm ${mutedClass}`}>
            {run
              ? `${run.finishedAt ? "Last run" : "Running"}: ${run.done} of ${run.total} books checked, ${run.descriptions} ${run.descriptions === 1 ? "description" : "descriptions"} and ${run.subjects} subject ${run.subjects === 1 ? "list" : "lists"} found`
              : "Tries Open Library again, then Google Books."}
          </p>
        </div>
      ) : null}
      <p
        className={`mt-2 text-sm ${googleProblem(google) ? warnText : mutedClass}`}
      >
        Google Books: {googleLine(google)}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <keep.Form method="post">
          <input type="hidden" name="intent" value="keepCovers" />
          <button type="submit" disabled={keeping} className={outlineButton}>
            {keeping
              ? "Fetching covers…"
              : covers.backup.enabled
                ? "Fetch and back up covers now"
                : "Fetch missing covers now"}
          </button>
        </keep.Form>
        <p className={`text-sm ${mutedClass}`}>
          {covers.kept} of {covers.wanted} covers kept on Stacks
          {coverRun
            ? ` · ${coverRun.finishedAt ? "last run" : "running"}: ${coverRun.done} of ${coverRun.total} tried, ${coverRun.kept} fetched, ${coverRun.missing} couldn't be had (tried again tomorrow)`
            : ". New ones are fetched every hour."}
          {coverRun?.stoppedForSpace
            ? " Stopped: the disk is getting full."
            : ""}
        </p>
      </div>
      <p
        className={`mt-2 text-sm ${coverRun?.backupFailed ? warnText : mutedClass}`}
      >
        Cover backup: {coverBackupLine(covers)}
      </p>
      {quality.books.length ? (
        <ul className="mt-4 divide-y divide-stone-100 text-sm dark:divide-stone-800">
          {quality.books.map((book) => (
            <li
              key={book.id}
              className="flex items-baseline justify-between gap-3 py-2"
            >
              <span className="min-w-0 truncate">
                <Link
                  to={bookHref(book)}
                  className={`font-medium text-stone-900 dark:text-stone-100 ${bookLink}`}
                >
                  {book.title}
                </Link>
                <span className={mutedClass}> · {book.owner}</span>
              </span>
              <span className={`whitespace-nowrap ${mutedClass}`}>
                No {book.missing.join(", ")}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={`mt-4 text-sm ${mutedClass}`}>
          Every book has a cover, description and subjects.
        </p>
      )}

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className={subheadingClass}>Demo sandboxes</h3>
          <p className="mt-1 text-sm text-stone-700 dark:text-stone-300">
            {quality.sandboxes} in the database, {quality.expiredSandboxes}{" "}
            older than a day
          </p>
        </div>
        <fetcher.Form method="post">
          <input type="hidden" name="intent" value="clearDemos" />
          <button
            type="submit"
            disabled={clearing || quality.expiredSandboxes === 0}
            className={outlineButton}
          >
            {clearing ? "Clearing…" : "Clear old sandboxes"}
          </button>
        </fetcher.Form>
      </div>
    </section>
  );
}

export default function Dashboard() {
  const {
    userId,
    health,
    revenue,
    nearLimit,
    funnel,
    feedback,
    lending,
    users,
    quality,
    emailChoices,
    groups,
    groupList,
    server,
    tabCounts,
  } = useLoaderData<typeof loader>();
  const tab = useDashboardTab();
  return (
    <Layout
      title="Admin Dashboard"
      header={<DashboardTabs current={tab} counts={tabCounts} />}
    >
      {tab === "overview" ? (
        <>
          <Health health={health} />
          <Funnel funnel={funnel} />
          <Server server={server} />
        </>
      ) : tab === "groups" ? (
        <>
          <Groups groups={groups} />
          <GroupList groups={groupList} />
        </>
      ) : tab === "people" ? (
        <People users={users} userId={userId} />
      ) : tab === "books" ? (
        <>
          <BookOverview overview={lending.overview} out={lending.out} />
          <Lending lending={lending} />
          <DataQuality quality={quality} />
        </>
      ) : tab === "plus" ? (
        <Plus revenue={revenue} nearLimit={nearLimit} />
      ) : (
        <>
          <Feedback feedback={feedback} />
          <Announce people={users.length} />
          <AdminEmails choices={emailChoices} />
          <IconFiles />
        </>
      )}
    </Layout>
  );
}

// The dashboard's parts, a tab each

// Which tab a section's old #link belongs to, so links from before the
// tabs (the feedback email's /dashboard#feedback) still land in place
const TAB_OF_SECTION: Record<string, Tab> = {
  health: "overview",
  funnel: "overview",
  groups: "groups",
  "group-list": "groups",
  people: "people",
  lending: "books",
  "data-quality": "books",
  plus: "plus",
  feedback: "messages",
  announce: "messages",
  emails: "messages",
};

// The tab in the address (?tab=messages), or the one an old #link
// points into, or Overview
function useDashboardTab(): Tab {
  const [searchParams] = useSearchParams();
  const { hash } = useLocation();
  const asked = searchParams.get("tab");
  const named = TABS.find(([value]) => value === asked)?.[0];
  return named ?? TAB_OF_SECTION[hash.slice(1)] ?? "overview";
}

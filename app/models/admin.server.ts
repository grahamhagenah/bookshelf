import { prisma } from "~/db.server";
import { sendNewSignupEmail, sendSignupSummaryEmail } from "~/email.server";
import type { Prisma } from "~/generated/prisma/client";
import { NEAR_LIMIT_SHARE, freeBookLimit } from "~/plan";

import { googleBooksStatus } from "./google-books.server";
import { fillInBooks, PATIENT_MS } from "./openlibrary.server";

// Everything the admin dashboard shows. Demo sandboxes are left out of
// every number: only real accounts (demoGroup null) count.

const DAY = 24 * 60 * 60 * 1000;
// Accounts still waiting to be claimed from a loan email aren't anyone's yet,
// and people lent to by name only are names in someone's records, not
// people who signed up. Loans to them still count, as their lenders' loans.
const real = { demoGroup: null, invitedAt: null, nameOnly: false } as const;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY);

// "2026-10-21" for a date, in UTC, to bucket things by day
const dayKey = (date: Date) => date.toISOString().slice(0, 10);

// One count per day for the last `days` days, oldest first
function perDay(dates: Date[], days: number) {
  const counts = new Map<string, number>();
  for (const date of dates) {
    const key = dayKey(date);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Array.from({ length: days }, (_, index) => {
    const key = dayKey(daysAgo(days - 1 - index));
    return { day: key, count: counts.get(key) ?? 0 };
  });
}

// Headline numbers and 30-day series for sign-ups and loans
export async function getHealth() {
  const now = new Date();
  const [
    users,
    newUsers7,
    newUsers30,
    books,
    booksAdded7,
    onLoan,
    overdue,
    loansStarted30,
    demoGroups,
    signupDates,
    loanDates,
    friendLinks,
  ] = await Promise.all([
    prisma.user.count({ where: real }),
    prisma.user.count({ where: { ...real, createdAt: { gte: daysAgo(7) } } }),
    prisma.user.count({ where: { ...real, createdAt: { gte: daysAgo(30) } } }),
    prisma.book.count({ where: { user: real } }),
    prisma.book.count({
      where: { user: real, createdAt: { gte: daysAgo(7) } },
    }),
    prisma.book.count({ where: { user: real, borrowerId: { not: null } } }),
    prisma.book.count({
      where: { user: real, borrowerId: { not: null }, dueDate: { lt: now } },
    }),
    prisma.lendingHistory.count({
      where: { book: { user: real }, borrowedAt: { gte: daysAgo(30) } },
    }),
    // A sandbox per demo visit; its users share a demoGroup
    prisma.user.findMany({
      where: { demoGroup: { not: null }, createdAt: { gte: daysAgo(1) } },
      select: { demoGroup: true },
      distinct: ["demoGroup"],
    }),
    prisma.user.findMany({
      where: { ...real, createdAt: { gte: daysAgo(30) } },
      select: { createdAt: true },
    }),
    prisma.lendingHistory.findMany({
      where: { book: { user: real }, borrowedAt: { gte: daysAgo(30) } },
      select: { borrowedAt: true },
    }),
    prisma.user.findMany({
      where: real,
      select: { _count: { select: { following: true } } },
    }),
  ]);

  return {
    users,
    newUsers7,
    newUsers30,
    books,
    booksAdded7,
    onLoan,
    overdue,
    loansStarted30,
    demosToday: demoGroups.length,
    // Of those, the ones where someone went past the page they landed on
    demosExploredToday: await prisma.user.count({
      where: { demoExploredAt: { not: null }, createdAt: { gte: daysAgo(1) } },
    }),
    // Friendships go both ways, so each is counted twice
    friendships: Math.floor(
      friendLinks.reduce((sum, user) => sum + user._count.following, 0) / 2,
    ),
    signupsPerDay: perDay(
      signupDates.map((user) => user.createdAt),
      30,
    ),
    loansPerDay: perDay(
      loanDates.map((loan) => loan.borrowedAt),
      30,
    ),
  };
}

const person = {
  select: { id: true, firstname: true, surname: true, profileEmoji: true },
} as const;
// Someone lent to: a borrower can be a name only, someone not on Stacks
const borrowerOf = {
  select: {
    id: true,
    firstname: true,
    surname: true,
    nameOnly: true,
    profileEmoji: true,
  },
} as const;

// The numbers beside the dashboard's tabs, for every admin page: people,
// groups, paying subscribers (admins don't pay) and feedback not yet done
export async function getTabCounts() {
  const [people, groups, plus, messages] = await Promise.all([
    prisma.user.count({ where: real }),
    prisma.group.count({ where: { members: { some: { user: real } } } }),
    prisma.user.count({
      where: {
        ...real,
        plan: "plus",
        stripeSubscriptionId: { not: null },
        isAdmin: false,
      },
    }),
    prisma.feedback.count({ where: { done: false } }),
  ]);
  return { people, groups, plus, messages };
}

// Every book out on loan now, past due first, then by when it's due (no
// due date last); the latest to come back; and the books and people doing
// the most lending
export async function getLending() {
  const [out, returned, mostLent, loans] = await Promise.all([
    prisma.book.findMany({
      where: { user: real, borrowerId: { not: null } },
      select: {
        id: true,
        title: true,
        author: true,
        cover: true,
        openLibraryKey: true,
        userId: true,
        borrowedAt: true,
        dueDate: true,
        user: person,
        borrower: borrowerOf,
      },
      orderBy: [
        { dueDate: { sort: "asc", nulls: "last" } },
        { borrowedAt: "asc" },
      ],
      take: 200,
    }),
    prisma.lendingHistory.findMany({
      where: { book: { user: real }, returnedAt: { not: null } },
      orderBy: { returnedAt: "desc" },
      take: 25,
      select: {
        id: true,
        borrowedAt: true,
        returnedAt: true,
        borrower: borrowerOf,
        book: {
          select: {
            id: true,
            title: true,
            author: true,
            cover: true,
            openLibraryKey: true,
            userId: true,
            user: person,
          },
        },
      },
    }),
    prisma.book.findMany({
      where: { user: real, lendCount: { gt: 0 } },
      select: {
        id: true,
        title: true,
        author: true,
        cover: true,
        lendCount: true,
        openLibraryKey: true,
        userId: true,
        user: person,
      },
      orderBy: { lendCount: "desc" },
      take: 6,
    }),
    prisma.lendingHistory.findMany({
      where: { book: { user: real } },
      select: { book: { select: { user: person } } },
    }),
  ]);

  const byLender = new Map<
    string,
    { name: string; firstname: string; surname: string; icon: string | null; loans: number }
  >();
  for (const { book } of loans) {
    const { id, firstname, surname, profileEmoji } = book.user;
    const entry = byLender.get(id) ?? {
      name: `${firstname} ${surname}`,
      firstname,
      surname,
      icon: profileEmoji,
      loans: 0,
    };
    entry.loans += 1;
    byLender.set(id, entry);
  }
  const topLenders = [...byLender.entries()]
    .map(([id, entry]) => ({ id, ...entry }))
    .sort((a, b) => b.loans - a.loans)
    .slice(0, 5);

  return { out, returned, mostLent, topLenders };
}

// The Books tab at a glance: how many, how fast they're coming in and
// going out, the newest arrivals and the titles on the most shelves
export async function getBookOverview() {
  const onShelf = { user: real };
  const [
    total,
    addedWeek,
    addedMonth,
    withCover,
    loansMonth,
    returnedMonth,
    recent,
    popular,
    nameOnlyBorrowers,
    nameOnlyOut,
    waitingInvites,
  ] = await Promise.all([
    prisma.book.count({ where: onShelf }),
    prisma.book.count({ where: { ...onShelf, createdAt: { gte: daysAgo(7) } } }),
    prisma.book.count({ where: { ...onShelf, createdAt: { gte: daysAgo(30) } } }),
    prisma.book.count({ where: { ...onShelf, NOT: { cover: "" } } }),
    prisma.lendingHistory.count({
      where: { book: onShelf, borrowedAt: { gte: daysAgo(30) } },
    }),
    prisma.lendingHistory.findMany({
      where: { book: onShelf, returnedAt: { gte: daysAgo(90) } },
      select: { borrowedAt: true, returnedAt: true },
    }),
    prisma.book.findMany({
      where: onShelf,
      orderBy: { createdAt: "desc" },
      take: 12,
      select: {
        id: true,
        title: true,
        author: true,
        cover: true,
        openLibraryKey: true,
        userId: true,
        createdAt: true,
        user: person,
      },
    }),
    prisma.book.groupBy({
      by: ["openLibraryKey"],
      where: { ...onShelf, openLibraryKey: { not: null } },
      _count: { _all: true },
      orderBy: { _count: { openLibraryKey: "desc" } },
      take: 8,
    }),
    // People lent to by name only, never asked to join: each one someone
    // who could have been invited
    prisma.user.count({
      where: { nameOnly: true, demoGroup: null, lendingHistory: { some: { book: onShelf } } },
    }),
    prisma.book.count({ where: { ...onShelf, borrower: { nameOnly: true } } }),
    // Lent to by email and sent the link, not yet signed up
    prisma.user.count({
      where: { invitedAt: { not: null }, nameOnly: false, demoGroup: null },
    }),
  ]);

  // One copy of each popular title, for its cover and name
  const keys = popular.map((row) => row.openLibraryKey!);
  const copies = await prisma.book.findMany({
    where: { ...onShelf, openLibraryKey: { in: keys } },
    orderBy: { cover: "desc" },
    select: { openLibraryKey: true, title: true, author: true, cover: true, userId: true },
  });
  const firstCopy = new Map<string, (typeof copies)[number]>();
  for (const copy of copies) {
    if (!firstCopy.has(copy.openLibraryKey!)) firstCopy.set(copy.openLibraryKey!, copy);
  }

  // How long a loan lasts, over the loans back in the last 90 days
  const days = returnedMonth
    .filter((loan) => loan.returnedAt)
    .map((loan) => (loan.returnedAt!.getTime() - loan.borrowedAt.getTime()) / DAY);
  const typicalLoanDays = days.length
    ? Math.round([...days].sort((a, b) => a - b)[Math.floor(days.length / 2)])
    : null;

  return {
    total,
    addedWeek,
    addedMonth,
    coverShare: total ? withCover / total : 0,
    loansMonth,
    typicalLoanDays,
    nameOnlyBorrowers,
    nameOnlyOut,
    waitingInvites,
    recent,
    popular: popular
      .map((row) => ({ copies: row._count._all, book: firstCopy.get(row.openLibraryKey!) }))
      .filter((row): row is { copies: number; book: NonNullable<typeof row.book> } =>
        Boolean(row.book) && row.copies > 1,
      ),
  };
}

// Whether groups are catching on: how many there are, how many people
// are in them, how many came in by a group's link (everyone but whoever
// started each), and how many of those were new to Stacks, counted as an
// account made within the hour before joining. Real accounts only.
export async function getGroupStats() {
  const groups = await prisma.group.findMany({
    where: { members: { some: { user: real } } },
    select: {
      createdAt: true,
      members: {
        where: { user: real },
        orderBy: { joinedAt: "asc" },
        select: {
          userId: true,
          joinedAt: true,
          user: { select: { createdAt: true } },
        },
      },
    },
  });
  return summarizeGroups(groups, daysAgo(30));
}

// Every group with a real member, newest first: what it's called, who's in
// it and whether it's planning anything. Not its chat link, which is for
// members only.
export async function getAdminGroups() {
  const groups = await prisma.group.findMany({
    where: { members: { some: { user: real } } },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      description: true,
      createdAt: true,
      updatedAt: true,
      planning: true,
      pickTitle: true,
      pickAuthor: true,
      meetsAt: true,
      members: {
        where: { user: real },
        orderBy: { joinedAt: "asc" },
        select: {
          joinedAt: true,
          user: {
            select: {
              id: true,
              firstname: true,
              surname: true,
              createdAt: true,
            },
          },
        },
      },
    },
  });
  // Each person's first group: the one that could have brought them
  const firstJoin = new Map<string, number>();
  for (const member of groups.flatMap((group) => group.members)) {
    const at = member.joinedAt.getTime();
    firstJoin.set(
      member.user.id,
      Math.min(at, firstJoin.get(member.user.id) ?? at),
    );
  }
  return groups.map((group) => ({
    id: group.id,
    name: group.name,
    description: group.description,
    createdAt: group.createdAt,
    // The last time anything happened: a change to it, or someone joining
    lastActive: new Date(
      Math.max(
        group.updatedAt.getTime(),
        ...group.members.map((member) => member.joinedAt.getTime()),
      ),
    ),
    planning: group.planning,
    pick: group.pickTitle
      ? { title: group.pickTitle, author: group.pickAuthor }
      : null,
    meetsAt: group.meetsAt,
    members: group.members.map((member, index) => ({
      id: member.user.id,
      name: `${member.user.firstname} ${member.user.surname}`.trim(),
      joinedAt: member.joinedAt,
      // The first member made it; anyone who signed up within the hour
      // before joining their first group came to Stacks for it
      started: index === 0,
      newToStacks:
        index > 0 &&
        member.joinedAt.getTime() === firstJoin.get(member.user.id) &&
        member.joinedAt.getTime() - member.user.createdAt.getTime() <
          60 * 60 * 1000,
    })),
  }));
}

interface GroupForStats {
  createdAt: Date;
  // Oldest first
  members: { userId: string; joinedAt: Date; user: { createdAt: Date } }[];
}

// The dashboard's group numbers, from the groups themselves
export function summarizeGroups(groups: GroupForStats[], monthAgo: Date) {
  const memberships = groups.flatMap((group) => group.members);
  // Everyone after the first in each group came in by its link
  const joined = groups.flatMap((group) => group.members.slice(1));
  const newToStacks = joined.filter(
    (member) =>
      member.joinedAt.getTime() - member.user.createdAt.getTime() <
      60 * 60 * 1000,
  );
  return {
    groups: groups.length,
    newGroups30: groups.filter((group) => group.createdAt >= monthAgo).length,
    people: new Set(memberships.map((member) => member.userId)).size,
    joinedByLink: joined.length,
    newToStacks: newToStacks.length,
    averageSize: groups.length
      ? Math.round((memberships.length / groups.length) * 10) / 10
      : 0,
  };
}

// Every real account with what they've been doing, newest first
export async function getAdminUsers() {
  const users = await prisma.user.findMany({
    where: real,
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      email: true,
      firstname: true,
      surname: true,
      isAdmin: true,
      testAccount: true,
      plan: true,
      createdAt: true,
      books: {
        select: { title: true, createdAt: true },
        orderBy: { createdAt: "desc" },
      },
      following: { select: { firstname: true, surname: true } },
      lendingHistory: {
        select: { borrowedAt: true },
        orderBy: { borrowedAt: "desc" },
        take: 1,
      },
      readerNotes: {
        select: { updatedAt: true },
        orderBy: { updatedAt: "desc" },
        take: 1,
      },
      _count: { select: { lendingHistory: true } },
    },
  });

  return users.map((user) => {
    // Last sign of life: joining, adding a book, borrowing, or a note
    const lastActive = [
      user.createdAt,
      user.books[0]?.createdAt,
      user.lendingHistory[0]?.borrowedAt,
      user.readerNotes[0]?.updatedAt,
    ]
      .filter((date): date is Date => Boolean(date))
      .reduce((latest, date) => (date > latest ? date : latest));
    return {
      id: user.id,
      email: user.email,
      firstname: user.firstname,
      surname: user.surname,
      name: `${user.firstname} ${user.surname}`,
      isAdmin: user.isAdmin,
      testAccount: user.testAccount,
      plus: user.plan === "plus",
      createdAt: user.createdAt,
      lastActive,
      bookCount: user.books.length,
      friendCount: user.following.length,
      borrowedCount: user._count.lendingHistory,
      bookTitles: user.books.slice(0, 12).map((book) => book.title),
      friendNames: user.following.map(
        (friend) => `${friend.firstname} ${friend.surname}`,
      ),
    };
  });
}

// Books that could use better details, and demo sandboxes to clear out
const missing = {
  cover: { cover: "" },
  description: { body: "" },
  subjects: { OR: [{ subjects: null }, { subjects: "" }] },
} satisfies Record<string, Prisma.BookWhereInput>;

// Books still missing a description or subjects, looked up again from
// scratch: Open Library may have them by now, and Google Books may when it
// doesn't. In the background, two at a time and patient with a slow Open
// Library, so one run gets through them all. How the latest run is going
// is kept here for the dashboard (one server, so memory will do).
export interface RefillRun {
  startedAt: Date;
  finishedAt: Date | null;
  total: number;
  done: number;
  descriptions: number;
  subjects: number;
}
let refillRun: RefillRun | null = null;

export function getRefillStatus() {
  return { run: refillRun, google: googleBooksStatus() };
}

export async function refillMissingDetails() {
  if (refillRun && !refillRun.finishedAt) return refillRun;
  const books = await prisma.book.findMany({
    where: { user: real, OR: [missing.description, missing.subjects] },
    select: { id: true, body: true, subjects: true },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  const before = new Map(books.map((book) => [book.id, book]));
  const run: RefillRun = {
    startedAt: new Date(),
    finishedAt: null,
    total: books.length,
    done: 0,
    descriptions: 0,
    subjects: 0,
  };
  refillRun = run;
  const afterEach = async (id: string) => {
    run.done += 1;
    const was = before.get(id);
    const now = await prisma.book.findUnique({
      where: { id },
      select: { body: true, subjects: true },
    });
    if (!was || !now) return;
    if (!was.body && now.body) run.descriptions += 1;
    if (!was.subjects && now.subjects) run.subjects += 1;
  };
  void fillInBooks([...before.keys()], 2, {
    fresh: true,
    timeoutMs: PATIENT_MS,
    afterEach,
  })
    .catch(() => undefined)
    .finally(() => {
      run.finishedAt = new Date();
    });
  return run;
}

export async function getDataQuality() {
  const [books, noCover, noDescription, noSubjects, sandboxes] =
    await Promise.all([
      prisma.book.findMany({
        where: { user: real, OR: Object.values(missing) },
        select: {
          id: true,
          title: true,
          cover: true,
          body: true,
          subjects: true,
          openLibraryKey: true,
          userId: true,
          user: { select: { firstname: true, surname: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 15,
      }),
      prisma.book.count({ where: { user: real, ...missing.cover } }),
      prisma.book.count({ where: { user: real, ...missing.description } }),
      prisma.book.count({ where: { user: real, ...missing.subjects } }),
      prisma.user.findMany({
        where: { demoGroup: { not: null } },
        select: { demoGroup: true, createdAt: true },
        distinct: ["demoGroup"],
      }),
    ]);

  return {
    books: books.map((book) => ({
      id: book.id,
      title: book.title,
      openLibraryKey: book.openLibraryKey,
      userId: book.userId,
      owner: `${book.user.firstname} ${book.user.surname}`,
      missing: [
        !book.cover && "cover",
        !book.body && "description",
        !book.subjects && "subjects",
      ].filter((field): field is string => Boolean(field)),
    })),
    noCover,
    noDescription,
    noSubjects,
    sandboxes: sandboxes.length,
    expiredSandboxes: sandboxes.filter(
      (sandbox) => sandbox.createdAt < daysAgo(1),
    ).length,
  };
}

// How far people get after signing up: a book on their shelf, a real
// shelf's worth, a friend, then a book changing hands. Each step counts
// everyone who's done it, out of the people who signed up in the window.
export async function getFunnel() {
  const people = await prisma.user.findMany({
    where: real,
    select: {
      createdAt: true,
      _count: {
        select: { books: true, following: true, lendingHistory: true },
      },
      // Any of their books ever lent out
      books: { where: { lendCount: { gt: 0 } }, select: { id: true }, take: 1 },
      // Kept after canceling, so this is anyone who ever paid
      stripeSubscriptionId: true,
    },
  });
  const steps = (since: Date | null) => {
    const cohort = since
      ? people.filter((person) => person.createdAt >= since)
      : people;
    const count = (test: (person: (typeof people)[number]) => boolean) =>
      cohort.filter(test).length;
    return [
      { label: "Signed up", count: cohort.length },
      { label: "Added a book", count: count((p) => p._count.books > 0) },
      { label: "Added 10 or more", count: count((p) => p._count.books >= 10) },
      { label: "Made a friend", count: count((p) => p._count.following > 0) },
      {
        label: "Lent or borrowed",
        count: count((p) => p._count.lendingHistory > 0 || p.books.length > 0),
      },
      {
        label: "Subscribed to Plus",
        count: count((p) => p.stripeSubscriptionId !== null),
      },
    ];
  };
  return { allTime: steps(null), last30: steps(daysAgo(30)) };
}

// Plus as a gift, for friends and early users
export function setPlan(userId: string, plus: boolean) {
  return prisma.user.update({
    where: { id: userId },
    data: { plan: plus ? "plus" : "free" },
  });
}

// Stacks Plus at a glance: who pays, what that comes to a month, and who's
// on their way out. Gifts count as Plus but not as revenue, and so do
// admins, who don't pay even with a subscription; amounts are before
// Stripe's fees and any tax.
export async function getRevenue() {
  const [subscribers, ended] = await Promise.all([
    prisma.user.findMany({
      where: { ...real, plan: "plus" },
      select: {
        id: true,
        firstname: true,
        surname: true,
        email: true,
        stripeSubscriptionId: true,
        subscriptionStatus: true,
        planInterval: true,
        planAmount: true,
        planStartedAt: true,
        planRenewsAt: true,
        planEndsAt: true,
        isAdmin: true,
      },
      orderBy: [{ planStartedAt: "desc" }, { createdAt: "desc" }],
    }),
    // Paid once, not any more
    prisma.user.count({
      where: { ...real, plan: "free", stripeSubscriptionId: { not: null } },
    }),
  ]);
  const paying = subscribers.filter(
    (user) => user.stripeSubscriptionId && !user.isAdmin,
  );
  const perMonth = (user: (typeof paying)[number]) =>
    (user.planAmount ?? 0) / (user.planInterval === "year" ? 12 : 1);
  return {
    paying: paying.length,
    monthly: paying.filter((user) => user.planInterval === "month").length,
    yearly: paying.filter((user) => user.planInterval === "year").length,
    gifted: subscribers.length - paying.length,
    // Monthly recurring revenue, in cents
    mrr: Math.round(paying.reduce((sum, user) => sum + perMonth(user), 0)),
    canceling: paying.filter((user) => user.planEndsAt).length,
    pastDue: paying.filter((user) => user.subscriptionStatus === "past_due")
      .length,
    ended,
    subscribers: subscribers.map((user) => ({
      id: user.id,
      name: `${user.firstname} ${user.surname}`,
      email: user.email,
      gift: !user.stripeSubscriptionId || user.isAdmin,
      interval: user.planInterval,
      amount: user.planAmount,
      startedAt: user.planStartedAt,
      renewsAt: user.planRenewsAt,
      endsAt: user.planEndsAt,
      pastDue: user.subscriptionStatus === "past_due",
    })),
  };
}

// Free shelves filling up: where the next Plus subscribers come from. A
// shelf is one person's, or a household's shared between them, and its
// limit is its own (100, or 200 shared); one on Plus, paid or gifted, has
// none. Closest to the limit first.

export async function getNearLimit() {
  const people = await prisma.user.findMany({
    where: real,
    select: {
      id: true,
      firstname: true,
      surname: true,
      email: true,
      plan: true,
      householdId: true,
      _count: { select: { books: true } },
    },
    orderBy: { createdAt: "asc" },
  });
  const shelves = new Map<string, typeof people>();
  for (const person of people) {
    const key = person.householdId ?? person.id;
    shelves.set(key, [...(shelves.get(key) ?? []), person]);
  }
  const near = [...shelves.values()]
    .filter((members) => members.every((member) => member.plan !== "plus"))
    .map((members) => {
      const limit = freeBookLimit(members.length > 1);
      const books = members.reduce(
        (sum, member) => sum + member._count.books,
        0,
      );
      return {
        id: members[0].id,
        names: members.map((member) => `${member.firstname} ${member.surname}`),
        email: members[0].email,
        books,
        limit,
      };
    })
    .filter((shelf) => shelf.books >= shelf.limit * NEAR_LIMIT_SHARE)
    .sort((a, b) => b.books / b.limit - a.books / a.limit);
  return {
    count: near.length,
    atLimit: near.filter((shelf) => shelf.books >= shelf.limit).length,
    shelves: near.slice(0, 10),
  };
}

// Lets the admins know someone new joined: one email each, with the new
// total. Demo accounts never get here, and demo admins aren't written to.
export async function notifyAdminsOfSignup(
  newUser: { id: string; firstname: string; surname: string; email: string },
  {
    invitedBy = null,
    lentBy = null,
    send = sendNewSignupEmail,
  }: {
    invitedBy?: string | null;
    lentBy?: string | null;
    send?: (
      message: Parameters<typeof sendNewSignupEmail>[0],
    ) => Promise<unknown>;
  } = {},
) {
  const [admins, total] = await Promise.all([
    prisma.user.findMany({
      where: {
        isAdmin: true,
        ...real,
        adminSignupEmails: "each",
        id: { not: newUser.id },
      },
      select: { email: true },
    }),
    prisma.user.count({ where: real }),
  ]);
  const name = `${newUser.firstname} ${newUser.surname}`;
  // One admin's failed email shouldn't stop the others
  await Promise.all(
    admins.map((admin) =>
      send({
        toEmail: admin.email,
        name,
        email: newUser.email,
        invitedBy,
        lentBy,
        total,
      }).catch(() => null),
    ),
  );
  return admins.length;
}

// How each admin hears about sign-ups: one email "each" time, one "daily"
// summary, or "off". Feedback emails are a plain on or off.
export const SIGNUP_EMAIL_CHOICES = ["each", "daily", "off"] as const;
export type SignupEmailChoice = (typeof SIGNUP_EMAIL_CHOICES)[number];

export const isSignupEmailChoice = (
  value: unknown,
): value is SignupEmailChoice =>
  typeof value === "string" &&
  (SIGNUP_EMAIL_CHOICES as readonly string[]).includes(value);

export async function getAdminEmailChoices(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { adminSignupEmails: true, adminFeedbackEmails: true },
  });
  return {
    signups: isSignupEmailChoice(user.adminSignupEmails)
      ? user.adminSignupEmails
      : "each",
    feedback: user.adminFeedbackEmails,
  };
}

export function setAdminEmailChoices(
  userId: string,
  choices: { signups?: SignupEmailChoice; feedback?: boolean },
) {
  return prisma.user.update({
    where: { id: userId },
    data: {
      adminSignupEmails: choices.signups,
      adminFeedbackEmails: choices.feedback,
    },
  });
}

// The daily summary for admins who chose it: everyone who joined in the
// day before `now`. Nothing is sent on a day with no sign-ups.
export async function sendDailySignupSummaries({
  now = new Date(),
  send = sendSignupSummaryEmail,
}: {
  now?: Date;
  send?: (
    message: Parameters<typeof sendSignupSummaryEmail>[0],
  ) => Promise<unknown>;
} = {}) {
  const since = new Date(now.getTime() - DAY);
  const [admins, signups, total] = await Promise.all([
    prisma.user.findMany({
      where: { isAdmin: true, ...real, adminSignupEmails: "daily" },
      select: { email: true },
    }),
    prisma.user.findMany({
      where: { ...real, createdAt: { gte: since, lt: now } },
      select: { firstname: true, surname: true, email: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.user.count({ where: real }),
  ]);
  if (signups.length === 0 || admins.length === 0)
    return { sent: 0, signups: signups.length };
  const people = signups.map((person) => ({
    name: `${person.firstname} ${person.surname}`,
    email: person.email,
  }));
  await Promise.all(
    admins.map((admin) =>
      send({ toEmail: admin.email, signups: people, total }).catch(() => null),
    ),
  );
  return { sent: admins.length, signups: signups.length };
}

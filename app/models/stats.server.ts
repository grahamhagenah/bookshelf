import { prisma } from "~/db.server";
import type { User } from "~/generated/prisma/client";
import { shelfIds } from "~/models/household.server";

// Numbers about your shelf and your lending. A few headline ones for
// everyone; the rest, with their charts, on Stacks Plus.
// "Your shelf" is the shelf you see on My shelf: yours, and your
// housemates' when you share one. Borrowing is yours alone.

const DAY = 24 * 60 * 60 * 1000;

// Loans of books on the shelf, and loans to this person
const lentFrom = (shelf: string[]) => ({ book: { userId: { in: shelf } } });

export async function getHeadlineStats(userId: User["id"]) {
  const shelf = await shelfIds(userId);
  const [books, pages, lent, borrowed] = await Promise.all([
    prisma.book.count({ where: { userId: { in: shelf } } }),
    prisma.book.aggregate({ where: { userId: { in: shelf } }, _sum: { pageCount: true } }),
    prisma.lendingHistory.count({ where: lentFrom(shelf) }),
    prisma.lendingHistory.count({ where: { borrowerId: userId } }),
  ]);
  return { books, pages: pages._sum.pageCount ?? 0, lent, borrowed };
}

export type HeadlineStats = Awaited<ReturnType<typeof getHeadlineStats>>;

// The year in a publication date as Open Library gives it: "1965",
// "March 3, 2005", "c1999"
export function yearOf(datePublished: string | null) {
  const years = datePublished?.match(/(?<!\d)(1[0-9]|20)\d\d(?!\d)/g);
  return years ? Number(years[years.length - 1]) : null;
}

// The most common values, most first, then by name; only those seen at
// least `min` times, since a top list of ones says nothing
export function topCounts(values: string[], limit: number, min = 2) {
  const counts = new Map<string, { name: string; count: number }>();
  for (const value of values) {
    const name = value.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    const entry = counts.get(key);
    if (entry) entry.count += 1;
    else counts.set(key, { name, count: 1 });
  }
  return [...counts.values()]
    .filter((entry) => entry.count >= min)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit);
}

// "2026-03" for a date, in UTC so the server's zone doesn't move it
const monthKey = (date: Date) => date.toISOString().slice(0, 7);

// The last twelve months, oldest first, ending with this one
export function lastTwelveMonths(now: Date) {
  return Array.from({ length: 12 }, (_, index) => {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + index, 1));
    return monthKey(date);
  });
}

const fullName = (person: { firstname: string; surname: string }) =>
  `${person.firstname} ${person.surname}`.trim();

export async function getShelfStats(userId: User["id"], now = new Date()) {
  const shelf = await shelfIds(userId);
  const [books, lentLoans, borrowedLoans, outNow] = await Promise.all([
    prisma.book.findMany({
      where: { userId: { in: shelf } },
      select: {
        id: true,
        title: true,
        author: true,
        pageCount: true,
        subjects: true,
        datePublished: true,
        readAt: true,
        createdAt: true,
      },
    }),
    prisma.lendingHistory.findMany({
      where: lentFrom(shelf),
      select: {
        borrowedAt: true,
        returnedAt: true,
        dueDate: true,
        book: { select: { id: true, title: true, author: true } },
        borrower: { select: { id: true, firstname: true, surname: true } },
      },
    }),
    prisma.lendingHistory.findMany({
      where: { borrowerId: userId },
      select: {
        borrowedAt: true,
        book: { select: { user: { select: { id: true, firstname: true, surname: true } } } },
      },
    }),
    prisma.book.count({ where: { userId: { in: shelf }, borrowerId: { not: null } } }),
  ]);

  // The shelf
  const months = lastTwelveMonths(now);
  const added = new Map(months.map((month) => [month, 0]));
  for (const book of books) {
    const month = monthKey(book.createdAt);
    if (added.has(month)) added.set(month, (added.get(month) ?? 0) + 1);
  }

  const dated = books
    .map((book) => ({ book, year: yearOf(book.datePublished) }))
    .filter((entry): entry is { book: (typeof books)[number]; year: number } =>
      entry.year !== null && entry.year <= now.getUTCFullYear(),
    );
  const decadeCounts = new Map<number, number>();
  for (const { year } of dated) {
    const decade = Math.floor(year / 10) * 10;
    decadeCounts.set(decade, (decadeCounts.get(decade) ?? 0) + 1);
  }
  // Every decade from the first to the last, so the gaps show; at most
  // the last fifteen, with anything older folded into the first
  const decadeKeys = [...decadeCounts.keys()].sort((a, b) => a - b);
  let decades: { decade: number; count: number; orEarlier?: boolean }[] = [];
  if (decadeKeys.length) {
    const last = decadeKeys[decadeKeys.length - 1];
    const first = Math.max(decadeKeys[0], last - 140);
    for (let decade = first; decade <= last; decade += 10) {
      decades.push({ decade, count: decadeCounts.get(decade) ?? 0 });
    }
    if (decadeKeys[0] < first) {
      const older = decadeKeys
        .filter((decade) => decade < first)
        .reduce((sum, decade) => sum + (decadeCounts.get(decade) ?? 0), 0);
      decades[0] = { decade: first, count: decades[0].count + older, orEarlier: true };
    }
  } else {
    decades = [];
  }

  const oldest = dated.reduce<(typeof dated)[number] | null>(
    (best, entry) => (!best || entry.year < best.year ? entry : best),
    null,
  );
  const withPages = books.filter((book) => (book.pageCount ?? 0) > 0);
  const longest = withPages.reduce<(typeof books)[number] | null>(
    (best, book) => (!best || (book.pageCount ?? 0) > (best.pageCount ?? 0) ? book : best),
    null,
  );
  const unread = books.filter((book) => !book.readAt);

  // Lending
  const yearStart = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  const returned = lentLoans.filter((loan) => loan.returnedAt);
  const loanDays = returned.map(
    (loan) => ((loan.returnedAt as Date).getTime() - loan.borrowedAt.getTime()) / DAY,
  );
  const withDue = returned.filter((loan) => loan.dueDate);
  const onTime = withDue.filter((loan) => (loan.returnedAt as Date) <= (loan.dueDate as Date));

  const mostLentCounts = new Map<string, { id: string; title: string; author: string; count: number }>();
  for (const loan of lentLoans) {
    const entry = mostLentCounts.get(loan.book.id);
    if (entry) entry.count += 1;
    else mostLentCounts.set(loan.book.id, { ...loan.book, count: 1 });
  }
  const people = <T extends { id: string; firstname: string; surname: string }>(list: T[]) => {
    const counts = new Map<string, { id: string; name: string; count: number }>();
    for (const person of list) {
      const entry = counts.get(person.id);
      if (entry) entry.count += 1;
      else counts.set(person.id, { id: person.id, name: fullName(person), count: 1 });
    }
    return [...counts.values()]
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, 5);
  };

  return {
    shelf: {
      books: books.length,
      pages: withPages.reduce((sum, book) => sum + (book.pageCount ?? 0), 0),
      // How many books the page total comes from
      booksWithPages: withPages.length,
      addedByMonth: months.map((month) => ({ month, count: added.get(month) ?? 0 })),
      topAuthors: topCounts(books.map((book) => book.author), 5),
      topSubjects: topCounts(
        books.flatMap((book) => book.subjects?.split(",") ?? []),
        6,
      ),
      decades,
      oldest: oldest ? { id: oldest.book.id, title: oldest.book.title, year: oldest.year } : null,
      longest: longest
        ? { id: longest.id, title: longest.title, pages: longest.pageCount ?? 0 }
        : null,
      unread: {
        books: unread.length,
        pages: unread.reduce((sum, book) => sum + (book.pageCount ?? 0), 0),
      },
      read: books.length - unread.length,
    },
    lending: {
      lent: lentLoans.length,
      lentThisYear: lentLoans.filter((loan) => loan.borrowedAt >= yearStart).length,
      outNow,
      borrowed: borrowedLoans.length,
      borrowedThisYear: borrowedLoans.filter((loan) => loan.borrowedAt >= yearStart).length,
      // Whole days, from loans that have come back
      averageLoanDays: loanDays.length
        ? Math.round(loanDays.reduce((sum, days) => sum + days, 0) / loanDays.length)
        : null,
      // A share of the returned loans that had a due date
      onTimeShare: withDue.length ? onTime.length / withDue.length : null,
      mostLent: [...mostLentCounts.values()]
        .sort((a, b) => b.count - a.count || a.title.localeCompare(b.title))
        .slice(0, 5),
      topBorrowers: people(lentLoans.map((loan) => loan.borrower)),
      topLenders: people(borrowedLoans.map((loan) => loan.book.user)),
    },
  };
}

export type ShelfStats = Awaited<ReturnType<typeof getShelfStats>>;

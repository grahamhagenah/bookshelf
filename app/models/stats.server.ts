import { prisma } from "~/db.server";
import type { User } from "~/generated/prisma/client";
import { readAtFor } from "~/models/book.server";
import { shelfIds } from "~/models/household.server";
import { getWantToRead } from "~/models/wish.server";
import { cleanSubjects } from "~/utils";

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

// The shelf as one stack of books: the pages it comes to, with books that
// don't say counted as an average one, and the thickest to draw it with
export async function getStack(userId: User["id"]) {
  const books = await prisma.book.findMany({
    where: { userId: { in: await shelfIds(userId) } },
    select: { id: true, title: true, pageCount: true },
  });
  const known = books
    .map((book) => ({ id: book.id, title: book.title, pages: book.pageCount ?? 0 }))
    .filter((book) => book.pages > 0)
    .sort((a, b) => b.pages - a.pages || a.title.localeCompare(b.title));
  // Too few to guess from
  if (known.length < 3) return null;
  const pages = known.reduce((sum, book) => sum + book.pages, 0);
  return {
    books: books.length,
    pages: Math.round((pages / known.length) * books.length),
    thickest: known.slice(0, 8),
  };
}

export type Stack = NonNullable<Awaited<ReturnType<typeof getStack>>>;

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
        cover: true,
        pageCount: true,
        subjects: true,
        datePublished: true,
        userId: true,
        readAt: true,
        // Read is each person's own mark, kept on their reader note
        readerNotes: { where: { userId }, select: { userId: true, readAt: true } },
        createdAt: true,
      },
    }),
    prisma.lendingHistory.findMany({
      where: lentFrom(shelf),
      select: {
        borrowedAt: true,
        returnedAt: true,
        dueDate: true,
        book: { select: { id: true, title: true, author: true, cover: true } },
        borrower: { select: { id: true, firstname: true, surname: true, profileEmoji: true } },
      },
    }),
    prisma.lendingHistory.findMany({
      where: { borrowerId: userId },
      select: {
        borrowedAt: true,
        book: { select: { user: { select: { id: true, firstname: true, surname: true, profileEmoji: true } } } },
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
  const unread = books.filter((book) => !readAtFor(userId, book));

  // Lending
  const yearStart = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  const returned = lentLoans.filter((loan) => loan.returnedAt);
  const loanDays = returned.map(
    (loan) => ((loan.returnedAt as Date).getTime() - loan.borrowedAt.getTime()) / DAY,
  );
  const withDue = returned.filter((loan) => loan.dueDate);
  const onTime = withDue.filter((loan) => (loan.returnedAt as Date) <= (loan.dueDate as Date));

  const mostLentCounts = new Map<string, { id: string; title: string; author: string; cover: string; count: number }>();
  for (const loan of lentLoans) {
    const entry = mostLentCounts.get(loan.book.id);
    if (entry) entry.count += 1;
    else mostLentCounts.set(loan.book.id, { ...loan.book, count: 1 });
  }
  const people = <T extends { id: string; firstname: string; surname: string; profileEmoji: string | null }>(
    list: T[],
  ) => {
    const counts = new Map<string, Omit<T, "profileEmoji"> & { icon: string | null; name: string; count: number }>();
    for (const person of list) {
      const entry = counts.get(person.id);
      if (entry) entry.count += 1;
      else {
        const { profileEmoji: icon, ...who } = person;
        counts.set(person.id, { ...who, icon, name: fullName(person), count: 1 });
      }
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
        books.flatMap((book) => cleanSubjects(book.subjects)),
        6,
      ),
      decades,
      oldest: oldest
        ? {
            id: oldest.book.id,
            title: oldest.book.title,
            author: oldest.book.author,
            cover: oldest.book.cover,
            year: oldest.year,
          }
        : null,
      // Half the shelf came out that year or later; too few say nothing
      halfSince:
        dated.length >= 5
          ? dated.map((entry) => entry.year).sort((a, b) => b - a)[Math.ceil(dated.length / 2) - 1]
          : null,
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

// Every book this person has marked read, wherever it was: their own
// copies, ones they borrowed, and ones read elsewhere ("Also read"), each
// once, with the date they finished it
export async function getReadings(userId: User["id"]) {
  const bookFields = {
    id: true,
    title: true,
    author: true,
    cover: true,
    pageCount: true,
    subjects: true,
    openLibraryKey: true,
  } as const;
  const [notes, ownMarks, elsewhere] = await Promise.all([
    prisma.readerNote.findMany({
      where: { userId, readAt: { not: null } },
      select: { readAt: true, book: { select: bookFields } },
    }),
    // A copy's own read date, from before marks moved to reader notes, for
    // whoever added it
    prisma.book.findMany({
      where: { userId, readAt: { not: null }, readerNotes: { none: { userId, readAt: { not: null } } } },
      select: { ...bookFields, readAt: true },
    }),
    prisma.workNote.findMany({
      where: { userId, readAt: { not: null } },
      select: { workKey: true, title: true, author: true, cover: true, readAt: true },
    }),
  ]);
  const books = [
    ...notes.map((note) => ({ ...note.book, readAt: note.readAt as Date })),
    ...ownMarks.map((book) => ({ ...book, readAt: book.readAt as Date })),
  ];
  const onShelves = new Set(books.map((book) => book.openLibraryKey).filter(Boolean));
  const others = elsewhere.filter((note) => !onShelves.has(note.workKey));
  // Pages and subjects for books read elsewhere, from the catalog
  const catalog = new Map(
    (
      await prisma.catalogBook.findMany({
        where: { key: { in: others.map((note) => note.workKey) } },
        select: { key: true, pages: true, subjects: true },
      })
    ).map((entry) => [entry.key, entry]),
  );
  return [
    ...books.map((book) => ({
      key: book.id,
      bookId: book.id as string | null,
      title: book.title,
      author: book.author,
      cover: book.cover as string | null,
      pages: book.pageCount ?? null,
      subjects: book.subjects,
      readAt: book.readAt,
    })),
    ...others.map((note) => ({
      key: note.workKey,
      bookId: null,
      title: note.title,
      author: note.author,
      cover: note.cover as string | null,
      pages: catalog.get(note.workKey)?.pages ?? null,
      subjects: catalog.get(note.workKey)?.subjects ?? null,
      readAt: note.readAt as Date,
    })),
  ].sort((a, b) => a.readAt.getTime() - b.readAt.getTime());
}

type Reading = Awaited<ReturnType<typeof getReadings>>[number];

const sumPages = (readings: Reading[]) => readings.reduce((sum, reading) => sum + (reading.pages ?? 0), 0);
const inYear = (readings: Reading[], year: number) =>
  readings.filter((reading) => reading.readAt.getUTCFullYear() === year);

export async function getReadingStats(userId: User["id"], now = new Date()) {
  const year = now.getUTCFullYear();
  // The want-to-read list as its own page has it, copies at friends'
  // (and group-mates') included
  const [readings, wanted] = await Promise.all([getReadings(userId), getWantToRead(userId)]);
  const thisYear = inYear(readings, year);

  // Books read each year, from the first year with one, at most ten
  const firstYear = readings.length ? Math.max(readings[0].readAt.getUTCFullYear(), year - 9) : year;
  const byYear = [];
  for (let each = firstYear; each <= year; each += 1) {
    byYear.push({ year: each, count: inYear(readings, each).length });
  }

  return {
    year,
    readThisYear: thisYear.length,
    pagesThisYear: sumPages(thisYear),
    readAllTime: readings.length,
    // The pace lately, for how long the unread ones might take
    readLastTwelveMonths: readings.filter(
      (reading) => reading.readAt.getTime() > now.getTime() - 365 * DAY && reading.readAt <= now,
    ).length,
    // The latest few read this year, newest first, for the way into the
    // year in review
    recent: thisYear
      .filter((reading) => reading.cover)
      .slice(-4)
      .reverse()
      .map((reading) => ({ key: reading.key, title: reading.title, author: reading.author, cover: reading.cover })),
    // Jan to Dec of this year
    byMonth: Array.from({ length: 12 }, (_, month) => ({
      month: `${year}-${String(month + 1).padStart(2, "0")}`,
      count: thisYear.filter((reading) => reading.readAt.getUTCMonth() === month).length,
      // First finished first, to draw the month with
      books: thisYear
        .filter((reading) => reading.readAt.getUTCMonth() === month)
        .map(({ key, bookId, title, author, cover }) => ({ key, bookId, title, author, cover })),
    })),
    byYear,
    topAuthors: topCounts(readings.map((reading) => reading.author), 5),
    wantToRead: {
      books: wanted.length,
      atFriends: wanted.filter((want) => want.copies.length > 0).length,
    },
  };
}

export type ReadingStats = Awaited<ReturnType<typeof getReadingStats>>;

// The years with anything to look back on: a book read, added or lent
export async function getReviewYears(userId: User["id"], now = new Date()) {
  const [readings, firstBook] = await Promise.all([
    getReadings(userId),
    prisma.book.findFirst({ where: { userId }, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
  ]);
  const years = new Set(readings.map((reading) => reading.readAt.getUTCFullYear()));
  const since = firstBook?.createdAt.getUTCFullYear() ?? now.getUTCFullYear();
  for (let year = since; year <= now.getUTCFullYear(); year += 1) years.add(year);
  return [...years].filter((year) => year <= now.getUTCFullYear()).sort((a, b) => b - a);
}

// One year, looked back on: what was read, added and lent
export async function getYearInReview(userId: User["id"], year: number) {
  const start = new Date(Date.UTC(year, 0, 1));
  const end = new Date(Date.UTC(year + 1, 0, 1));
  const shelf = await shelfIds(userId);
  const [readings, added, lent, borrowed] = await Promise.all([
    getReadings(userId),
    prisma.book.count({ where: { userId: { in: shelf }, createdAt: { gte: start, lt: end } } }),
    prisma.lendingHistory.findMany({
      where: { ...lentFrom(shelf), borrowedAt: { gte: start, lt: end } },
      select: {
        book: { select: { id: true, title: true } },
        borrower: { select: { id: true, firstname: true, surname: true } },
      },
    }),
    prisma.lendingHistory.count({ where: { borrowerId: userId, borrowedAt: { gte: start, lt: end } } }),
  ]);
  const read = inYear(readings, year);
  const months = Array.from({ length: 12 }, (_, month) => ({
    month: `${year}-${String(month + 1).padStart(2, "0")}`,
    count: read.filter((reading) => reading.readAt.getUTCMonth() === month).length,
  }));
  const busiest = months.reduce((best, month) => (month.count > best.count ? month : best), months[0]);
  const longest = read.reduce<Reading | null>(
    (best, reading) => ((reading.pages ?? 0) > (best?.pages ?? 0) ? reading : best),
    null,
  );
  const top = <T extends { id: string }>(list: T[], name: (item: T) => string) => {
    const counts = new Map<string, { id: string; name: string; count: number }>();
    for (const item of list) {
      const entry = counts.get(item.id);
      if (entry) entry.count += 1;
      else counts.set(item.id, { id: item.id, name: name(item), count: 1 });
    }
    return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))[0] ?? null;
  };
  const shown = (reading: Reading) => ({
    key: reading.key,
    bookId: reading.bookId,
    title: reading.title,
    author: reading.author,
    cover: reading.cover,
  });

  return {
    year,
    read: {
      books: read.length,
      pages: sumPages(read),
      months,
      busiestMonth: busiest.count ? busiest : null,
      longest: longest?.pages ? { ...shown(longest), pages: longest.pages } : null,
      topSubjects: topCounts(read.flatMap((reading) => reading.subjects?.split(",") ?? []), 5),
      topAuthor: topCounts(read.map((reading) => reading.author), 1)[0] ?? null,
      first: read[0] ? shown(read[0]) : null,
      last: read.length > 1 ? shown(read[read.length - 1]) : null,
      // Every book read, in the order they were finished
      all: read.map(shown),
    },
    added,
    lending: {
      lent: lent.length,
      borrowed,
      // How many different people borrowed from you
      friends: new Set(lent.map((loan) => loan.borrower.id)).size,
      mostLent: top(lent.map((loan) => loan.book), (book) => book.title),
      topBorrower: top(lent.map((loan) => loan.borrower), fullName),
    },
  };
}

export type YearInReview = Awaited<ReturnType<typeof getYearInReview>>;

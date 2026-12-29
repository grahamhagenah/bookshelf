// @vitest-environment node
import { makeBook, makeUser, prisma } from "../../test/db";

import { setRead } from "./book.server";
import { createHouseholdInvite, joinHousehold } from "./household.server";
import {
  getHeadlineStats,
  getStack,
  getReadingStats,
  getReadings,
  getShelfStats,
  getYearInReview,
  lastTwelveMonths,
  topCounts,
  yearOf,
} from "./stats.server";

const now = new Date("2026-06-15T12:00:00Z");
const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

async function book(userId: string, data: Parameters<typeof prisma.book.update>[0]["data"]) {
  const made = await makeBook(userId);
  return prisma.book.update({ where: { id: made.id }, data });
}

test("finds the year in Open Library's dates", () => {
  expect(yearOf("1965")).toBe(1965);
  expect(yearOf("March 3, 2005")).toBe(2005);
  expect(yearOf("c1999")).toBe(1999);
  expect(yearOf("unknown")).toBeNull();
  expect(yearOf(null)).toBeNull();
});

test("top lists count case-insensitively and leave out ones", () => {
  expect(topCounts(["Fantasy", "fantasy", " History", "History", "Poetry"], 5)).toEqual([
    { name: "Fantasy", count: 2 },
    { name: "History", count: 2 },
  ]);
});

test("the last twelve months end with this one", () => {
  const months = lastTwelveMonths(now);
  expect(months).toHaveLength(12);
  expect(months[0]).toBe("2025-07");
  expect(months[11]).toBe("2026-06");
});

test("the shelf's numbers include a housemate's books", async () => {
  const me = await makeUser("Me");
  const housemate = await makeUser("Housemate");
  await joinHousehold(housemate.id, await createHouseholdInvite(me.id));

  await book(me.id, { author: "Ursula K. Le Guin", pageCount: 300, datePublished: "1969", subjects: "Fantasy, Anthropology", createdAt: daysAgo(10), readAt: daysAgo(5) });
  await book(me.id, { author: "Ursula K. Le Guin", pageCount: 200, datePublished: "March 1974", subjects: "Fantasy", createdAt: daysAgo(40) });
  await book(housemate.id, { title: "Middlemarch", author: "George Eliot", pageCount: 900, datePublished: "1871", createdAt: daysAgo(500) });

  const { shelf } = await getShelfStats(me.id, now);
  expect(shelf.books).toBe(3);
  expect(shelf.pages).toBe(1400);
  expect(shelf.topAuthors).toEqual([{ name: "Ursula K. Le Guin", count: 2 }]);
  expect(shelf.topSubjects).toEqual([{ name: "Fantasy", count: 2 }]);
  expect(shelf.oldest).toMatchObject({ title: "Middlemarch", year: 1871 });
  expect(shelf.longest).toMatchObject({ title: "Middlemarch", pages: 900 });
  expect(shelf.unread).toEqual({ books: 2, pages: 1100 });
  // Two this year, in their months; the one from last year is outside
  expect(shelf.addedByMonth.reduce((sum, month) => sum + month.count, 0)).toBe(2);
  expect(shelf.addedByMonth.at(-1)).toEqual({ month: "2026-06", count: 1 });
  // From the 1870s to the 1970s, gaps included, at most fifteen
  expect(shelf.decades[0]).toEqual({ decade: 1870, count: 1 });
  expect(shelf.decades.at(-1)).toEqual({ decade: 1970, count: 1 });
  expect(shelf.decades).toHaveLength(11);

  expect(await getHeadlineStats(housemate.id)).toEqual({ books: 3, pages: 1400, lent: 0, borrowed: 0 });
});

test("lending: who borrows, how long, and back on time", async () => {
  const me = await makeUser("Me");
  const ana = await makeUser("Ana");
  const ben = await makeUser("Ben");
  const dune = await book(me.id, { title: "Dune" });
  const emma = await book(me.id, { title: "Emma" });
  const theirs = await makeBook(ana.id, "Beloved");

  await prisma.lendingHistory.createMany({
    data: [
      // Back in 10 days, on time
      { bookId: dune.id, borrowerId: ana.id, borrowedAt: daysAgo(100), returnedAt: daysAgo(90), dueDate: daysAgo(86) },
      // Back in 30 days, late; last year
      { bookId: dune.id, borrowerId: ana.id, borrowedAt: daysAgo(200), returnedAt: daysAgo(170), dueDate: daysAgo(186) },
      { bookId: emma.id, borrowerId: ben.id, borrowedAt: daysAgo(3) },
      { bookId: theirs.id, borrowerId: me.id, borrowedAt: daysAgo(20), returnedAt: daysAgo(2) },
    ],
  });
  await prisma.book.update({ where: { id: emma.id }, data: { borrowerId: ben.id, borrowedAt: daysAgo(3) } });

  const { lending } = await getShelfStats(me.id, now);
  expect(lending).toMatchObject({
    lent: 3,
    lentThisYear: 2,
    outNow: 1,
    borrowed: 1,
    borrowedThisYear: 1,
    averageLoanDays: 20,
    onTimeShare: 0.5,
  });
  expect(lending.mostLent.map((entry) => [entry.title, entry.count])).toEqual([["Dune", 2], ["Emma", 1]]);
  expect(lending.topBorrowers.map((entry) => [entry.name, entry.count])).toEqual([["Ana Reader", 2], ["Ben Reader", 1]]);
  expect(lending.topLenders.map((entry) => [entry.name, entry.count])).toEqual([["Ana Reader", 1]]);
  expect(await getHeadlineStats(me.id)).toMatchObject({ lent: 3, borrowed: 1 });
});

test("readings: own marks, borrowed books and books read elsewhere, each once", async () => {
  const me = await makeUser("Me");
  const ana = await makeUser("Ana");
  const mine = await book(me.id, { title: "Mine", pageCount: 100, openLibraryKey: "/works/OL1W" });
  const old = await book(me.id, { title: "Old mark", pageCount: 50, readAt: new Date("2025-03-01") });
  const theirs = await book(ana.id, { title: "Borrowed", pageCount: 300, author: "Toni Morrison" });
  await prisma.readerNote.create({ data: { bookId: mine.id, userId: me.id, readAt: new Date("2026-02-10") } });
  await prisma.readerNote.create({ data: { bookId: theirs.id, userId: me.id, readAt: new Date("2026-04-02") } });
  await prisma.workNote.createMany({
    data: [
      // Also on my shelf: counted once
      { userId: me.id, workKey: "/works/OL1W", title: "Mine", author: "Someone", cover: "", readAt: new Date("2026-02-10") },
      { userId: me.id, workKey: "/works/OL2W", title: "Elsewhere", author: "Toni Morrison", cover: "", readAt: new Date("2026-04-20") },
    ],
  });
  // A heart without a read date leaves the old mark standing
  await prisma.readerNote.create({ data: { bookId: old.id, userId: me.id, loved: true } });

  const readings = await getReadings(me.id);
  expect(readings.map((reading) => reading.title)).toEqual(["Old mark", "Mine", "Borrowed", "Elsewhere"]);

  const stats = await getReadingStats(me.id, now);
  expect(stats).toMatchObject({ year: 2026, readThisYear: 3, pagesThisYear: 400, readAllTime: 4 });
  expect(stats.byMonth[1]).toMatchObject({ month: "2026-02", count: 1, books: [{ title: "Mine" }] });
  expect(stats.byMonth[3]).toMatchObject({ month: "2026-04", count: 2 });
  expect(stats.byMonth[3].books).toHaveLength(2);
  expect(stats.byYear).toEqual([{ year: 2025, count: 1 }, { year: 2026, count: 3 }]);
  expect(stats.topAuthors).toEqual([
    { name: "Someone", count: 2 },
    { name: "Toni Morrison", count: 2 },
  ]);

  // Unmarking takes it off
  await setRead(theirs.id, me.id, false);
  expect((await getReadingStats(me.id, now)).readThisYear).toBe(2);
});

test("want-to-read books a friend owns", async () => {
  const me = await makeUser("Me");
  const ana = await makeUser("Ana");
  await prisma.user.update({ where: { id: me.id }, data: { following: { connect: { id: ana.id } } } });
  await book(ana.id, { openLibraryKey: "/works/OL9W" });
  await prisma.wantToRead.createMany({
    data: [
      { userId: me.id, title: "Theirs", author: "A", cover: "", openLibraryKey: "/works/OL9W" },
      { userId: me.id, title: "Nobody's", author: "B", cover: "", openLibraryKey: "/works/OL8W" },
    ],
  });
  expect((await getReadingStats(me.id, now)).wantToRead).toEqual({ books: 2, atFriends: 1 });
});

test("the year in review", async () => {
  const me = await makeUser("Me");
  const ana = await makeUser("Ana");
  const short = await book(me.id, { title: "Short", pageCount: 120, subjects: "Poetry", createdAt: new Date("2025-01-05") });
  const long = await book(me.id, { title: "Long", pageCount: 900, subjects: "Poetry, History", createdAt: new Date("2025-06-05") });
  await book(me.id, { title: "Last year's", createdAt: new Date("2024-06-05") });
  await prisma.readerNote.createMany({
    data: [
      { bookId: short.id, userId: me.id, readAt: new Date("2025-03-01") },
      { bookId: long.id, userId: me.id, readAt: new Date("2025-03-20") },
    ],
  });
  await prisma.lendingHistory.createMany({
    data: [
      { bookId: long.id, borrowerId: ana.id, borrowedAt: new Date("2025-05-01"), returnedAt: new Date("2025-05-20") },
      { bookId: long.id, borrowerId: ana.id, borrowedAt: new Date("2025-08-01") },
      { bookId: short.id, borrowerId: ana.id, borrowedAt: new Date("2024-08-01") },
    ],
  });

  const review = await getYearInReview(me.id, 2025);
  expect(review.added).toBe(2);
  expect(review.read).toMatchObject({
    books: 2,
    pages: 1020,
    busiestMonth: { month: "2025-03", count: 2 },
    longest: { title: "Long", pages: 900 },
    topSubjects: [{ name: "Poetry", count: 2 }],
    first: { title: "Short" },
    last: { title: "Long" },
  });
  expect(review.lending).toMatchObject({
    lent: 2,
    borrowed: 0,
    friends: 1,
    mostLent: { name: "Long", count: 2 },
    topBorrower: { name: "Ana Reader", count: 2 },
  });
});

test("the shelf as one stack, books without pages counted as average ones", async () => {
  const me = await makeUser("Me");
  await book(me.id, { title: "Thin", pageCount: 100 });
  await book(me.id, { title: "Thick", pageCount: 900 });
  // Two aren't enough to guess the rest from
  expect(await getStack(me.id)).toBeNull();
  await book(me.id, { title: "Middling", pageCount: 200 });
  await book(me.id, { title: "Doesn't say", pageCount: null });
  const stack = await getStack(me.id);
  expect(stack).toMatchObject({ books: 4, pages: 1600 });
  expect(stack?.thickest.map((entry) => entry.title)).toEqual(["Thick", "Middling", "Thin"]);
});

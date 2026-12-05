// @vitest-environment node
import { makeBook, makeUser, prisma } from "../../test/db";

import { createHouseholdInvite, joinHousehold } from "./household.server";
import { getHeadlineStats, getShelfStats, lastTwelveMonths, topCounts, yearOf } from "./stats.server";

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

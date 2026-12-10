// @vitest-environment node
import { sessionStorage } from "~/session.server";

import { makeBook, makeUser, prisma } from "../../test/db";
import { routeArgs } from "../../test/route";

import { loader } from "./dashboard_.trends";

vi.hoisted(() => {
  process.env.SESSION_SECRET ??= "test-secret";
});

const ask = async (userId: string, search = "") => {
  const session = await sessionStorage.getSession();
  session.set("userId", userId);
  return loader(
    routeArgs(
      new Request(`http://localhost/dashboard/trends${search}`, {
        headers: { Cookie: await sessionStorage.commitSession(session) },
      }),
    ),
  );
};

test("admins see each trend carried forward; anyone else is turned away", async () => {
  const reader = await makeUser("Reader");
  await expect(ask(reader.id)).rejects.toMatchObject({ status: 403 });

  const admin = await makeUser("Admin");
  await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true } });
  const book = await makeBook(reader.id);
  // A demo sandbox's books don't count
  const demo = await makeUser("Demo", { demoGroup: crypto.randomUUID() });
  await makeBook(demo.id);

  const trends = await ask(admin.id, "?months=6&pace=4");
  expect(trends).toMatchObject({ horizon: 6, window: 4 });
  expect(trends.future).toHaveLength(26);
  expect(trends.metrics.map((metric) => metric.key)).toEqual(["people", "paying", "books", "loans"]);
  for (const metric of trends.metrics) {
    expect(metric.history).toHaveLength(trends.times.length);
    expect(metric.steady).toHaveLength(26);
    expect(metric.slowing).toHaveLength(26);
    expect(metric.rising).toHaveLength(26);
  }
  const books = trends.metrics.find((metric) => metric.key === "books");
  expect(books?.current).toBe(
    await prisma.book.count({
      where: { user: { demoGroup: null, invitedAt: null, nameOnly: false, isAdmin: false, testAccount: false } },
    }),
  );
  expect(book.id).toBeTruthy();

  // Choices it doesn't offer fall back to a year, at the last 8 weeks' pace
  expect(await ask(admin.id, "?months=7&pace=3")).toMatchObject({ horizon: 12, window: 8 });
});

test("an admin's and a test account's books and loans are left out", async () => {
  const admin = await makeUser("Admin");
  await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true } });
  const loansNow = async () => (await ask(admin.id)).metrics.find((metric) => metric.key === "loans")?.current ?? 0;
  const booksNow = async () => (await ask(admin.id)).metrics.find((metric) => metric.key === "books")?.current ?? 0;
  const [loans, books] = [await loansNow(), await booksNow()];

  const tester = await makeUser("Tester");
  await prisma.user.update({ where: { id: tester.id }, data: { testAccount: true } });
  const reader = await makeUser("Reader");
  const lend = async (ownerId: string, borrowerId: string) => {
    const book = await makeBook(ownerId);
    await prisma.lendingHistory.create({ data: { bookId: book.id, borrowerId, borrowedAt: new Date() } });
  };
  // From the admin's shelf, from a test account's, and to a test account
  await lend(admin.id, reader.id);
  await lend(tester.id, reader.id);
  await lend(reader.id, tester.id);
  expect(await loansNow()).toBe(loans);
  // Only the reader's own book counts
  expect(await booksNow()).toBe(books + 1);

  // A real loan between real people does
  await lend(reader.id, (await makeUser("Friend")).id);
  expect(await loansNow()).toBe(loans + 1);
});

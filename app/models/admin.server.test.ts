// @vitest-environment node
import { makeBook, makeUser, prisma } from "../../test/db";

import {
  getAdminGroups,
  getAdminUsers,
  getRefillStatus,
  refillMissingDetails,
  getDataQuality,
  getFunnel,
  getHealth,
  getLending,
  getTabCounts,
  getNearLimit,
  getRevenue,
  summarizeGroups,
} from "./admin.server";
import { lendBook, returnBook } from "./book.server";
import { markDemoExplored } from "./demo.server";
import { findOrAddName } from "./name-list.server";
import { createFriendship, deleteUsers } from "./user.server";

const DAY = 24 * 60 * 60 * 1000;

test("health counts real accounts and leaves demo sandboxes out", async () => {
  const before = await getHealth();
  const owner = await makeUser("Olive");
  const borrower = await makeUser("Sam");
  const demo = await makeUser("Maya", { demoGroup: "admin-test" });
  const book = await makeBook(owner.id, "Piranesi");
  await makeBook(demo.id, "Demo book");
  await lendBook(book.id, borrower.id);
  await createFriendship(owner.id, borrower.id);

  const after = await getHealth();
  expect(after.users - before.users).toBe(2);
  expect(after.books - before.books).toBe(1);
  expect(after.onLoan - before.onLoan).toBe(1);
  expect(after.friendships - before.friendships).toBe(1);
  expect(after.signupsPerDay).toHaveLength(30);
  expect(
    after.signupsPerDay.at(-1)!.count - before.signupsPerDay.at(-1)!.count,
  ).toBe(2);
  expect(
    after.loansPerDay.at(-1)!.count - before.loansPerDay.at(-1)!.count,
  ).toBe(1);
});

test("people lent to by name only aren't sign-ups, but their loans still count", async () => {
  const before = await getHealth();
  const teacher = await makeUser("Teacher");
  const book = await makeBook(teacher.id, "Holes");
  const student = await findOrAddName(teacher.id, "Tara Lee");
  await lendBook(book.id, student!.id);

  const after = await getHealth();
  // Only the teacher signed up
  expect(after.users - before.users).toBe(1);
  expect(
    after.signupsPerDay.at(-1)!.count - before.signupsPerDay.at(-1)!.count,
  ).toBe(1);
  expect(after.onLoan - before.onLoan).toBe(1);
  expect((await getAdminUsers()).some((u) => u.id === student!.id)).toBe(false);
});

test("lending lists what's out, most overdue first, and what came back", async () => {
  const owner = await makeUser("Olive");
  const borrower = await makeUser("Sam");
  const book = await makeBook(owner.id, "Overdue Piranesi");
  const back = await makeBook(owner.id, "Returned Dune");
  await lendBook(book.id, borrower.id);
  await prisma.book.update({
    where: { id: book.id },
    data: { dueDate: new Date(Date.now() - 3 * DAY) },
  });
  await lendBook(back.id, borrower.id);
  await returnBook(back.id);

  const { out, returned, topLenders } = await getLending();
  expect(out.find((loan) => loan.id === book.id)).toMatchObject({
    user: { firstname: "Olive" },
    borrower: { firstname: "Sam", nameOnly: false },
  });
  expect(out.some((loan) => loan.id === back.id)).toBe(false);
  const dueDates = out.flatMap((loan) =>
    loan.dueDate ? [loan.dueDate.getTime()] : [],
  );
  expect(dueDates).toEqual([...dueDates].sort((a, b) => a - b));
  expect(returned.find((loan) => loan.book.id === back.id)).toMatchObject({
    borrower: { firstname: "Sam" },
    book: { user: { firstname: "Olive" } },
  });
  expect(returned.some((loan) => loan.book.id === book.id)).toBe(false);
  // Other tests lend books too, so only the shape is certain here
  const loans = topLenders.map((lender) => lender.loans);
  expect(loans).toEqual([...loans].sort((a, b) => b - a));
  expect(loans.length).toBeLessThanOrEqual(5);
});

test("people show counts and their latest activity", async () => {
  const reader = await makeUser("Priya");
  await prisma.user.update({
    where: { id: reader.id },
    data: { createdAt: new Date(Date.now() - 30 * DAY) },
  });
  await makeBook(reader.id, "Middlemarch");

  const user = (await getAdminUsers()).find((u) => u.id === reader.id);
  expect(user).toMatchObject({ bookCount: 1, bookTitles: ["Middlemarch"] });
  // Adding the book just now counts as activity, not the old sign-up
  expect(Date.now() - user!.lastActive.getTime()).toBeLessThan(DAY);
});

test("data quality lists books missing details", async () => {
  const owner = await makeUser("Olive");
  const book = await makeBook(owner.id, "Bare book");
  await prisma.book.update({ where: { id: book.id }, data: { cover: "" } });

  const { books } = await getDataQuality();
  // makeBook leaves the description and subjects empty too
  expect(books.find((b) => b.id === book.id)?.missing).toEqual([
    "cover",
    "description",
    "subjects",
  ]);
});

test("deleting an account returns their borrowed books and keeps everyone else's", async () => {
  const owner = await makeUser("Olive");
  const borrower = await makeUser("Sam");
  const book = await makeBook(owner.id, "Piranesi");
  const theirs = await makeBook(borrower.id, "Sam's book");
  await lendBook(book.id, borrower.id);
  await createFriendship(owner.id, borrower.id);

  await deleteUsers([borrower.id]);

  expect(
    await prisma.user.findUnique({ where: { id: borrower.id } }),
  ).toBeNull();
  expect(await prisma.book.findUnique({ where: { id: theirs.id } })).toBeNull();
  expect(
    await prisma.book.findUniqueOrThrow({ where: { id: book.id } }),
  ).toMatchObject({
    borrowerId: null,
    dueDate: null,
  });
  expect(
    await prisma.notification.count({ where: { senderId: borrower.id } }),
  ).toBe(0);
});

test("the funnel follows real people from sign-up to their first loan", async () => {
  const before = await getFunnel();
  const reader = await makeUser("Funnel");
  const friend = await makeUser("FunnelFriend");
  await makeUser("Demo", { demoGroup: "funnel-test" });
  await createFriendship(reader.id, friend.id);
  for (let i = 0; i < 10; i++) await makeBook(reader.id, `Book ${i}`);
  const lent = await makeBook(friend.id, "Lent");
  await lendBook(lent.id, reader.id);

  const after = await getFunnel();
  const grew = after.last30.map(
    (step, index) => step.count - before.last30[index].count,
  );
  // Two people signed up (the demo doesn't count); the reader got all the
  // way, and the friend has a book and a friend and lent something
  // Nobody here has paid for Plus
  expect(grew).toEqual([2, 2, 1, 2, 2, 0]);
});

test("revenue counts paying subscribers, a yearly plan as a twelfth a month", async () => {
  const before = await getRevenue();
  const plus = (name: string, data: Record<string, unknown>) =>
    makeUser(name).then((user) =>
      prisma.user.update({
        where: { id: user.id },
        data: { plan: "plus", ...data },
      }),
    );
  const paid = {
    subscriptionStatus: "active",
    planStartedAt: new Date(),
    planRenewsAt: new Date(Date.now() + 30 * DAY),
  };
  await plus("Monthly", {
    ...paid,
    stripeSubscriptionId: "sub_m",
    planInterval: "month",
    planAmount: 300,
  });
  await plus("Yearly", {
    ...paid,
    stripeSubscriptionId: "sub_y",
    planInterval: "year",
    planAmount: 2400,
    planEndsAt: new Date(Date.now() + 30 * DAY),
  });
  await plus("Failing", {
    ...paid,
    stripeSubscriptionId: "sub_f",
    planInterval: "month",
    planAmount: 300,
    subscriptionStatus: "past_due",
  });
  await plus("Gift", {});
  // Admins don't pay, even with a subscription
  await plus("Admin", {
    ...paid,
    isAdmin: true,
    stripeSubscriptionId: "sub_a",
    planInterval: "month",
    planAmount: 300,
  });
  // Paid once, then canceled
  const ended = await makeUser("Ended");
  await prisma.user.update({
    where: { id: ended.id },
    data: { stripeSubscriptionId: "sub_e", subscriptionStatus: "canceled" },
  });
  // The demo never counts
  const demo = await makeUser("Demo", { demoGroup: "revenue-test" });
  await prisma.user.update({ where: { id: demo.id }, data: { plan: "plus" } });

  const after = await getRevenue();
  expect(after.paying - before.paying).toBe(3);
  expect(after.monthly - before.monthly).toBe(2);
  expect(after.yearly - before.yearly).toBe(1);
  expect(after.gifted - before.gifted).toBe(2);
  // $3 + $3 + $24 / 12
  expect(after.mrr - before.mrr).toBe(800);
  expect(after.canceling - before.canceling).toBe(1);
  expect(after.pastDue - before.pastDue).toBe(1);
  expect(after.ended - before.ended).toBe(1);
  expect(
    after.subscribers.find((user) => user.name.startsWith("Gift")),
  ).toMatchObject({ gift: true });
  expect(
    after.subscribers.find((user) => user.name.startsWith("Admin")),
  ).toMatchObject({ gift: true });
});

test("group numbers: groups, people, who came by a link, and who was new", () => {
  const day = 24 * 60 * 60 * 1000;
  const now = Date.now();
  const at = (daysBack: number) => new Date(now - daysBack * day);
  const member = (
    userId: string,
    joinedDaysBack: number,
    accountDaysBack: number,
  ) => ({
    userId,
    joinedAt: at(joinedDaysBack),
    user: { createdAt: at(accountDaysBack) },
  });
  const stats = summarizeGroups(
    [
      // Ana started it; Ben joined with an account he'd had a while; Cal
      // signed up to join
      {
        createdAt: at(40),
        members: [
          member("ana", 40, 100),
          member("ben", 30, 90),
          member("cal", 10, 10.01),
        ],
      },
      // Ben started a second one this month; Ana is in both
      {
        createdAt: at(5),
        members: [member("ben", 5, 90), member("ana", 4, 100)],
      },
    ],
    at(30),
  );
  expect(stats).toEqual({
    groups: 2,
    newGroups30: 1,
    people: 3,
    joinedByLink: 3,
    newToStacks: 1,
    averageSize: 2.5,
  });
});

test("demo visits count the demos someone looked around, of all those started", async () => {
  const before = await getHealth();
  const group = (name: string) => `test-demo-${name}-${Date.now()}`;
  const looked = await makeUser("Looked", { demoGroup: group("looked") });
  await makeUser("Pressed", { demoGroup: group("pressed") });
  await markDemoExplored(looked.id);

  const after = await getHealth();
  expect(after.demosToday - before.demosToday).toBe(2);
  expect(after.demosExploredToday - before.demosExploredToday).toBe(1);
});

test("shelves close to the free limit: by shelf, its own limit, none on Plus", async () => {
  const books = (userId: string, count: number) =>
    prisma.book.createMany({
      data: Array.from({ length: count }, (_, i) => ({
        title: `Book ${i}`,
        author: "Someone",
        body: "",
        cover: "",
        userId,
      })),
    });
  // On their own: 80 of 100, and one at the limit
  const filling = await makeUser("Filling");
  await books(filling.id, 80);
  const full = await makeUser("Full");
  await books(full.id, 100);
  // Not yet: 50 of 100
  const early = await makeUser("Early");
  await books(early.id, 50);
  // On Plus: no limit to be near
  const paying = await makeUser("Paying");
  await prisma.user.update({
    where: { id: paying.id },
    data: { plan: "plus" },
  });
  await books(paying.id, 95);
  // A shared shelf holds 200: 90 + 60 is 150, three quarters
  const household = await prisma.household.create({ data: {} });
  const ann = await makeUser("Ann");
  const bo = await makeUser("Bo");
  await prisma.user.updateMany({
    where: { id: { in: [ann.id, bo.id] } },
    data: { householdId: household.id },
  });
  await books(ann.id, 90);
  await books(bo.id, 60);

  const near = await getNearLimit();
  const shelf = (userId: string) => near.shelves.find((s) => s.id === userId);
  expect(shelf(full.id)).toMatchObject({ books: 100, limit: 100 });
  expect(shelf(filling.id)).toMatchObject({ books: 80, limit: 100 });
  expect(shelf(ann.id)).toMatchObject({
    names: ["Ann Reader", "Bo Reader"],
    books: 150,
    limit: 200,
  });
  expect(shelf(early.id)).toBeUndefined();
  expect(shelf(paying.id)).toBeUndefined();
  // Fullest first
  const order = near.shelves.map((s) => s.id);
  expect(order.indexOf(full.id)).toBeLessThan(order.indexOf(filling.id));
  expect(near.atLimit).toBeGreaterThanOrEqual(1);
});

test("the group list shows who's in each group and how they came", async () => {
  const maker = await makeUser("Laurence");
  const friend = await makeUser("Els");
  // Signed up an hour or more before joining: already on Stacks
  await prisma.user.update({
    where: { id: friend.id },
    data: { createdAt: new Date(Date.now() - 3 * DAY) },
  });
  const newcomer = await makeUser("Joris");
  const demo = await makeUser("Demo");
  await prisma.user.update({
    where: { id: demo.id },
    data: { demoGroup: "sandbox-1" },
  });
  const name = `Leesclub ${crypto.randomUUID().slice(0, 6)}`;
  await prisma.group.create({
    data: {
      name,
      inviteToken: crypto.randomUUID(),
      pickTitle: "Het Smelt",
      pickAuthor: "Lize Spit",
      chatUrl: "https://chat.example/secret",
      members: {
        create: [
          { userId: maker.id, joinedAt: new Date(Date.now() - 2000) },
          { userId: friend.id, joinedAt: new Date(Date.now() - 1000) },
          { userId: newcomer.id },
          { userId: demo.id },
        ],
      },
    },
  });

  const group = (await getAdminGroups()).find((found) => found.name === name);
  expect(group).toMatchObject({
    pick: { title: "Het Smelt", author: "Lize Spit" },
  });
  expect(
    group?.members.map((member) => [
      member.name.split(" ")[0],
      member.started,
      member.newToStacks,
    ]),
  ).toEqual([
    ["Laurence", true, false],
    ["Els", false, false],
    ["Joris", false, true],
  ]);
  expect(JSON.stringify(group)).not.toContain("chat.example");
});

test("someone is new by a group's link only in the first group they joined", async () => {
  const [a, b] = [await makeUser("Ana"), await makeUser("Bo")];
  const names = [0, 1].map(() => `Club ${crypto.randomUUID().slice(0, 6)}`);
  for (const [index, name] of names.entries()) {
    await prisma.group.create({
      data: {
        name,
        inviteToken: crypto.randomUUID(),
        members: {
          create: [
            {
              userId: a.id,
              joinedAt: new Date(Date.now() - 5000 + index * 1000),
            },
            {
              userId: b.id,
              joinedAt: new Date(Date.now() - 2000 + index * 1000),
            },
          ],
        },
      },
    });
  }
  const groups = await getAdminGroups();
  const bo = (name: string) =>
    groups.find((group) => group.name === name)?.members[1].newToStacks;
  expect([bo(names[0]), bo(names[1])]).toEqual([true, false]);
});

test("a refill run counts what it found as it goes", async () => {
  vi.stubEnv("GOOGLE_BOOKS_API_KEY", "test-key");
  vi.stubGlobal("fetch", async (input: string | URL) => {
    const url = String(input);
    const reply = (body: unknown) =>
      new Response(JSON.stringify(body), { status: 200 });
    if (url.includes("googleapis"))
      return reply({
        items: [
          {
            volumeInfo: {
              title: url.includes("Nobody") ? "x" : "Refill Me",
              description: "Found it.",
            },
          },
        ],
      });
    return reply(url.includes("search.json") ? { docs: [] } : {});
  });
  const owner = await makeUser("Rae");
  const book = await makeBook(owner.id, "Refill Me");
  await prisma.book.update({
    where: { id: book.id },
    data: { body: "", author: "" },
  });

  const run = await refillMissingDetails();
  await vi.waitFor(
    () => expect(getRefillStatus().run?.finishedAt).not.toBeNull(),
    { timeout: 10000 },
  );

  expect(getRefillStatus().run).toBe(run);
  expect(run.total).toBeGreaterThan(0);
  expect(run.done).toBe(run.total);
  expect(run.descriptions).toBeGreaterThanOrEqual(1);
  expect(
    (await prisma.book.findUniqueOrThrow({ where: { id: book.id } })).body,
  ).toBe("Found it.");
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
}, 20000);

test("tab counts leave admins and unpaid plans out of Plus", async () => {
  const before = await getTabCounts();
  const payer = await makeUser("Pat");
  const admin = await makeUser("Ada");
  const gifted = await makeUser("Gil");
  await prisma.user.update({
    where: { id: payer.id },
    data: { plan: "plus", stripeSubscriptionId: "sub_pat" },
  });
  await prisma.user.update({
    where: { id: admin.id },
    data: { plan: "plus", stripeSubscriptionId: "sub_ada", isAdmin: true },
  });
  await prisma.user.update({
    where: { id: gifted.id },
    data: { plan: "plus" },
  });

  const after = await getTabCounts();
  expect(after.plus - before.plus).toBe(1);
  expect(after.people - before.people).toBe(3);
});

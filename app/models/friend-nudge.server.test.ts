// @vitest-environment node
import { renderFriendNudge } from "~/email.server";

import { makeUser, prisma } from "../../test/db";

import { getFirstLoanSteps } from "./first-loan.server";
import { sendFriendNudges } from "./friend-nudge.server";
import { createFriendship } from "./user.server";

vi.hoisted(() => {
  process.env.SESSION_SECRET ??= "test-secret";
});

const DAY = 24 * 60 * 60 * 1000;
// A day of its own, far from every other test's accounts
const now = new Date(Date.now() + 4000 * DAY);
const daysBefore = (days: number) => new Date(now.getTime() - days * DAY);

async function person(name: string, { books = 12, joined = 10, ...data } = {} as {
  books?: number;
  joined?: number;
  emailNotifications?: boolean;
  emailVerifiedAt?: null;
  shelfNudgeSentAt?: Date;
  testAccount?: boolean;
}) {
  const user = await makeUser(name);
  await prisma.user.update({ where: { id: user.id }, data: { createdAt: daysBefore(joined), ...data } });
  await prisma.book.createMany({
    data: Array.from({ length: books }, (_, i) => ({ title: `Book ${i}`, author: "Someone", body: "", cover: "", userId: user.id })),
  });
  return user;
}

function recorder(succeed = true) {
  const sent: { toUserId: string; bookCount: number; invite: string }[] = [];
  const send = async (message: (typeof sent)[number]) => {
    sent.push(message);
    return succeed ? { success: true } : { success: false, error: "down" };
  };
  return { sent, send: send as never, to: (id: string) => sent.filter((message) => message.toUserId === id) };
}

const lend = async (ownerId: string, borrowerId: string) => {
  const book = await prisma.book.findFirstOrThrow({ where: { userId: ownerId } });
  await prisma.lendingHistory.create({ data: { bookId: book.id, borrowerId, borrowedAt: new Date() } });
};

test("a full shelf with no one to lend to gets one email, once, and no one else does", async () => {
  const alone = await person("Alone");
  const few = await person("Few", { books: 9 });
  const fresh = await person("Fresh", { joined: 3 });
  const old = await person("Old", { joined: 90 });
  const optedOut = await person("OptedOut", { emailNotifications: false });
  const unconfirmed = await person("Unconfirmed", { emailVerifiedAt: null });
  const justNudged = await person("JustNudged", { shelfNudgeSentAt: daysBefore(2) });
  const tester = await person("Tester", { testAccount: true });
  const friendly = await person("Friendly");
  await createFriendship(friendly.id, (await makeUser("Pal")).id);
  const lender = await person("Lender");
  await lend(lender.id, (await makeUser("Neighbor")).id);
  const asked = await person("Asked");
  await prisma.notification.create({
    data: { type: "FRIEND_REQUEST", senderId: asked.id, senderName: "Asked", receiverId: (await makeUser("Quiet")).id, message: "" },
  });
  // A shared shelf: one of them has a friend, so there's someone to lend to
  const household = await prisma.household.create({ data: {} });
  const ann = await person("Ann");
  const bo = await person("Bo", { books: 0 });
  await prisma.user.updateMany({ where: { id: { in: [ann.id, bo.id] } }, data: { householdId: household.id } });
  await createFriendship(bo.id, (await makeUser("Friend")).id);

  const first = recorder();
  await sendFriendNudges({ now, send: first.send });
  expect(first.to(alone.id)).toMatchObject([{ bookCount: 12, invite: expect.stringMatching(/^\w{16}$/) }]);
  for (const other of [few, fresh, old, optedOut, unconfirmed, justNudged, tester, friendly, lender, asked, ann, bo]) {
    expect(first.to(other.id)).toEqual([]);
  }

  const second = recorder();
  await sendFriendNudges({ now: new Date(now.getTime() + DAY), send: second.send });
  expect(second.to(alone.id)).toEqual([]);
});

test("a send that fails is tried again the next day", async () => {
  const alone = await person("Retry");
  await sendFriendNudges({ now, send: recorder(false).send });
  const working = recorder();
  await sendFriendNudges({ now: new Date(now.getTime() + DAY), send: working.send });
  expect(working.to(alone.id)).toHaveLength(1);
});

test("the email has the link to pass on and the way to stop", () => {
  const { subject, html, text } = renderFriendNudge({ toUserId: "u1", toName: "Sam", bookCount: 40, invite: "abc" });
  expect(subject).toBe("Your 40 books are ready to lend");
  expect(text).toMatch(/\/invite\/abc\n/);
  expect(text).toMatch(/Stop email notifications: .*\/unsubscribe\?/);
  expect(html).toContain("Invite a friend");
});

test("the dashboard counts who's reached each step, without our own accounts", async () => {
  const at = Date.now() + 9000 * DAY;
  const count = async () => {
    const { steps, emails } = await getFirstLoanSteps(at);
    return [...steps.map((step) => step.recent), emails[1].sent, emails[1].since];
  };
  const before = await count();
  const joined = { createdAt: new Date(at - DAY) };
  const update = (id: string, data: object) => prisma.user.update({ where: { id }, data: { ...joined, ...data } });

  const lender = await person("StepLender", { books: 10 });
  const borrower = await person("StepBorrower", { books: 1 });
  const loner = await person("StepLoner", { books: 0 });
  const admin = await person("StepAdmin");
  await update(lender.id, { friendNudgeSentAt: new Date() });
  await update(borrower.id, {});
  await update(loner.id, { friendNudgeSentAt: new Date() });
  await update(admin.id, { isAdmin: true });
  await createFriendship(lender.id, borrower.id);
  await lend(lender.id, borrower.id);
  await lend(lender.id, borrower.id);
  // With an admin: neither a friend nor a loan
  await createFriendship(loner.id, admin.id);
  await lend(admin.id, loner.id);

  const after = await count();
  expect(after.map((value, index) => value - before[index])).toEqual([3, 2, 1, 2, 2, 2, 2, 1]);
});

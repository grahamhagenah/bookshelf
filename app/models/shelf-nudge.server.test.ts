// @vitest-environment node
import { renderShelfNudge } from "~/email.server";

import { makeUser, prisma } from "../../test/db";

import { sendShelfNudges } from "./shelf-nudge.server";

vi.hoisted(() => {
  process.env.SESSION_SECRET ??= "test-secret";
});

const DAY = 24 * 60 * 60 * 1000;
// A day of its own, far from every other test's accounts
const now = new Date(Date.now() + 2000 * DAY);
const daysBefore = (days: number) => new Date(now.getTime() - days * DAY);

async function person(
  name: string,
  { books = 0, joined = 5, verified = true, emails = true, demo = false } = {},
) {
  const user = await makeUser(name, { demoGroup: demo ? `nudge-${crypto.randomUUID()}` : undefined });
  await prisma.user.update({
    where: { id: user.id },
    data: {
      createdAt: daysBefore(joined),
      emailVerifiedAt: verified ? new Date() : null,
      emailNotifications: emails,
    },
  });
  if (books) {
    await prisma.book.createMany({
      data: Array.from({ length: books }, (_, i) => ({ title: `Book ${i}`, author: "Someone", body: "", cover: "", userId: user.id })),
    });
  }
  return user;
}

function recorder(succeed = true) {
  const sent: { toUserId: string; bookCount: number }[] = [];
  const send = async (message: { toUserId: string; bookCount: number }) => {
    sent.push({ toUserId: message.toUserId, bookCount: message.bookCount });
    return succeed ? { success: true } : { success: false, error: "down" };
  };
  return { sent, send: send as never };
}

test("a new shelf that stopped short gets one email, once; full, too new, too old or unreachable ones don't", async () => {
  const stalled = await person("Stalled", { books: 2 });
  const empty = await person("Empty");
  const full = await person("Full", { books: 12 });
  const fresh = await person("Fresh", { books: 1, joined: 1 });
  const old = await person("Old", { books: 1, joined: 30 });
  const unconfirmed = await person("Unconfirmed", { books: 1, verified: false });
  const optedOut = await person("OptedOut", { books: 1, emails: false });
  const demo = await person("Demo", { books: 1, demo: true });
  // A shared shelf: 6 and 5 between them is 11, a real shelf
  const household = await prisma.household.create({ data: {} });
  const ann = await person("Ann", { books: 6 });
  const bo = await person("Bo", { books: 5 });
  await prisma.user.updateMany({ where: { id: { in: [ann.id, bo.id] } }, data: { householdId: household.id } });

  const first = recorder();
  await sendShelfNudges({ now, send: first.send });
  const to = (id: string) => first.sent.find((message) => message.toUserId === id);
  expect(to(stalled.id)).toEqual({ toUserId: stalled.id, bookCount: 2 });
  expect(to(empty.id)).toEqual({ toUserId: empty.id, bookCount: 0 });
  for (const user of [full, fresh, old, unconfirmed, optedOut, demo, ann, bo]) {
    expect(to(user.id)).toBeUndefined();
  }

  // Never twice
  const second = recorder();
  await sendShelfNudges({ now: new Date(now.getTime() + DAY), send: second.send });
  expect(second.sent.find((message) => message.toUserId === stalled.id)).toBeUndefined();
});

test("a send that fails is tried again the next day", async () => {
  const stalled = await person("Retry", { books: 3 });
  const failing = recorder(false);
  await sendShelfNudges({ now, send: failing.send });
  expect(failing.sent.some((message) => message.toUserId === stalled.id)).toBe(true);
  expect((await prisma.user.findUniqueOrThrow({ where: { id: stalled.id } })).shelfNudgeSentAt).toBeNull();

  const working = recorder();
  await sendShelfNudges({ now: new Date(now.getTime() + DAY), send: working.send });
  expect(working.sent.some((message) => message.toUserId === stalled.id)).toBe(true);
});

test("the email says how many books, and how to add the rest", () => {
  const { subject, html, text } = renderShelfNudge({ toUserId: "u1", toName: "Sam", bookCount: 2 });
  expect(subject).toBe("Your shelf on Stacks");
  expect(text).toContain("Hi Sam,");
  expect(text).toContain("You've got 2 books on your shelf so far.");
  expect(text).toMatch(/\/import/);
  expect(text).toMatch(/Stop email notifications: .*\/unsubscribe\?/);
  expect(html).toContain("Add books");
  expect(renderShelfNudge({ toName: "Sam", bookCount: 0 }).text).toContain("still empty");
  expect(renderShelfNudge({ toName: "Sam", bookCount: 1 }).text).toContain("1 book on your shelf");
});

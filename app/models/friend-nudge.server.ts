import { prisma } from "~/db.server";
import { sendFriendNudgeEmail } from "~/email.server";

import { getFriendInvite } from "./friend.server";
import { shelfIds } from "./household.server";

// One email, once, to someone with a real shelf and no one to lend it to:
// their invite link to pass on. The weekly digest skips them, having no
// friends' news to tell. Run daily by the scheduled job, with the nudge
// for shelves that stopped short.

// A shelf worth showing a friend: the same ten the other nudge asks for,
// so no one is a match for both
const SHELF_GOAL = 10;
// A week to find someone on their own; past two months, Stacks is too far
// from mind for this to be welcome
const WAIT_DAYS = 7;
const UNTIL_DAYS = 60;
// Nor right after the other nudge
const APART_DAYS = 7;
// A few a day at most, so it never goes out as a burst
const MOST_PER_RUN = 20;

const DAY = 24 * 60 * 60 * 1000;

export async function findFriendNudges(now = new Date()) {
  const before = (days: number) => new Date(now.getTime() - days * DAY);
  const people = await prisma.user.findMany({
    where: {
      // Real people who can be written to and haven't heard this already
      demoGroup: null,
      invitedAt: null,
      nameOnly: false,
      isAdmin: false,
      testAccount: false,
      emailVerifiedAt: { not: null },
      emailNotifications: true,
      friendNudgeSentAt: null,
      createdAt: { lte: before(WAIT_DAYS), gte: before(UNTIL_DAYS) },
      OR: [
        { shelfNudgeSentAt: null },
        { shelfNudgeSentAt: { lte: before(APART_DAYS) } },
      ],
      // In a group, they've people to lend to already
      groups: { none: {} },
      // Asked someone: it's up to them now
      notificationsSent: { none: { type: "FRIEND_REQUEST" } },
    },
    select: { id: true, email: true, firstname: true },
    orderBy: { createdAt: "asc" },
  });
  const due: { id: string; email: string; firstname: string; bookCount: number }[] = [];
  for (const person of people) {
    if (due.length >= MOST_PER_RUN) break;
    // Sharing a shelf with someone at home: its books, friends and loans
    // are both of theirs, and housemates don't count as friends to lend to
    const shelf = await shelfIds(person.id);
    const [bookCount, friends, loans] = await Promise.all([
      prisma.book.count({ where: { userId: { in: shelf } } }),
      prisma.user.count({
        where: { id: { notIn: shelf }, followedBy: { some: { id: { in: shelf } } } },
      }),
      // Lending by name, or to a class: they've found their use for it
      prisma.lendingHistory.count({
        where: { OR: [{ book: { userId: { in: shelf } } }, { borrowerId: person.id }] },
      }),
    ]);
    if (bookCount >= SHELF_GOAL && friends === 0 && loans === 0)
      due.push({ ...person, bookCount });
  }
  return due;
}

export async function sendFriendNudges({
  now = new Date(),
  send = sendFriendNudgeEmail,
}: { now?: Date; send?: typeof sendFriendNudgeEmail } = {}) {
  const due = await findFriendNudges(now);
  let sent = 0;
  for (const person of due) {
    const result = await send({
      toEmail: person.email,
      toUserId: person.id,
      toName: person.firstname || "there",
      bookCount: person.bookCount,
      invite: await getFriendInvite(person.id),
    });
    // Marked only once it's gone, so a failed send is tried again tomorrow
    if (result.success) {
      await prisma.user.update({ where: { id: person.id }, data: { friendNudgeSentAt: now } });
      sent += 1;
    }
  }
  return { due: due.length, sent };
}

import { prisma } from "~/db.server";
import { sendShelfNudgeEmail } from "~/email.server";

import { shelfIds } from "./household.server";

// One email, once, to someone who signed up and stopped short of a real
// shelf: the quick ways to add the rest (scanning, importing). Run daily
// by the scheduled job.

// The home page's welcome asks for ten books (BOOK_GOAL); fewer than that
// is a shelf that stopped short
const SHELF_GOAL = 10;
// Long enough after signing up to have had a go, soon enough that they'll
// still remember signing up
const WAIT_DAYS = 3;
const UNTIL_DAYS = 14;
// A few a day at most, so a quiet week never becomes a burst
const MOST_PER_RUN = 50;

const DAY = 24 * 60 * 60 * 1000;

export async function findShelfNudges(now = new Date()) {
  const people = await prisma.user.findMany({
    where: {
      // Real people who can be written to and haven't heard this already
      demoGroup: null,
      invitedAt: null,
      nameOnly: false,
      emailVerifiedAt: { not: null },
      emailNotifications: true,
      shelfNudgeSentAt: null,
      createdAt: {
        lte: new Date(now.getTime() - WAIT_DAYS * DAY),
        gte: new Date(now.getTime() - UNTIL_DAYS * DAY),
      },
    },
    select: { id: true, email: true, firstname: true },
    orderBy: { createdAt: "asc" },
  });
  const due: { id: string; email: string; firstname: string; bookCount: number }[] = [];
  for (const person of people) {
    if (due.length >= MOST_PER_RUN) break;
    // A shelf shared with someone they live with counts as theirs
    const bookCount = await prisma.book.count({ where: { userId: { in: await shelfIds(person.id) } } });
    if (bookCount < SHELF_GOAL) due.push({ ...person, bookCount });
  }
  return due;
}

export async function sendShelfNudges({
  now = new Date(),
  send = sendShelfNudgeEmail,
}: { now?: Date; send?: typeof sendShelfNudgeEmail } = {}) {
  const due = await findShelfNudges(now);
  let sent = 0;
  for (const person of due) {
    const result = await send({
      toEmail: person.email,
      toUserId: person.id,
      toName: person.firstname || "there",
      bookCount: person.bookCount,
    });
    // Marked only once it's gone, so a failed send is tried again tomorrow
    if (result.success) {
      await prisma.user.update({ where: { id: person.id }, data: { shelfNudgeSentAt: now } });
      sent += 1;
    }
  }
  return { due: due.length, sent };
}

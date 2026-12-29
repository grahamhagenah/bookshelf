import { randomInt } from "node:crypto";

import { prisma } from "~/db.server";
import { sendFoundAgainEmail, sendFoundWelcomeEmail } from "~/email.server";
import { BATCH_MAX, PLACE_MAX } from "~/found-copy";
import type { PickedBook } from "~/found-copy";
import type { User } from "~/generated/prisma/client";
import { makeInviteToken, splitName } from "~/loan-invite";
import { createBook, deleteBook } from "~/models/book.server";
import { fillInBookOnce } from "~/models/openlibrary.server";
import { readToken, signToken } from "~/signed-token";
import { normalizeEmail, validateEmail } from "~/utils";

// Used books left out in the world with a QR sticker inside. Whoever finds
// one scans it, sees where that copy has been, and takes it onto their
// shelf until they leave it somewhere for the next person.

const secret = () => process.env.SESSION_SECRET as string;
const APP_URL = process.env.APP_URL || "http://localhost:3000";
const HOUR = 60 * 60 * 1000;
// A found book can take a long time to read and leave somewhere
const PASS_LINK_DAYS = 365;
// Pick-ups by email address in an hour, across every copy, so the form
// can't be used to send email to a list of strangers
export const EMAIL_PICKUPS_PER_HOUR = 30;

// The link in the welcome email that passes the book on, for someone with
// no password to sign in with: it carries who they are and which copy
export function makePassToken(
  userId: string,
  copyId: string,
  key: string,
  now = Date.now(),
) {
  const expires = now + PASS_LINK_DAYS * 24 * HOUR;
  return signToken(["pass", userId, copyId, expires], key);
}

export function readPassToken(token: string, key: string, now = Date.now()) {
  const parts = readToken(token, key);
  if (!parts || parts.length !== 4) return null;
  const [kind, userId, copyId, expires] = parts;
  if (
    kind !== "pass" ||
    typeof userId !== "string" ||
    typeof copyId !== "string"
  )
    return null;
  if (typeof expires !== "number" || expires <= now) return null;
  return { userId, copyId };
}

const passLink = (code: string, userId: string, copyId: string) =>
  `${APP_URL}/found/${code}?pass=${encodeURIComponent(makePassToken(userId, copyId, secret()))}`;

// For someone whose account is still waiting: the link that sets it up
const claimLink = (person: {
  id: string;
  email: string;
  invitedAt: Date | null;
}) =>
  person.invitedAt
    ? `${APP_URL}/lent/${encodeURIComponent(makeInviteToken(person.id, person.email, secret()))}`
    : null;

// No 0/O, 1/I/L: the code is printed under the QR for typing by hand
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const CODE_LENGTH = 5;

export function newCode() {
  return Array.from({ length: CODE_LENGTH }, () =>
    ALPHABET.charAt(randomInt(ALPHABET.length)),
  ).join("");
}

// What's typed on the sticker, however it was typed
export function tidyCode(code: string) {
  return code.trim().toUpperCase();
}

export function tidyPlace(place: unknown) {
  return typeof place === "string"
    ? place.replace(/\s+/g, " ").trim().slice(0, PLACE_MAX) || null
    : null;
}

async function unusedCode() {
  for (;;) {
    const code = newCode();
    if (
      !(await prisma.foundCopy.findUnique({
        where: { code },
        select: { id: true },
      }))
    )
      return code;
  }
}

// A copy, and so a sticker, for each book picked
export async function createFoundCopies(
  books: PickedBook[],
  place: string | null,
) {
  const codes: string[] = [];
  for (const book of books.slice(0, BATCH_MAX)) {
    const code = await unusedCode();
    await prisma.foundCopy.create({
      data: {
        code,
        title: book.title,
        author: book.author,
        cover: book.cover,
        openLibraryKey: book.key,
        events: place ? { create: { kind: "left", place } } : undefined,
      },
    });
    codes.push(code);
  }
  return codes;
}

const TRAIL = {
  orderBy: { createdAt: "asc" },
  select: {
    id: true,
    kind: true,
    place: true,
    createdAt: true,
    userId: true,
    bookId: true,
    user: { select: { firstname: true } },
  },
} as const;

export function getFoundCopy(code: string) {
  return prisma.foundCopy.findUnique({
    where: { code: tidyCode(code) },
    include: { events: TRAIL },
  });
}

type Trail = NonNullable<Awaited<ReturnType<typeof getFoundCopy>>>["events"];

// Whoever picked it up last and hasn't passed it on yet
export function holderOf(events: Trail) {
  const last = events.at(-1);
  return last?.kind === "picked" ? last : null;
}

// How many different people have taken it home
export function readersOf(events: Trail) {
  return new Set(
    events
      .filter((event) => event.kind === "picked")
      .map((event) => event.userId ?? event.id),
  ).size;
}

export function countScan(id: string) {
  return prisma.foundCopy.update({
    where: { id },
    data: { scans: { increment: 1 } },
  });
}

// They have it now: onto their shelf, and a step on the trail. Whoever had
// it before evidently left it somewhere, so their turn ends here too.
export async function pickUp(
  code: string,
  user: Pick<User, "id" | "createdAt">,
  place: string | null,
  now = new Date(),
) {
  const copy = await getFoundCopy(code);
  if (!copy) return null;
  const holder = holderOf(copy.events);
  if (holder?.userId === user.id) return copy;
  if (holder) await passOn(code, holder.userId, null);
  const book = await createBook({
    title: copy.title,
    author: copy.author,
    body: "",
    cover: copy.cover,
    openLibraryKey: copy.openLibraryKey,
    isbn: copy.isbn,
    userId: user.id,
  });
  void fillInBookOnce(book.id).catch((error) =>
    console.error("Couldn't fill in a found copy's details:", error),
  );
  await prisma.foundCopyEvent.create({
    data: {
      kind: "picked",
      place,
      copyId: copy.id,
      userId: user.id,
      bookId: book.id,
      // Signed up within the last hour, most likely to take this one
      joined: now.getTime() - user.createdAt.getTime() < HOUR,
    },
  });
  void tellEarlierReaders(copy.id, user.id, place).catch((error) =>
    console.error("Couldn't email a found book's earlier readers:", error),
  );
  return copy;
}

// Everyone who had this copy before: someone else has it now, and where
export async function tellEarlierReaders(
  copyId: string,
  finderId: string,
  place: string | null,
) {
  const copy = await prisma.foundCopy.findUnique({
    where: { id: copyId },
    include: { events: TRAIL },
  });
  if (!copy) return;
  const earlier = new Set(
    copy.events
      .filter(
        (event) =>
          event.kind === "picked" && event.userId && event.userId !== finderId,
      )
      .map((event) => event.userId as string),
  );
  if (!earlier.size) return;
  const people = await prisma.user.findMany({
    where: { id: { in: [...earlier] }, foundEmails: true, demoGroup: null },
    select: { id: true, email: true, firstname: true, invitedAt: true },
  });
  const readers = readersOf(copy.events);
  for (const person of people) {
    await sendFoundAgainEmail({
      toEmail: person.email,
      toUserId: person.id,
      toName: person.firstname || "there",
      title: copy.title,
      cover: copy.cover,
      place,
      readers,
      link: `${APP_URL}/found/${copy.code}`,
      claimLink: claimLink(person),
    });
  }
}

type EmailPickUp =
  | { ok: true; email: string }
  | { ok: false; error: string }
  | { ok: false; signIn: true };

// Taken with just an email address: an account that waits for them, as
// for a book lent by email, with the book on its shelf, and an email with
// the link that passes it on and the one that sets the account up. An
// address that's already a full account signs in instead.
export async function pickUpByEmail(
  code: string,
  { email, name, place }: { email: string; name: string; place: string | null },
  now = new Date(),
): Promise<EmailPickUp> {
  if (!validateEmail(email.trim())) {
    return { ok: false, error: "That email address doesn't look right." };
  }
  const address = normalizeEmail(email.trim());
  const copy = await getFoundCopy(code);
  if (!copy) return { ok: false, error: "We couldn't find that book." };
  const existing = await prisma.user.findUnique({
    where: { email: address },
    select: {
      id: true,
      email: true,
      createdAt: true,
      invitedAt: true,
      demoGroup: true,
    },
  });
  if (existing && !existing.invitedAt) {
    return existing.demoGroup
      ? { ok: false, error: "That email address doesn't look right." }
      : { ok: false, signIn: true };
  }
  const recent = await prisma.foundCopyEvent.count({
    where: {
      kind: "picked",
      createdAt: { gte: new Date(now.getTime() - HOUR) },
      user: { invitedAt: { not: null } },
    },
  });
  if (recent >= EMAIL_PICKUPS_PER_HOUR) {
    return {
      ok: false,
      error:
        "Lots of books are being found right now. Try again in a little while.",
    };
  }
  const person =
    existing ??
    (await prisma.user.create({
      data: {
        email: address,
        ...splitName(name.slice(0, 60)),
        invitedAt: now,
        discoverable: false,
        theme: "system",
      },
      select: {
        id: true,
        email: true,
        createdAt: true,
        invitedAt: true,
        demoGroup: true,
      },
    }));
  if (holderOf(copy.events)?.userId === person.id)
    return { ok: true, email: address };
  await pickUp(code, person, place, now);
  await sendFoundWelcome(person.id, copy.id);
  return { ok: true, email: address };
}

// The welcome email for the found book they have now: right after they
// take it, and again if they ask for their account's link
export async function sendFoundWelcome(userId: string, copyId?: string) {
  const person = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, firstname: true, invitedAt: true },
  });
  if (!person) return { sent: false };
  const picks = await prisma.foundCopyEvent.findMany({
    where: { userId, kind: "picked", ...(copyId ? { copyId } : {}) },
    orderBy: { createdAt: "desc" },
    select: { copy: { include: { events: TRAIL } } },
  });
  // The newest copy that's still theirs
  const copy = picks
    .map((pick) => pick.copy)
    .find((candidate) => holderOf(candidate.events)?.userId === userId);
  if (!copy) return { sent: false };
  const result = await sendFoundWelcomeEmail({
    toEmail: person.email,
    toUserId: person.id,
    toName: person.firstname || "there",
    title: copy.title,
    author: copy.author,
    cover: copy.cover,
    passLink: passLink(copy.code, person.id, copy.id),
    claimLink: claimLink(person),
  });
  return { sent: result.success };
}

// Left somewhere for the next person: off their shelf, unless it's lent
// out right now (then it's theirs to sort out)
export async function passOn(
  code: string,
  userId: string | null,
  place: string | null,
) {
  const copy = await getFoundCopy(code);
  if (!copy) return null;
  const holder = holderOf(copy.events);
  if (!holder || !userId || holder.userId !== userId) return null;
  if (holder.bookId) {
    const book = await prisma.book.findUnique({
      where: { id: holder.bookId },
      select: { userId: true, borrowerId: true },
    });
    if (book?.userId === userId && !book.borrowerId) await deleteBook(holder.bookId);
  }
  await prisma.foundCopyEvent.create({
    data: { kind: "passed", place, copyId: copy.id, userId },
  });
  return copy;
}

// For the admin page: every copy, newest first, with its trail and totals
export async function listFoundCopies() {
  const copies = await prisma.foundCopy.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      events: TRAIL,
      _count: { select: { events: { where: { joined: true } } } },
    },
  });
  return copies.map(({ events, _count, ...copy }) => {
    const holder = holderOf(events);
    const left = events.find((event) => event.kind === "left");
    return {
      ...copy,
      leftAt: left?.place ?? null,
      readers: readersOf(events),
      passes: events.filter((event) => event.kind === "passed").length,
      joined: _count.events,
      holder: holder ? holder.user?.firstname || "someone" : null,
    };
  });
}

export async function setLeftAt(id: string, place: string | null) {
  const left = await prisma.foundCopyEvent.findFirst({
    where: { copyId: id, kind: "left" },
    select: { id: true },
  });
  if (left) {
    return place
      ? prisma.foundCopyEvent.update({
          where: { id: left.id },
          data: { place },
        })
      : prisma.foundCopyEvent.delete({ where: { id: left.id } });
  }
  if (!place) return null;
  // The first step, before anyone found it
  const first = await prisma.foundCopyEvent.findFirst({
    where: { copyId: id },
    orderBy: { createdAt: "asc" },
  });
  return prisma.foundCopyEvent.create({
    data: {
      kind: "left",
      place,
      copyId: id,
      createdAt: first ? new Date(first.createdAt.getTime() - 1000) : undefined,
    },
  });
}

export function deleteFoundCopy(id: string) {
  return prisma.foundCopy.deleteMany({ where: { id } });
}

export function getFoundCopiesByCode(codes: string[]) {
  return prisma.foundCopy.findMany({
    where: { code: { in: codes.map(tidyCode) } },
    orderBy: { createdAt: "asc" },
    select: { code: true, title: true },
  });
}

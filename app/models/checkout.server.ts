import { prisma } from "~/db.server";
import type { User } from "~/generated/prisma/client";
import { isbnForms } from "~/isbn";

import { lendToFriend, returnBook } from "./book.server";
import { canInteract } from "./demo.server";
import { handOn } from "./hold.server";
import { shelfIds } from "./household.server";
import { lendByEmail } from "./loan-invite.server";
import { nameList } from "./name-list.server";
import { lookupIsbn } from "./openlibrary.server";
import { createBookApprovedNotification } from "./user.server";

// The check-out desk: scan a book from your shelf and lend it to a name
// in one tap, or scan it again when it comes back. For a classroom, a
// little library, or any shelf lent by name.

const copy = {
  id: true,
  title: true,
  author: true,
  cover: true,
  isbn: true,
  openLibraryKey: true,
  dueDate: true,
  borrowedAt: true,
  borrower: { select: { id: true, firstname: true, surname: true, nameOnly: true } },
} as const;

// Not long enough for a scan to keep someone waiting
const LOOKUP_MS = 4000;

// Your copies of what was scanned or typed: by ISBN, either way of writing
// it, then by the work Open Library says that ISBN is (another edition of
// the same book). Typed words find titles and authors.
export async function findOnShelf(userId: User["id"], query: string) {
  const shelf = await shelfIds(userId);
  const forms = isbnForms(query);
  if (forms.length) {
    const byIsbn = await prisma.book.findMany({
      where: { userId: { in: shelf }, isbn: { in: forms } },
      select: copy,
      orderBy: { createdAt: "asc" },
    });
    if (byIsbn.length) return byIsbn;
    const work = await lookupIsbn(forms[0], LOOKUP_MS).catch(() => null);
    if (!work?.key) return [];
    return prisma.book.findMany({
      where: { userId: { in: shelf }, openLibraryKey: work.key },
      select: copy,
      orderBy: { createdAt: "asc" },
    });
  }

  // Each word on its own, in the title or the author, so "hobbit tolkien"
  // finds The Hobbit; apostrophes and other marks split words, so a
  // curly ’ and a straight ' match the same
  const words = query
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 8);
  if (words.join("").length < 2) return [];
  return prisma.book.findMany({
    where: {
      userId: { in: shelf },
      AND: words.map((word) => ({
        OR: [{ title: { contains: word } }, { author: { contains: word } }],
      })),
    },
    select: copy,
    orderBy: [{ title: "asc" }, { createdAt: "asc" }],
    take: 30,
  });
}

// Everything out from your shelf, whoever has it, soonest due first
// How many books are on the shelf to lend, so an empty desk can say so
export async function shelfBookCount(userId: User["id"]) {
  return prisma.book.count({ where: { userId: { in: await shelfIds(userId) } } });
}

export async function loansOut(userId: User["id"]) {
  return prisma.book.findMany({
    where: { userId: { in: await shelfIds(userId) }, borrowerId: { not: null } },
    select: copy,
    orderBy: [{ dueDate: "asc" }, { borrowedAt: "asc" }],
  });
}

// Your friends on Stacks, to lend to from the desk as well as the names
// on its list. A loan to one of them is theirs to see, with its reminders.
export async function deskFriends(userId: User["id"]) {
  const me = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      following: {
        select: { id: true, firstname: true, surname: true },
        orderBy: [{ firstname: "asc" }, { surname: "asc" }],
      },
    },
  });
  const shelf = await shelfIds(userId);
  return (me?.following ?? []).filter((friend) => !shelf.includes(friend.id));
}

// Of the copies picked (a class set is several), the first one in that's
// on the shelf
async function copyToLend(userId: User["id"], bookIds: string[]) {
  return prisma.book.findFirst({
    where: { id: { in: bookIds }, userId: { in: await shelfIds(userId) }, borrowerId: null },
    select: { id: true, title: true },
    orderBy: { createdAt: "asc" },
  });
}

// People lent to from this shelf by email before, who aren't friends: on
// Stacks or still waiting to join. Suggested at the desk too, so their
// address needn't be typed again; it stays on the server.
export async function pastBorrowers(userId: User["id"]) {
  const shelf = await shelfIds(userId);
  const friends = new Set((await deskFriends(userId)).map((friend) => friend.id));
  const people = await prisma.user.findMany({
    where: {
      nameOnly: false,
      id: { notIn: shelf },
      lendingHistory: { some: { book: { userId: { in: shelf } } } },
    },
    select: { id: true, firstname: true, surname: true, invitedAt: true },
    orderBy: [{ firstname: "asc" }, { surname: "asc" }],
  });
  return people
    .filter((person) => !friends.has(person.id))
    .map(({ invitedAt, ...person }) => ({ ...person, waiting: Boolean(invitedAt) }));
}

type CheckOut =
  | { ok: true; title: string; person: { firstname: string; surname: string }; dueDate: Date | null; told: boolean }
  | { ok: false; error: string };

const NOT_HERE = "That book isn't on your shelf to lend now.";

// One of these copies, to someone on your list of names, a friend, or
// someone lent to by email before; all but the names are told
export async function checkOut(
  userId: User["id"],
  { bookIds, personId, weeks }: { bookIds: string[]; personId: string; weeks: number },
): Promise<CheckOut> {
  const [book, names] = await Promise.all([copyToLend(userId, bookIds), nameList(userId)]);
  if (!book) return { ok: false, error: NOT_HERE };
  const listed = names.find((name) => name.id === personId);
  if (listed) {
    const lent = await lendToFriend(book.id, userId, listed.id, weeks);
    return { ok: true, title: book.title, person: listed, dueDate: lent.dueDate, told: false };
  }
  const friend = (await deskFriends(userId)).find((person) => person.id === personId);
  if (friend && (await canInteract(userId, friend.id))) {
    const lender = await prisma.user.findUnique({ where: { id: userId }, select: { firstname: true, surname: true } });
    const lent = await lendToFriend(book.id, userId, friend.id, weeks);
    await createBookApprovedNotification(
      userId,
      friend.id,
      `${lender?.firstname ?? ""} ${lender?.surname ?? ""}`.trim(),
      book.title,
      book.id,
    );
    return { ok: true, title: book.title, person: friend, dueDate: lent.dueDate, told: true };
  }
  // Lent to by email before: by email again, with the same rules
  if ((await pastBorrowers(userId)).some((person) => person.id === personId)) {
    const person = await prisma.user.findUniqueOrThrow({
      where: { id: personId },
      select: { firstname: true, surname: true, email: true },
    });
    const lent = await checkOutByEmail(userId, {
      bookIds: [book.id],
      name: `${person.firstname} ${person.surname}`.trim(),
      email: person.email,
      weeks,
    });
    return lent.ok ? { ...lent, told: true } : lent;
  }
  return { ok: false, error: "Pick someone from the list, or type a name." };
}

// To someone with an email address: they're told, and get their own
// reminders, as when lending by email from a book's page
export async function checkOutByEmail(
  userId: User["id"],
  { bookIds, name, email, weeks }: { bookIds: string[]; name: string; email: string; weeks: number },
) {
  const book = await copyToLend(userId, bookIds);
  if (!book) return { ok: false as const, error: NOT_HERE };
  const result = await lendByEmail(userId, book, { name, email, weeks });
  if (!result.ok) return result;
  const [person, lent] = await Promise.all([
    prisma.user.findUnique({ where: { id: result.borrowerId }, select: { firstname: true, surname: true } }),
    prisma.book.findUnique({ where: { id: book.id }, select: { dueDate: true } }),
  ]);
  return {
    ok: true as const,
    title: book.title,
    person: person ?? { firstname: name, surname: "" },
    dueDate: lent?.dueDate ?? null,
  };
}

// It's back on the shelf, and whoever's waiting for it is asked
export async function checkIn(userId: User["id"], bookId: string) {
  const book = await prisma.book.findFirst({
    where: { id: bookId, userId: { in: await shelfIds(userId) }, borrowerId: { not: null } },
    select: { id: true, title: true, borrower: { select: { firstname: true, surname: true } } },
  });
  if (!book) return null;
  await returnBook(book.id);
  await handOn(book.id, userId);
  return { title: book.title, person: book.borrower };
}

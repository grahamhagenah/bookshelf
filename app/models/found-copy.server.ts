import { randomInt } from "node:crypto";

import { prisma } from "~/db.server";
import { BATCH_MAX, PLACE_MAX } from "~/found-copy";
import type { User } from "~/generated/prisma/client";
import { createBook, deleteBook } from "~/models/book.server";
import {
  fillInBookOnce,
  lookupIsbn,
  lookupWork,
} from "~/models/openlibrary.server";

// Used books left out in the world with a QR sticker inside. Whoever finds
// one scans it, sees where that copy has been, and takes it onto their
// shelf until they leave it somewhere for the next person.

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

// One line of the admin's list: an ISBN, or "Title by Author" (or
// "Title — Author", or a title alone)
type Line = { isbn: string } | { title: string; author: string };

export function readLine(line: string): Line | null {
  const text = line.trim();
  if (!text) return null;
  const digits = text.replace(/[\s-]/g, "");
  if (/^(97[89])?\d{9}[\dX]$/i.test(digits))
    return { isbn: digits.toUpperCase() };
  const [title, author = ""] = text.split(/\s+(?:by|—|–|-)\s+/i);
  return { title: (title ?? "").trim(), author: author.trim() };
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

// One copy per line, its details looked up on Open Library; a line it
// can't find is kept as typed, so a sticker can still be printed for it
export async function createFoundCopies(lines: string[], place: string | null) {
  const wanted = lines
    .map(readLine)
    .filter((line): line is Line => line !== null)
    .slice(0, BATCH_MAX);
  const codes: string[] = [];
  for (const line of wanted) {
    const found =
      "isbn" in line
        ? await lookupIsbn(line.isbn).catch(() => null)
        : await lookupWork({ title: line.title, author: line.author }).catch(
            () => null,
          );
    const title =
      found?.title || ("title" in line ? line.title : "") || "A book";
    const code = await unusedCode();
    await prisma.foundCopy.create({
      data: {
        code,
        title,
        author: found?.author || ("author" in line ? line.author : ""),
        cover: found?.cover ?? "",
        openLibraryKey: found?.key ?? null,
        isbn: found?.isbn ?? ("isbn" in line ? line.isbn : null),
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
      joined: now.getTime() - user.createdAt.getTime() < 60 * 60 * 1000,
    },
  });
  return copy;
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
      select: { borrowerId: true },
    });
    if (book && !book.borrowerId)
      await deleteBook({ id: holder.bookId, userId });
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
      holder: holder ? (holder.user?.firstname ?? "someone") : null,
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

import { importCover } from "~/covers.server";
import { prisma } from "~/db.server";
import type { User } from "~/generated/prisma/client";
import { roomForBooks } from "~/plan.server";
import { sameWork } from "~/works";

import { createBook } from "./book.server";
import { googleCovers } from "./google-books.server";
import { shelfIds } from "./household.server";
import { PATIENT_MS, lookupIsbn } from "./openlibrary.server";
import { notifyWanters } from "./wish.server";

// Adds a book to the shelf by its ISBN, for the barcode scanner and the
// check-out desk, saying how it went and with what status

export type ScanResponse =
  | { added: { id: string; title: string; author: string; cover: string } }
  | { alreadyExists: true; title: string }
  | { limit: true }
  | { error: string };

// Neither Open Library nor Google Books has the ISBN
export const NOT_FOUND = "Not found";

export async function addBookByIsbn(
  userId: User["id"],
  raw: string,
): Promise<{ status: number; result: ScanResponse }> {
  const isbn = raw.replace(/[^0-9Xx]/g, "");
  if (isbn.length !== 10 && isbn.length !== 13) {
    return { status: 400, result: { error: "That isn't an ISBN" } };
  }

  // The free plan's shelf is full
  if ((await roomForBooks(userId)) < 1) return { status: 403, result: { limit: true } };

  let found;
  try {
    // A book someone in Stacks has needs no Open Library. Otherwise someone
    // is holding a book up to the camera: wait out a slow day.
    found = await lookupIsbn(isbn, PATIENT_MS);
  } catch {
    return { status: 502, result: { error: "Open Library didn't answer" } };
  }
  if (!found || !found.title) return { status: 404, result: { error: NOT_FOUND } };

  // The same book, scanned twice or added some other way (older
  // copies may have neither ISBN nor work key, so titles count too)
  const shelf = await prisma.book.findMany({
    where: { userId: { in: await shelfIds(userId) } },
    select: { title: true, author: true, isbn: true, openLibraryKey: true },
  });
  const existing = shelf.find(
    (book) =>
      book.isbn === isbn ||
      sameWork(book, { title: found.title ?? "", author: found.author, openLibraryKey: found.key, isbn: found.isbn }),
  );
  if (existing) return { status: 200, result: { alreadyExists: true, title: existing.title } };

  // A book Open Library hasn't got has no cover there either
  const fromGoogle = found.key
    ? undefined
    : (await googleCovers({ title: found.title, author: found.author ?? "", isbn }))[0];
  const googleCover = fromGoogle ? await importCover(fromGoogle.full) : null;

  const book = await createBook({
    title: found.title,
    author: found.author ?? "",
    body: "",
    cover: found.cover ?? googleCover ?? `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg`,
    datePublished: found.datePublished,
    pageCount: found.pageCount,
    subjects: found.subjects,
    publisher: found.publisher,
    openLibraryKey: found.key,
    isbn,
    userId,
  });
  await notifyWanters(userId, [book]);
  return {
    status: 200,
    result: { added: { id: book.id, title: book.title, author: book.author, cover: book.cover } },
  };
}

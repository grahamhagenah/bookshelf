

import type { LoaderFunctionArgs } from "react-router";

import { prisma } from "~/db.server";
import { googleCovers } from "~/models/google-books.server";
import { shelfIds } from "~/models/household.server";
import { findCovers } from "~/models/openlibrary.server";
import { pageUrl } from "~/page-url";
import { requireUserId } from "~/session.server";

// Covers Open Library and Google Books have for one of your books, for
// the picker on the book page's edit form. Google's first: it's usually
// the publisher's own front cover, where Open Library's are often scans.

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const userId = await requireUserId(request);
  const bookId = pageUrl(request).searchParams.get("bookId");
  // Anyone sharing the shelf the book is on can pick its cover
  const book = bookId
    ? await prisma.book.findFirst({
        where: { id: bookId, userId: { in: await shelfIds(userId) } },
        select: { title: true, author: true, isbn: true, openLibraryKey: true },
      })
    : null;
  if (!book) throw new Response("Not Found", { status: 404 });
  // Either can be slow or down. What one gives is still something; only
  // both failing is a failure, said so rather than failing the page
  const [google, openLibrary] = await Promise.allSettled([
    googleCovers(book),
    findCovers(book),
  ]);
  const covers: CoversResponse = [
    ...(google.status === "fulfilled" ? google.value : []).map((cover) => ({
      ...cover,
      source: "Google Books" as const,
    })),
    ...(openLibrary.status === "fulfilled" ? openLibrary.value : []).map(
      (cover) => ({ ...cover, id: `openlibrary:${cover.id}`, source: "Open Library" as const }),
    ),
  ];
  const failed = openLibrary.status === "rejected" && covers.length === 0;
  return Response.json({ covers, failed });
};

export type CoversResponse = {
  id: string;
  thumb: string;
  full: string;
  source: "Google Books" | "Open Library";
}[];

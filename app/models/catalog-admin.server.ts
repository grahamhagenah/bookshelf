import type { CatalogFilter } from "~/catalog-filters";
import {
  catalogIssues,
  issueWeight,
  reach,
  type IssueKey,
} from "~/catalog-issues";
import { hasCover } from "~/covers.server";
import { prisma } from "~/db.server";
import type { Prisma } from "~/generated/prisma/client";
import { rememberBooks } from "~/models/catalog.server";
import { coverBackedUp } from "~/models/cover-keeper.server";
import {
  fillInBooks,
  lookupWorkPage,
  PATIENT_MS,
} from "~/models/openlibrary.server";
import { sharedCoverFor } from "~/models/shared-cover.server";

// The dashboard's look at the catalog: every book Stacks has come across,
// to find what's wrong with it and put it right by hand.

export const CATALOG_PAGE_SIZE = 50;

const POPULAR_EDITIONS = 20;

// The works someone has a copy of
async function shelvedKeys() {
  const rows = await prisma.book.findMany({
    where: { openLibraryKey: { startsWith: "/works/" } },
    select: { openLibraryKey: true },
    distinct: ["openLibraryKey"],
  });
  return rows.map((row) => row.openLibraryKey as string);
}

export async function listCatalog({
  query,
  filter,
  page,
  queue,
}: {
  query: string;
  filter: CatalogFilter;
  page: number;
  // The keys of the books that need a look, in order, when already known
  queue?: string[];
}) {
  const shelved = await shelvedKeys();
  const needs =
    filter !== "needs"
      ? []
      : (queue ?? (await getFixQueue()).queue.map((book) => book.key));
  const words = query.trim().split(/\s+/).filter(Boolean);
  const where: Prisma.CatalogBookWhereInput = {
    AND: [
      ...words.map((word) => ({
        OR: [
          { title: { contains: word } },
          { author: { contains: word } },
          { key: { contains: word } },
        ],
      })),
      filter === "hidden" ? { hidden: true } : { hidden: false },
      filter === "shelves" ? { key: { in: shelved } } : {},
      filter === "popular" ? { editions: { gte: POPULAR_EDITIONS } } : {},
      filter === "no-cover"
        ? { OR: [{ coverId: null }, { coverId: { lte: 0 } }] }
        : {},
      filter === "no-subjects"
        ? { OR: [{ subjects: null }, { subjects: "" }] }
        : {},
      filter === "edited" ? { editedAt: { not: null } } : {},
      filter === "needs" ? { key: { in: needs } } : {},
    ],
  };
  const [rows, matching, total, hidden, edited, onShelves, unmatched] =
    await Promise.all([
      filter === "needs"
        ? // In the list's own order, most worth fixing first
          prisma.catalogBook
            .findMany({ where })
            .then((found) =>
              found
                .sort((a, b) => needs.indexOf(a.key) - needs.indexOf(b.key))
                .slice(
                  (page - 1) * CATALOG_PAGE_SIZE,
                  page * CATALOG_PAGE_SIZE,
                ),
            )
        : prisma.catalogBook.findMany({
            where,
            orderBy: [
              { editions: { sort: "desc", nulls: "last" } },
              { title: "asc" },
            ],
            skip: (page - 1) * CATALOG_PAGE_SIZE,
            take: CATALOG_PAGE_SIZE,
          }),
      prisma.catalogBook.count({ where }),
      prisma.catalogBook.count(),
      prisma.catalogBook.count({ where: { hidden: true } }),
      prisma.catalogBook.count({ where: { editedAt: { not: null } } }),
      prisma.catalogBook.count({ where: { key: { in: shelved } } }),
      // Copies on shelves Open Library couldn't place: no work to go by
      prisma.book.count({
        where: {
          OR: [
            { openLibraryKey: null },
            { openLibraryKey: { not: { startsWith: "/works/" } } },
          ],
        },
      }),
    ]);
  const keys = rows.map((row) => row.key);
  const [copies, wants, linked] = await Promise.all([
    prisma.book.groupBy({
      by: ["openLibraryKey"],
      where: { openLibraryKey: { in: keys } },
      _count: true,
    }),
    prisma.wantToRead.groupBy({
      by: ["openLibraryKey"],
      where: { openLibraryKey: { in: keys } },
      _count: true,
    }),
    linkedCovers(keys),
  ]);
  const copyCount = new Map(
    copies.map((row) => [row.openLibraryKey, row._count]),
  );
  const wantCount = new Map(
    wants.map((row) => [row.openLibraryKey, row._count]),
  );
  return {
    books: await Promise.all(
      rows.map(async (row) => ({
        key: row.key,
        title: row.title,
        author: row.author,
        coverId: row.coverId,
        year: row.year,
        editions: row.editions,
        subjects: Boolean(row.subjects),
        edited: Boolean(row.editedAt),
        upstream: Boolean(row.upstreamAt),
        hidden: row.hidden,
        issues: row.reviewedAt
          ? []
          : catalogIssues({
              title: row.title,
              author: row.author,
              coverId: row.coverId,
              subjects: row.subjects,
              year: row.year,
              edited: Boolean(row.editedAt),
              linkedCover: linked.has(row.key),
            }),
        copies: copyCount.get(row.key) ?? 0,
        wants: wantCount.get(row.key) ?? 0,
        coverKept: row.coverId
          ? await hasCover(`b/id/${row.coverId}-M.jpg`)
          : false,
      })),
    ),
    matching,
    pages: Math.max(1, Math.ceil(matching / CATALOG_PAGE_SIZE)),
    counts: { total, hidden, edited, onShelves, unmatched },
  };
}

// How many of the most widely read books to look over beyond the ones on
// shelves or wanted
const QUEUE_POPULAR = 2000;
const WEEK = 7 * 24 * 60 * 60 * 1000;

// Covers people picked or linked for each of these works
async function linkedCovers(keys: string[]) {
  const rows = await prisma.sharedCover.findMany({
    where: { key: { in: keys } },
    select: { key: true },
  });
  return new Set(rows.map((row) => row.key));
}

// The books that need a look, the ones most people see first: everything
// on a shelf or wanted, and the most widely read, less what's hidden or
// already looked over and left as it is. Ranked by how many people a fix
// reaches, times how much is wrong.
export async function getFixQueue() {
  const [shelved, wanted] = await Promise.all([
    shelvedKeys(),
    prisma.wantToRead.findMany({
      where: { openLibraryKey: { startsWith: "/works/" } },
      select: { openLibraryKey: true },
      distinct: ["openLibraryKey"],
    }),
  ]);
  const seen = [
    ...new Set([
      ...shelved,
      ...wanted.map((row) => row.openLibraryKey as string),
    ]),
  ];
  const [mine, popular] = await Promise.all([
    prisma.catalogBook.findMany({
      where: { key: { in: seen }, hidden: false },
    }),
    prisma.catalogBook.findMany({
      where: {
        key: { notIn: seen },
        hidden: false,
        editions: { gte: POPULAR_EDITIONS },
      },
      orderBy: { editions: "desc" },
      take: QUEUE_POPULAR,
    }),
  ]);
  const books = [...mine, ...popular];
  const keys = books.map((book) => book.key);
  const [copies, wants, linked, fixedThisWeek] = await Promise.all([
    prisma.book.groupBy({
      by: ["openLibraryKey"],
      where: { openLibraryKey: { in: seen } },
      _count: true,
    }),
    prisma.wantToRead.groupBy({
      by: ["openLibraryKey"],
      where: { openLibraryKey: { in: seen } },
      _count: true,
    }),
    linkedCovers(keys),
    prisma.catalogBook.count({
      where: {
        OR: [
          { editedAt: { gte: new Date(Date.now() - WEEK) } },
          { reviewedAt: { gte: new Date(Date.now() - WEEK) } },
        ],
      },
    }),
  ]);
  const copyCount = new Map(
    copies.map((row) => [row.openLibraryKey, row._count]),
  );
  const wantCount = new Map(
    wants.map((row) => [row.openLibraryKey, row._count]),
  );

  const looked = books.map((book) => {
    const counts = {
      copies: copyCount.get(book.key) ?? 0,
      wants: wantCount.get(book.key) ?? 0,
      editions: book.editions,
    };
    const issues: IssueKey[] = book.reviewedAt
      ? []
      : catalogIssues({
          title: book.title,
          author: book.author,
          coverId: book.coverId,
          subjects: book.subjects,
          year: book.year,
          edited: Boolean(book.editedAt),
          linkedCover: linked.has(book.key),
        });
    return {
      key: book.key,
      title: book.title,
      author: book.author,
      coverId: book.coverId,
      ...counts,
      issues,
      score: reach(counts) * issueWeight(issues),
    };
  });
  const queue = looked
    .filter((book) => book.issues.length)
    .sort((a, b) => b.score - a.score);
  return {
    queue,
    // The share of these books with nothing left to fix
    healthy: books.length
      ? Math.round(((books.length - queue.length) / books.length) * 100)
      : 100,
    fixedThisWeek,
  };
}

// The book to look at after this one: the next in line, or the first
// when this one has dropped off the list
export async function nextInQueue(after: string) {
  const { queue } = await getFixQueue();
  const at = queue.findIndex((book) => book.key === after);
  return (
    queue.slice(at + 1).find((book) => book.key !== after)?.key ??
    queue.find((book) => book.key !== after)?.key ??
    null
  );
}

// Looked over and left as it is
export async function reviewCatalogBook(key: string) {
  await prisma.catalogBook.update({
    where: { key },
    data: { reviewedAt: new Date() },
  });
}

// A work's key from its Open Library ID, OL45804W; null for anything else
export function workKey(olid: string | undefined) {
  return olid && /^OL\d+W$/.test(olid) ? `/works/${olid}` : null;
}

// A book the catalog hasn't come across yet, opened from its page or a
// shelf: looked up on Open Library and added, so it can be fixed too
async function addToCatalog(key: string) {
  const work = await lookupWorkPage(key).catch(() => null);
  if (!work?.title) return;
  const coverId = Number(work.cover?.match(/\/b\/id\/(\d+)/)?.[1]);
  const year = Number(work.datePublished?.match(/\d{4}/)?.[0]);
  await rememberBooks([
    {
      key,
      title: work.title,
      author: work.author || null,
      coverId: coverId > 0 ? coverId : null,
      year: year > 0 ? year : null,
      pages: work.pageCount ?? null,
      subjects: work.subjects ?? null,
      publisher: work.publisher ?? null,
      editions: null,
    },
  ]);
}

export async function getCatalogBook(key: string) {
  let book = await prisma.catalogBook.findUnique({ where: { key } });
  if (!book) {
    await addToCatalog(key);
    book = await prisma.catalogBook.findUnique({ where: { key } });
  }
  if (!book) return null;
  const [copies, wants] = await Promise.all([
    prisma.book.findMany({
      where: { openLibraryKey: key },
      select: {
        id: true,
        title: true,
        author: true,
        cover: true,
        body: true,
        subjects: true,
        isbn: true,
        createdAt: true,
        userId: true,
        user: { select: { firstname: true, surname: true, demoGroup: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.wantToRead.count({ where: { openLibraryKey: key } }),
  ]);
  const cover = book.coverId
    ? await Promise.all(
        (["M", "L"] as const).map(async (size) => {
          const path = `b/id/${book.coverId}-${size}.jpg`;
          return {
            size,
            kept: await hasCover(path),
            backedUp: coverBackedUp(path),
          };
        }),
      )
    : [];
  return {
    book,
    cover,
    wants,
    copies: copies.map(({ user, body, subjects, ...copy }) => ({
      ...copy,
      owner: `${user.firstname} ${user.surname}`.trim(),
      demo: Boolean(user.demoGroup),
      description: Boolean(body),
      subjects: Boolean(subjects),
    })),
  };
}

const text = (value: FormDataEntryValue | null) =>
  typeof value === "string" ? value.trim() : "";
const whole = (value: FormDataEntryValue | null) => {
  const number = Number(text(value));
  return text(value) && Number.isInteger(number) && number > 0 ? number : null;
};

// Saves a hand fix; from then on Open Library's searches leave it be
// What the catalog's cover field holds: nothing, an Open Library cover ID
// or a link to one of its covers (kept as the ID), another Open Library
// cover (an edition's or ISBN's, or an edition's page, which has one), or
// a link to an image elsewhere. Anything else is no good.
export type CoverField =
  | { kind: "none" }
  | { kind: "id"; id: number }
  | { kind: "openLibrary"; url: string }
  | { kind: "link"; url: string }
  | { kind: "bad" };

export function readCoverField(value: string): CoverField {
  const field = value.trim();
  if (!field) return { kind: "none" };
  if (/^\d+$/.test(field)) {
    const id = Number(field);
    return id > 0 ? { kind: "id", id } : { kind: "bad" };
  }
  let url: URL;
  try {
    url = new URL(field);
  } catch {
    return { kind: "bad" };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:")
    return { kind: "bad" };
  const host = url.hostname.replace(/^www\./, "");
  if (host === "covers.openlibrary.org") {
    const byId = url.pathname.match(/^\/b\/id\/(\d+)(-[SML])?\.jpg$/);
    if (byId) return { kind: "id", id: Number(byId[1]) };
    const other = url.pathname.match(
      /^\/b\/(isbn|olid)\/([A-Za-z0-9-]+?)(-[SML])?\.jpg$/,
    );
    return other
      ? {
          kind: "openLibrary",
          url: `https://covers.openlibrary.org/b/${other[1]}/${other[2]}-L.jpg`,
        }
      : { kind: "bad" };
  }
  if (host === "openlibrary.org") {
    const edition = url.pathname.match(/^\/books\/(OL\d+M)\b/);
    return edition
      ? {
          kind: "openLibrary",
          url: `https://covers.openlibrary.org/b/olid/${edition[1]}-L.jpg`,
        }
      : { kind: "bad" };
  }
  return url.protocol === "https:"
    ? { kind: "link", url: url.toString() }
    : { kind: "bad" };
}

// The cover ID is left as it is when not given: a linked cover is kept
// beside Open Library's, not in place of its ID
export async function fixCatalogBook(
  key: string,
  form: FormData,
  coverId?: number | null,
) {
  const title = text(form.get("title"));
  if (!title) return { error: "A title is needed." };
  await prisma.catalogBook.update({
    where: { key },
    data: {
      title,
      author: text(form.get("author")) || null,
      year: whole(form.get("year")),
      pages: whole(form.get("pages")),
      publisher: text(form.get("publisher")) || null,
      subjects: text(form.get("subjects")) || null,
      ...(coverId === undefined ? {} : { coverId }),
      editedAt: new Date(),
    },
  });
  return { error: null };
}

// Puts the catalog's details for a work onto every copy of it on people's
// shelves: title, author, year, pages, publisher and subjects where the
// catalog has them (an empty one leaves the copy's as it is), and the
// cover on copies whose owners didn't pick their own: someone's shared
// cover for the edition or work, else Open Library's. How many copies.
export async function applyFixToCopies(key: string) {
  const book = await prisma.catalogBook.findUnique({ where: { key } });
  if (!book) return 0;
  const where = { openLibraryKey: key };
  const details: Prisma.BookUpdateManyMutationInput = {
    title: book.title,
    ...(book.author ? { author: book.author } : {}),
    ...(book.year ? { datePublished: String(book.year) } : {}),
    ...(book.pages ? { pageCount: book.pages } : {}),
    ...(book.publisher ? { publisher: book.publisher } : {}),
    ...(book.subjects ? { subjects: book.subjects } : {}),
  };
  const { count } = await prisma.book.updateMany({ where, data: details });

  const openLibrary = book.coverId
    ? `https://covers.openlibrary.org/b/id/${book.coverId}-L.jpg`
    : null;
  const copies = await prisma.book.findMany({
    where: { ...where, coverPicked: false },
    select: { id: true, isbn: true, openLibraryKey: true, cover: true },
  });
  const byCover = new Map<string, string[]>();
  for (const copy of copies) {
    const best = (await sharedCoverFor(copy)) ?? openLibrary;
    if (best && best !== copy.cover)
      byCover.set(best, [...(byCover.get(best) ?? []), copy.id]);
  }
  for (const [cover, ids] of byCover)
    await prisma.book.updateMany({
      where: { id: { in: ids } },
      data: { cover },
    });
  return count;
}

// Open Library's cover for the work as books keep it, or none
export async function openLibraryCoverFor(key: string) {
  const book = await prisma.catalogBook.findUnique({
    where: { key },
    select: { coverId: true },
  });
  return book?.coverId
    ? `https://covers.openlibrary.org/b/id/${book.coverId}-L.jpg`
    : "";
}

// Lets Open Library's searches update the book again
export async function undoCatalogFix(key: string) {
  await prisma.catalogBook.update({
    where: { key },
    data: { editedAt: null, upstreamAt: null },
  });
}

// Remembers that the fix was made on Open Library too, or forgets it
export async function markUpstream(key: string, sent: boolean) {
  await prisma.catalogBook.update({
    where: { key },
    data: { upstreamAt: sent ? new Date() : null },
  });
}

export async function hideCatalogBook(key: string, hidden: boolean) {
  await prisma.catalogBook.update({ where: { key }, data: { hidden } });
}

// Looks up the description and subjects of the work's copies again, in
// the background; how many it's looking up
export async function refillCopies(key: string) {
  const copies = await prisma.book.findMany({
    where: {
      openLibraryKey: key,
      OR: [{ body: "" }, { subjects: null }, { subjects: "" }],
    },
    select: { id: true },
    take: 100,
  });
  void fillInBooks(
    copies.map((copy) => copy.id),
    2,
    { fresh: true, timeoutMs: PATIENT_MS },
  ).catch(() => undefined);
  return copies.length;
}

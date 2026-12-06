import type { CatalogFilter } from "~/catalog-filters";
import { hasCover } from "~/covers.server";
import { prisma } from "~/db.server";
import type { Prisma } from "~/generated/prisma/client";
import { coverBackedUp } from "~/models/cover-keeper.server";
import { fillInBooks, PATIENT_MS } from "~/models/openlibrary.server";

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
}: {
  query: string;
  filter: CatalogFilter;
  page: number;
}) {
  const shelved = await shelvedKeys();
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
    ],
  };
  const [rows, matching, total, hidden, edited, onShelves, unmatched] =
    await Promise.all([
      prisma.catalogBook.findMany({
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
  const [copies, wants] = await Promise.all([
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
        hidden: row.hidden,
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

// A work's key from its Open Library ID, OL45804W; null for anything else
export function workKey(olid: string | undefined) {
  return olid && /^OL\d+W$/.test(olid) ? `/works/${olid}` : null;
}

export async function getCatalogBook(key: string) {
  const book = await prisma.catalogBook.findUnique({ where: { key } });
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
export async function fixCatalogBook(key: string, form: FormData) {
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
      coverId: whole(form.get("coverId")),
      editedAt: new Date(),
    },
  });
  return { error: null };
}

// Picks one of Open Library's covers for the work, as a hand fix
export async function pickCatalogCover(key: string, coverId: number) {
  await prisma.catalogBook.update({
    where: { key },
    data: { coverId, editedAt: new Date() },
  });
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
  await prisma.catalogBook.update({ where: { key }, data: { editedAt: null } });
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

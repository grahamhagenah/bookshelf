
import { editionCoverId, isbnCoverParts, isOpenLibraryCover } from "~/covers.server";
import { prisma } from "~/db.server";
import type { Book, Prisma } from "~/generated/prisma/client";
import { isbnForms } from "~/isbn";
import {
  cleanSubjects,
  editionPublisher,
  ENGLISH_EDITION_FIELDS,
  ENGLISH_EDITION_PARAMS,
  englishTitle,
  isLatin,
  readableName,
} from "~/utils";
import type { WithEnglishEdition } from "~/utils";

import { rememberSearchResults } from "./catalog.server";
import { googleBookByIsbn, googleBooksDetails, simple } from "./google-books.server";
import {
  openLibraryJson,
  RECORD_MAX_AGE_MS,
  SEARCH_MAX_AGE_MS,
} from "./openlibrary-cache.server";
import { withSharedCover } from "./shared-cover.server";
import { adoptWorkNotes } from "./work-note.server";

// Open Library can be slow; never hold a page up for long. A lookup
// someone asked for and is waiting on (picking a cover, opening a book's
// page) gets more patience: its slow days run to ten seconds a call.
const TIMEOUT_MS = 4000;
export const PATIENT_MS = 12000;

// Refresh an author's bio after a month
const AUTHOR_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

// Through the cache: searches count as fresh for a day, records a week
function getJson(url: string, timeoutMs = TIMEOUT_MS) {
  return openLibraryJson(url, {
    timeoutMs,
    maxAgeMs: url.includes("/search.json")
      ? SEARCH_MAX_AGE_MS
      : RECORD_MAX_AGE_MS,
  });
}

function textValue(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "value" in value) {
    const inner = (value as { value: unknown }).value;
    return typeof inner === "string" ? inner : null;
  }
  return null;
}

const ENGLISH_WORDS = new Set(
  "the and of to was is it he she we my his her that for with had what this were they from".split(
    " ",
  ),
);
const OTHER_WORDS = new Set(
  "le la les et des du une est qui dans pour avec au aux nous vous elle der die das und ist nicht ein eine mit von zu el los las y una por con je se na pod".split(
    " ",
  ),
);

// Editions in other languages share the list; keep lines that read as English
function looksEnglish(line: string) {
  const words = line.toLowerCase().match(/[a-z]+/g) ?? [];
  const english = words.filter((word) => ENGLISH_WORDS.has(word)).length;
  const other = words.filter((word) => OTHER_WORDS.has(word)).length;
  const plain = line.replace(/[^\x20-\x7E\u2018-\u201D\u2014]/g, "").length;
  return plain / line.length > 0.97 && english > other;
}

// Editions disagree on the opening line (prefaces, translations, capitals):
// take the English line most editions share
function pickFirstSentence(sentences: unknown): string | null {
  if (!Array.isArray(sentences)) return null;
  const lines = sentences
    .filter((line): line is string => typeof line === "string")
    .map((line) => line.trim())
    .filter((line) => line !== "" && looksEnglish(line));
  const normalize = (line: string) => line.toLowerCase().replace(/[^a-z]/g, "");
  const shouting = (line: string) => {
    const opening = line.slice(0, 12).replace(/[^A-Za-z]/g, "");
    return opening.length > 3 && opening === opening.toUpperCase();
  };

  // A line counts once for every edition that opens with it
  const shared = (line: string) =>
    lines.filter((other) => normalize(other).startsWith(normalize(line)))
      .length;
  const ranked = [...lines].sort(
    (a, b) =>
      shared(b) - shared(a) || Number(shouting(a)) - Number(shouting(b)),
  );
  return ranked[0] ?? null;
}

// Bios often carry Markdown links and "Source" footnotes; keep the prose
function cleanBio(bio: string | null): string | null {
  if (!bio) return null;
  const cleaned = bio
    .replace(/\r/g, "")
    .split("\n")
    // Drop footnote definitions, "Source:" credits and bare links
    .filter(
      (line) =>
        !/^\s*\[\d+\]:/.test(line) &&
        !/^\s*(\*\*)?\(?source/i.test(line) &&
        !/^\s*-*\s*https?:\/\/\S+\s*$/.test(line),
    )
    .join("\n")
    .replace(/\(\[[^\]]*\]\[\d+\]\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\[\d+\]/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .replace(/\s*\(?\bsource\b\)?\.?$/i, "");
  return cleaned || null;
}

async function refreshAuthor(key: string, timeoutMs = TIMEOUT_MS) {
  const existing = await prisma.author.findUnique({ where: { key } });
  // A name saved in another script before names were put into English is
  // looked up again
  if (
    existing &&
    isLatin(existing.name) &&
    Date.now() - existing.updatedAt.getTime() < AUTHOR_MAX_AGE_MS
  ) {
    return;
  }

  const data = await getJson(`https://openlibrary.org/authors/${key}.json`, timeoutMs);
  const links: { url?: string }[] = Array.isArray(data.links) ? data.links : [];
  const wikipedia =
    (typeof data.wikipedia === "string" ? data.wikipedia : null) ??
    links.find((link) => link.url?.includes("wikipedia.org"))?.url ??
    null;
  const author = {
    name: readableName(data),
    bio: cleanBio(textValue(data.bio)),
    birthDate: typeof data.birth_date === "string" ? data.birth_date : null,
    deathDate: typeof data.death_date === "string" ? data.death_date : null,
    wikipedia,
  };
  await prisma.author.upsert({
    where: { key },
    create: { key, ...author },
    update: author,
  });
}

// An author's name in English, for one Open Library gave in another script
// (村上春樹 is Haruki Murakami). Looks the author up once and keeps them;
// gives back the name it was handed if that fails.
export async function englishAuthorName(key: string | null | undefined, name: string) {
  if (!key || isLatin(name)) return name;
  try {
    await refreshAuthor(key);
    const author = await prisma.author.findUnique({ where: { key }, select: { name: true } });
    return author?.name || name;
  } catch {
    return name;
  }
}

// A book saved with its author in another script gets the English name
// when it's opened. Returns the new name, or undefined if nothing changed.
export async function tidyAuthor(book: Pick<Book, "id" | "author" | "authorKey">) {
  if (!book.authorKey || isLatin(book.author)) return undefined;
  const author = await englishAuthorName(book.authorKey, book.author);
  if (author === book.author) return undefined;
  await prisma.book.update({ where: { id: book.id }, data: { author } });
  return author;
}

// Search results with English titles and author names, for showing and
// adding. Each author in another script is looked up once.
export async function inEnglish<
  T extends WithEnglishEdition & { title?: string; author_name?: string[]; author_key?: string[] },
>(docs: T[]): Promise<T[]> {
  const names = new Map<string, Promise<string>>();
  return Promise.all(
    docs.map(async (doc) => {
      const title =
        typeof doc.title === "string" ? englishTitle(doc.title, doc.editions?.docs?.[0]) : doc.title;
      // The work's own title too, for the catalog (see catalogTitle)
      const work_title = doc.title;
      const [first, ...rest] = doc.author_name ?? [];
      const key = doc.author_key?.[0];
      if (!first || !key || isLatin(first)) return { ...doc, title, work_title };
      let name = names.get(key);
      if (!name) {
        name = englishAuthorName(key, first);
        names.set(key, name);
      }
      return { ...doc, title, work_title, author_name: [await name, ...rest] };
    }),
  );
}

const SEARCH_FIELDS =
  `key,title,author_name,cover_i,first_publish_year,number_of_pages_median,subject,first_sentence,author_key,isbn,edition_count,${ENGLISH_EDITION_FIELDS}`;

interface Found {
  title: string | null;
  author: string | null;
  key: string | null;
  cover: string | null;
  datePublished: string | null;
  pageCount: number | null;
  subjects: string | null;
  publisher: string | null;
  firstSentence: string | null;
  authorKey: string | null;
  isbn: string | null;
}

// Open Library's best match for a book: by ISBN when there is one, else
// by title and author. Null when it has nothing.
export async function lookupWork(
  book: {
    title: string;
    author: string;
    isbn?: string | null;
    openLibraryKey?: string | null;
  },
  timeoutMs = TIMEOUT_MS,
): Promise<Found | null> {
  const query = book.openLibraryKey
    ? `q=${encodeURIComponent(`key:"${book.openLibraryKey}"`)}`
    : book.isbn
      ? `q=${encodeURIComponent(`isbn:${book.isbn}`)}`
      : `title=${encodeURIComponent(book.title)}&author=${encodeURIComponent(book.author)}`;
  const data = await getJson(
    `https://openlibrary.org/search.json?${query}&limit=1&${ENGLISH_EDITION_PARAMS}&fields=${SEARCH_FIELDS}`,
    timeoutMs,
  );
  const doc = data.docs?.[0];
  if (!doc) return null;
  const name = doc.author_name?.[0];
  const title = typeof doc.title === "string" ? englishTitle(doc.title, doc.editions?.docs?.[0]) : null;
  const author = name ? await englishAuthorName(doc.author_key?.[0], name) : null;
  await rememberSearchResults([{ ...doc, title, work_title: doc.title, author_name: author ? [author] : [] }]);
  return {
    title,
    author,
    key: typeof doc.key === "string" ? doc.key : null,
    cover: doc.cover_i ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg` : null,
    datePublished: doc.first_publish_year ? String(doc.first_publish_year) : null,
    pageCount: doc.number_of_pages_median ?? null,
    subjects: cleanSubjects(doc.subject).join(", ") || null,
    publisher: editionPublisher(doc),
    firstSentence: pickFirstSentence(doc.first_sentence),
    authorKey: doc.author_key?.[0] ?? null,
    isbn: Array.isArray(doc.isbn) ? (doc.isbn.find((n: string) => n.length === 13) ?? doc.isbn[0] ?? null) : null,
  };
}

// What's read from a copy on someone's shelf to stand in for Open
// Library's lookup
const COPY_FIELDS = {
  title: true,
  author: true,
  cover: true,
  openLibraryKey: true,
  datePublished: true,
  pageCount: true,
  subjects: true,
  publisher: true,
  firstSentence: true,
  authorKey: true,
  isbn: true,
  body: true,
} as const;

type Copy = Pick<Book, keyof typeof COPY_FIELDS>;

// A copy, as Open Library's lookup would give it
function foundIn(copy: Copy): Found {
  return {
    title: copy.title,
    author: copy.author || null,
    key: copy.openLibraryKey,
    // A cover pasted from elsewhere is that owner's own
    cover: isOpenLibraryCover(copy.cover) ? copy.cover : null,
    datePublished: copy.datePublished,
    pageCount: copy.pageCount,
    subjects: copy.subjects,
    publisher: copy.publisher,
    firstSentence: copy.firstSentence,
    authorKey: copy.authorKey,
    isbn: copy.isbn,
  };
}

// What Stacks already knows of the book with this ISBN, either way of
// writing it: a copy someone has whose work is known, with the catalog's
// record of that work to fill any gaps. Null when no one has it.
export async function knownByIsbn(isbn: string): Promise<Found | null> {
  const forms = isbnForms(isbn);
  if (forms.length === 0) return null;
  const copy = await prisma.book.findFirst({
    where: { isbn: { in: forms }, openLibraryKey: { not: null }, title: { not: "" } },
    select: COPY_FIELDS,
    // One whose details were looked up, the latest, first
    orderBy: [{ detailsFetchedAt: { sort: "desc", nulls: "last" } }, { createdAt: "asc" }],
  });
  if (!copy?.openLibraryKey) return null;
  const work = await prisma.catalogBook.findUnique({ where: { key: copy.openLibraryKey } });
  const found = foundIn(copy);
  return {
    ...found,
    author: found.author ?? work?.author ?? null,
    cover: found.cover ?? (work?.coverId ? `https://covers.openlibrary.org/b/id/${work.coverId}-L.jpg` : null),
    datePublished: found.datePublished ?? (work?.year ? String(work.year) : null),
    pageCount: found.pageCount ?? work?.pages ?? null,
    subjects: found.subjects ?? work?.subjects ?? null,
    publisher: found.publisher ?? work?.publisher ?? null,
  };
}

// A scanned or typed ISBN's book: from a copy already in Stacks when
// there is one, so Open Library is asked only about books new to Stacks
export async function lookupIsbn(isbn: string, timeoutMs = TIMEOUT_MS) {
  const known = (await knownByIsbn(isbn)) ?? (await lookupWork({ title: "", author: "", isbn }, timeoutMs));
  return known?.title ? known : newEdition(isbn, timeoutMs);
}

// A book by an ISBN Open Library doesn't have. It often has the book all
// the same, under an earlier edition's ISBN: Google says what the book is,
// and Open Library is asked for it by title and author. When it hasn't got
// the book at all, what Google knows will do.
async function newEdition(isbn: string, timeoutMs: number): Promise<Found | null> {
  const book = await googleBookByIsbn(isbn);
  if (!book) return null;
  if (book.author) {
    const work = await lookupWork({ title: book.title, author: book.author }, timeoutMs);
    if (work?.title && sameTitleAndAuthor(work, book)) return work;
  }
  return { ...book, author: book.author || null, key: null, cover: null, firstSentence: null, authorKey: null, isbn };
}

// Subtitles come and go between the two; the title and surname must agree
function sameTitleAndAuthor(work: Found, book: { title: string; author: string }) {
  const main = (title: string) => simple(title.split(":")[0]);
  const surname = (name: string) => simple(name.trim().split(/\s+/).pop() ?? "");
  return (
    main(work.title ?? "") !== "" &&
    main(work.title ?? "") === main(book.title) &&
    surname(work.author ?? "") === surname(book.author)
  );
}

// Another copy of this book whose details were already looked up: the
// same work, or for a book whose work isn't known, the same ISBN. One
// with a description, if any has one.
async function lookedUpCopy(book: Pick<Book, "id" | "openLibraryKey" | "isbn">) {
  const forms = book.isbn ? isbnForms(book.isbn) : [];
  const same = book.openLibraryKey
    ? { openLibraryKey: book.openLibraryKey }
    : forms.length
      ? { isbn: { in: forms }, openLibraryKey: { not: null } }
      : null;
  if (!same) return null;
  const copies = await prisma.book.findMany({
    where: { ...same, id: { not: book.id }, detailsFetchedAt: { not: null } },
    select: COPY_FIELDS,
    orderBy: { detailsFetchedAt: "desc" },
    take: 5,
  });
  return copies.find((copy) => copy.body) ?? copies[0] ?? null;
}

// Every cover Open Library has for a book: the work's own, then its
// editions', newest-listed first. For the owner to pick from. Someone
// clicked for this, so it waits out a slow Open Library; a book whose
// work is known skips the search and asks for the work and its
// editions at once.
export async function findCovers(book: {
  title: string;
  author: string;
  isbn?: string | null;
  openLibraryKey?: string | null;
}) {
  const ids: number[] = [];
  const take = (covers: unknown) => {
    if (!Array.isArray(covers)) return;
    for (const id of covers) if (typeof id === "number" && id > 0) ids.push(id);
  };
  let key = book.openLibraryKey ?? null;

  if (key) {
    const [work, editions] = await Promise.all([
      getJson(`https://openlibrary.org${key}.json`, PATIENT_MS).catch(() => null),
      getJson(`https://openlibrary.org${key}/editions.json?limit=50`, PATIENT_MS).catch(() => null),
    ]);
    if (!work && !editions) throw new Error("Open Library didn't answer");
    take(work?.covers);
    for (const edition of editions?.entries ?? []) take(edition.covers);
  } else {
    const query = book.isbn
      ? `q=${encodeURIComponent(`isbn:${book.isbn}`)}`
      : `title=${encodeURIComponent(book.title)}&author=${encodeURIComponent(book.author)}`;
    const data = await getJson(`https://openlibrary.org/search.json?${query}&limit=3&fields=key,cover_i`, PATIENT_MS);
    const docs: { key?: string; cover_i?: number }[] = data.docs ?? [];
    for (const doc of docs) if (doc.cover_i) ids.push(doc.cover_i);
    key = docs[0]?.key ?? null;
    if (key) {
      try {
        const editions = await getJson(`https://openlibrary.org${key}/editions.json?limit=50`, PATIENT_MS);
        for (const edition of editions.entries ?? []) take(edition.covers);
      } catch {
        // The search's covers are still something
      }
    }
  }

  return [...new Set(ids)].slice(0, 18).map((id) => ({
    id,
    thumb: `https://covers.openlibrary.org/b/id/${id}-M.jpg`,
    full: `https://covers.openlibrary.org/b/id/${id}-L.jpg`,
  }));
}

// Everything the work page shows about a book that's on no one's shelf
// yet: the search record for it, its description, and its author with
// bio. Null when Open Library doesn't know the key.
// Throws when Open Library didn't answer, which is not the same as not
// knowing the book.
export async function lookupWorkPage(key: string) {
  const found = await lookupWork({ title: "", author: "", openLibraryKey: key }, PATIENT_MS);
  if (!found || !found.title) return null;
  const [description] = await Promise.all([
    fetchDescription(key, PATIENT_MS),
    found.authorKey ? refreshAuthor(found.authorKey, PATIENT_MS).catch(() => undefined) : undefined,
  ]);
  const authorDetails = found.authorKey ? await getAuthor(found.authorKey) : null;
  return { ...found, key, description, authorDetails };
}

// A work's description, which the search results don't carry
export async function fetchDescription(key: string, timeoutMs = TIMEOUT_MS): Promise<string> {
  try {
    const work = await getJson(`https://openlibrary.org${key}.json`, timeoutMs);
    return textValue(work.description) ?? "";
  } catch {
    return "";
  }
}

// Fills in whatever a book is missing (cover, description, details, the
// opening line, the author) from Open Library, and remembers it was
// looked up. Leaves what the owner already has alone. Another copy of
// the same book that was looked up already answers instead, unless this
// is someone refreshing the book, which goes to Open Library.
export async function fillInBook(
  bookId: Book["id"],
  timeoutMs = TIMEOUT_MS,
  { fresh = false } = {},
) {
  const book = await prisma.book.findUnique({
    where: { id: bookId },
    select: {
      id: true,
      title: true,
      author: true,
      cover: true,
      coverPicked: true,
      body: true,
      isbn: true,
      openLibraryKey: true,
      datePublished: true,
      pageCount: true,
      subjects: true,
      publisher: true,
    },
  });
  if (!book) return;
  // A look-up can take a while, and its owner may be editing meanwhile:
  // what's found goes in only where nothing has changed since
  const save = async (found: Partial<typeof book>, rest: Prisma.BookUpdateInput = {}) => {
    const now = await prisma.book.findUnique({ where: { id: book.id } });
    if (!now) return false;
    const unchanged = Object.entries(found).filter(
      ([field]) => now[field as keyof typeof found] === book[field as keyof typeof found],
    );
    await prisma.book.update({
      where: { id: book.id },
      data: { ...Object.fromEntries(unchanged), ...rest },
    });
    return true;
  };

  try {
    const copy = fresh ? null : await lookedUpCopy(book);
    const found = copy ? foundIn(copy) : await lookupWork(book, timeoutMs);
    const key = book.openLibraryKey ?? found?.key ?? null;
    // The description and the author don't depend on each other. A copy
    // brings its description, and its author was kept when it was looked up.
    const [description] = await Promise.all([
      book.body ? "" : copy ? copy.body : key ? fetchDescription(key, timeoutMs) : "",
      !copy && found?.authorKey ? refreshAuthor(found.authorKey, timeoutMs) : undefined,
    ]);

    // Open Library had no description or subjects for it: Google Books
    // often does
    const subjects = book.subjects ?? found?.subjects ?? null;
    const google =
      (!book.body && !description) || !subjects
        ? await googleBooksDetails(
            { title: book.title, author: book.author, isbn: book.isbn ?? found?.isbn },
            timeoutMs,
          )
        : null;

    // A cover made from the ISBN is kept by its edition's cover ID, which
    // Open Library doesn't rate limit; if the edition has no picture, the
    // work's cover stands in
    let cover = book.cover;
    const byIsbn = cover ? isbnCoverParts(cover) : null;
    if (byIsbn) {
      const id = await editionCoverId(byIsbn.isbn);
      if (id) cover = `https://covers.openlibrary.org/b/id/${id}-${byIsbn.size}.jpg`;
      else if (id === null && found?.cover) cover = found.cover;
    } else if (!cover && found?.cover) {
      cover = found.cover;
    }
    // Its edition or work only now known: a cover someone picked for it
    // takes over from Open Library's, unless its owner chose that one
    if (!cover || !book.coverPicked) {
      cover = await withSharedCover(cover, {
        isbn: book.isbn ?? found?.isbn,
        openLibraryKey: key,
      });
    }

    const saved = await save(
      {
        cover,
        body: book.body || description || google?.description || "",
        openLibraryKey: key,
        isbn: book.isbn ?? found?.isbn ?? null,
        datePublished: book.datePublished ?? found?.datePublished ?? null,
        pageCount: book.pageCount ?? found?.pageCount ?? null,
        subjects: subjects ?? google?.subjects ?? null,
        publisher: book.publisher ?? found?.publisher ?? null,
      },
      {
        firstSentence: found?.firstSentence ?? null,
        authorKey: found?.authorKey ?? null,
        detailsFetchedAt: new Date(),
      },
    );
    if (!saved) return;
    // Its work only now known: marks made on it elsewhere come along
    if (key && key !== book.openLibraryKey) await adoptWorkNotes(book.id);
  } catch {
    // Open Library unreachable or slow; the rest is left for the next
    // visit. Google Books may still have the description or subjects.
    if (book.body && book.subjects) return;
    const google = await googleBooksDetails(
      { title: book.title, author: book.author, isbn: book.isbn },
      timeoutMs,
    );
    if (!google?.description && !google?.subjects) return;
    await save({
      body: book.body || google.description || "",
      subjects: book.subjects ?? google.subjects ?? null,
    });
  }
}

// After an import: fill in the new books a few at a time, in the
// background, so the import itself stays quick
export async function fillInBooks(
  bookIds: Book["id"][],
  concurrency = 3,
  { fresh = false, timeoutMs = TIMEOUT_MS, afterEach }: {
    fresh?: boolean;
    timeoutMs?: number;
    afterEach?: (id: Book["id"]) => Promise<void> | void;
  } = {},
) {
  const queue = [...bookIds];
  const worker = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      await fillInBook(id, timeoutMs, { fresh });
      await afterEach?.(id);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
}

// Looks up a book's details once, then remembers it. Failures are quiet:
// the page shows what it has and tries again next time.
// A book's first look-up, started by its page and finished in the
// background, so the page never waits on Open Library. A second visit
// while it's under way joins the first rather than starting another.
const filling = new Map<string, Promise<void>>();

export function fillInBookOnce(bookId: Book["id"]) {
  let pending = filling.get(bookId);
  if (!pending) {
    pending = fillInBook(bookId, PATIENT_MS).finally(() => filling.delete(bookId));
    filling.set(bookId, pending);
  }
  return pending;
}

export async function ensureBookDetails(
  book: Pick<Book, "id" | "detailsFetchedAt">,
  { force = false } = {},
) {
  if (book.detailsFetchedAt && !force) return;
  await fillInBook(book.id, TIMEOUT_MS, { fresh: force });
}

export function getAuthor(key: string | null) {
  if (!key) return null;
  return prisma.author.findUnique({ where: { key } });
}

import { isbnForms } from "~/isbn";
import {
  googleBooksDetails,
  googleCovers,
  simple,
} from "~/models/google-books.server";
import {
  openLibraryJson,
  SEARCH_MAX_AGE_MS,
} from "~/models/openlibrary-cache.server";
import { suggestTitle } from "~/title-suggestion";
import {
  cleanSubjects,
  isCollection,
  isKnockoff,
  tidyTitle,
  type SearchDoc,
} from "~/utils";

// What could put a catalog book right, gathered for an admin to look over:
// details and covers from Open Library's other listings of the same book
// (it often has several, one of them better kept) and from Google Books.
// Nothing here is saved until they say so.

const TIMEOUT_MS = 8000;

export type DetailField =
  | "title"
  | "author"
  | "year"
  | "pages"
  | "publisher"
  | "subjects";

export interface CatalogSuggestion {
  // What's missing, or a title with clutter in it, from a listing that's
  // surely this book
  details: Partial<Record<DetailField, string>>;
  // A fuller title a similar listing goes by, which may be another book
  otherTitle: string | null;
  // Each as the cover field takes it (a link, or an Open Library cover
  // ID), with a small one to show
  covers: { field: string; thumb: string }[];
}

export interface Listing extends SearchDoc {
  key?: string;
  isbn?: string[];
  first_publish_year?: number;
  number_of_pages_median?: number;
  subject?: string[];
}

export interface SuggestionBook {
  key: string;
  title: string;
  author: string | null;
  year: number | null;
  pages: number | null;
  publisher: string | null;
  subjects: string | null;
}

// Listings name their edition in the title: not a fuller title of the book
const EDITION_TITLE = /\b(edition|bilingual|board book|big book|book and|box|set|pack|cd|audio)\b|\//i;

async function listings(query: string): Promise<Listing[]> {
  const fields =
    "key,title,author_name,cover_i,first_publish_year,number_of_pages_median,publisher,subject,isbn,edition_count";
  const found = await openLibraryJson(
    `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=10&fields=${fields}`,
    { timeoutMs: TIMEOUT_MS, maxAgeMs: SEARCH_MAX_AGE_MS },
  ).catch(() => null);
  return Array.isArray(found?.docs) ? found.docs : [];
}

// A title as it reads: some listings put the author under it, after a line
// break ("There Was An Old Lady\r\n   Kate Toms")
const plain = (title: string, author: string) =>
  tidyTitle(title.trim().split(/\s*[\r\n]+\s*/)[0], author).replace(/\s+/g, " ");

const surname = (author: string | null | undefined) =>
  simple(author?.trim().split(/\s+/).pop() ?? "");

// Sorts Open Library's listings by how surely they're this book: the same
// ISBN, or the same title and author, against a title that starts the same
// from the same author and publisher
export function sortListings(
  book: SuggestionBook,
  isbns: string[],
  docs: Listing[],
) {
  const forms = new Set(isbns.flatMap(isbnForms));
  const title = simple(plain(book.title, book.author ?? ""));
  const by = surname(book.author);
  const publisher = simple(book.publisher ?? "");
  const sure: Listing[] = [];
  const near: Listing[] = [];
  const seen = new Set<string>();
  for (const doc of docs) {
    if (!doc.key || seen.has(doc.key) || !doc.title) continue;
    seen.add(doc.key);
    if (isKnockoff(doc) || isCollection(doc)) continue;
    if (doc.isbn?.some((isbn) => forms.has(isbn))) {
      sure.push(doc);
      continue;
    }
    if (!by || !doc.author_name?.some((name) => simple(name).includes(by)))
      continue;
    const theirs = simple(plain(doc.title, book.author ?? ""));
    if (!theirs || !title) continue;
    if (theirs === title) sure.push(doc);
    else if (
      theirs.startsWith(title) &&
      publisher &&
      doc.publisher?.some((name) => simple(name) === publisher)
    )
      near.push(doc);
  }
  return { sure, near };
}

export async function suggestFix(
  book: SuggestionBook,
  isbns: string[],
): Promise<CatalogSuggestion> {
  const author = book.author ?? "";
  // Without the brackets and such that would throw a search off
  const plainTitle = plain(book.title, author);
  const asked = { title: plainTitle, author, isbn: isbns[0] };
  const [byTitle, byIsbn, google, googleDetails] = await Promise.all([
    listings(`${plainTitle} ${author}`.replace(/[^\p{L}\p{N}' ]/gu, " ").trim()),
    // Copies' own ISBNs can be filed under another work
    Promise.all(isbns.slice(0, 2).map((isbn) => listings(`isbn:${isbn}`))),
    googleCovers(asked).catch(() => []),
    book.subjects ? null : googleBooksDetails(asked, TIMEOUT_MS),
  ]);
  const { sure, near } = sortListings(book, isbns, [
    ...byIsbn.flat(),
    ...byTitle,
  ]);

  const details: CatalogSuggestion["details"] = {};
  const tidied = suggestTitle(plainTitle, author) ?? plainTitle;
  if (tidied !== book.title) details.title = tidied;
  const fill = (field: DetailField, value: string | number | null | undefined) => {
    if (!book[field] && value) details[field] = String(value);
  };
  const first = <T>(pick: (doc: Listing) => T | undefined) =>
    sure.map(pick).find(Boolean);
  fill("author", first((doc) => doc.author_name?.[0]));
  fill("year", first((doc) => doc.first_publish_year));
  fill("pages", first((doc) => doc.number_of_pages_median));
  fill("publisher", first((doc) => doc.publisher?.[0]));
  fill(
    "subjects",
    first((doc) =>
      // Other languages' subjects come mixed in ("Päron")
      cleanSubjects(
        doc.subject?.filter((subject) => /^[ -~’]+$/.test(subject)),
      ).join(", "),
    ) ||
      googleDetails?.subjects,
  );

  const otherTitle =
    near
      .map((doc) => plain(doc.title ?? "", author))
      .find((title) => !EDITION_TITLE.test(title)) ?? null;

  return {
    details,
    otherTitle,
    covers: [
      ...google.map((cover) => ({ field: cover.full, thumb: cover.thumb })),
      ...[...new Set([...sure, ...near].map((doc) => doc.cover_i))]
        .filter((id): id is number => typeof id === "number" && id > 0)
        .map((id) => ({
          field: String(id),
          thumb: `https://covers.openlibrary.org/b/id/${id}-M.jpg`,
        })),
    ].slice(0, 8),
  };
}

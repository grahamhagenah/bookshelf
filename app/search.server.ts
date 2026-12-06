import { catalogCandidates, rememberSearchResults, searchResultsWithFixes } from "~/models/catalog.server";
import {
  openLibraryJson,
  SEARCH_MAX_AGE_MS,
} from "~/models/openlibrary-cache.server";
import { inEnglish } from "~/models/openlibrary.server";
import { sharedCoversForWorks } from "~/models/shared-cover.server";
import type { getWantToReadWorks } from "~/models/wish.server";
import { ENGLISH_EDITION_FIELDS, ENGLISH_EDITION_PARAMS, tidySearchResults } from "~/utils";
import { sameWork } from "~/works";

// Searching Open Library for the search page. The page itself comes
// straight away; these results are fetched by it afterwards, so a slow
// Open Library shows as a wait, not a blank page.

export const RESULTS_PER_PAGE = 20;

export interface OpenLibraryBook {
  title: string;
  author_name?: string[];
  author_key?: string[];
  cover_i?: number;
  first_publish_year?: number;
  number_of_pages_median?: number;
  subject?: string[];
  editions?: {
    docs?: { title?: string; language?: string[]; publisher?: string[] }[];
  };
  key?: string;
  language?: string[];
  publisher?: string[];
  edition_count?: number;
}

export interface OpenLibraryResponse {
  docs: OpenLibraryBook[];
  numFound: number;
}


export interface OpenLibraryResults {
  // Which search these are for, so stale answers are told from fresh
  key: string;
  docs: OpenLibraryBook[];
  numFound: number;
  totalPages: number;
  // Results already on the want-to-read list, by work key
  wantKeys: string[];
  // Covers people picked over Open Library's, by work key
  covers: Record<string, string>;
  // Open Library didn't answer, which is not the same as no matches
  failed: boolean;
}

export const NO_RESULTS: Omit<OpenLibraryResults, "key"> = { docs: [], numFound: 0, totalPages: 0, wantKeys: [], covers: {}, failed: false };

// Open Library can take ten seconds or more on a slow day. The page is
// already up by then, so the wait is shown, not hidden.
const SEARCH_TIMEOUT_MS = 12000;

// Open Library's address for one page of a search. The search box's
// suggestions ask for the first page of the plain search by this same
// address, so by the time Enter is pressed its answer is kept, or on its
// way and joined, rather than asked for again.
export function openLibrarySearchUrl({
  query,
  searchType = "all",
  language = "",
  page = 1,
}: {
  query: string;
  searchType?: string;
  language?: string;
  page?: number;
}) {
  // Explicitly request the fields we need
  const fields = [
    "title",
    "author_name",
    "author_key",
    "cover_i",
    "first_publish_year",
    "number_of_pages_median",
    "subject",
    "key",
    "language",
    // To tell a book from the summaries and box sets sold around it
    "publisher",
    "edition_count",
    ENGLISH_EDITION_FIELDS,
  ].join(",");

  const trimmed = query.trim();
  // Open Library uses "language:code" syntax within the query
  const fullQuery = language ? `${trimmed} language:${language}` : trimmed;
  let searchQuery: string;
  switch (searchType) {
    case "title":
      searchQuery = `title=${encodeURIComponent(fullQuery)}`;
      break;
    case "author":
      // language:xxx doesn't work well with author=, so it goes in q=
      searchQuery = language
        ? `q=${encodeURIComponent(`author:${trimmed} language:${language}`)}`
        : `author=${encodeURIComponent(trimmed)}`;
      break;
    default:
      searchQuery = `q=${encodeURIComponent(fullQuery)}`;
  }
  const offset = (page - 1) * RESULTS_PER_PAGE;
  return `https://openlibrary.org/search.json?${searchQuery}&limit=${RESULTS_PER_PAGE}&offset=${offset}&${ENGLISH_EDITION_PARAMS}&fields=${fields}`;
}

export async function searchOpenLibrary({
  query,
  searchType,
  language,
  page,
  wishes,
}: {
  query: string;
  searchType: string;
  language: string;
  page: number;
  wishes: Awaited<ReturnType<typeof getWantToReadWorks>>;
}): Promise<Omit<OpenLibraryResults, "key">> {
  let data: OpenLibraryResponse;
  try {
    const body = await openLibraryJson(
      openLibrarySearchUrl({ query, searchType, language, page }),
      { timeoutMs: SEARCH_TIMEOUT_MS, maxAgeMs: SEARCH_MAX_AGE_MS },
    );
    if (!Array.isArray(body.docs)) throw new Error("Open Library answered without results");
    data = { ...body, docs: tidySearchResults(await inEnglish(body.docs)) };
    await rememberSearchResults(data.docs);
    data.docs = await searchResultsWithFixes(data.docs);
  } catch {
    // Slow, down, or a query it rejects ("the"): say so
    return { ...NO_RESULTS, failed: true };
  }

  const wantKeys = data.docs
    .filter(
      (doc) =>
        doc.key &&
        wishes.some((wish) => sameWork(wish, { title: doc.title, openLibraryKey: doc.key })),
    )
    .map((doc) => doc.key as string);

  return {
    docs: data.docs,
    numFound: data.numFound,
    totalPages: Math.ceil(data.numFound / RESULTS_PER_PAGE),
    wantKeys,
    covers: await sharedCoversForWorks(data.docs.map((doc) => doc.key)),
    failed: false,
  };
}

// Books Stacks already knows that match, from its own catalog of what
// people have searched for and shelved: shown at once, while Open Library
// is still being asked. Only for a plain first-page search, where they're
// what Open Library's first page would lead with anyway.
const KNOWN_LIMIT = 5;
const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];

export async function knownBooks({
  query,
  searchType,
  language,
  page,
  wishes,
}: {
  query: string;
  searchType: string;
  language: string;
  page: number;
  wishes: Awaited<ReturnType<typeof getWantToReadWorks>>;
}): Promise<Pick<OpenLibraryResults, "docs" | "wantKeys" | "covers">> {
  const typed = words(query);
  if (!typed.length || page !== 1 || language || searchType === "author") return { docs: [], wantKeys: [], covers: {} };
  const candidates = await catalogCandidates(typed);
  // Every typed word starts a word of the title (or, searching both, the author)
  const matching = candidates.filter((entry) => {
    const haystack = words(searchType === "title" ? entry.title : `${entry.title} ${entry.author ?? ""}`);
    return typed.every((word) => haystack.some((candidate) => candidate.startsWith(word)));
  });
  const docs = tidySearchResults(
    matching.map(
      (entry): OpenLibraryBook => ({
        key: entry.key,
        title: entry.title,
        author_name: entry.author ? [entry.author] : [],
        cover_i: entry.coverId ?? undefined,
        first_publish_year: entry.year ?? undefined,
        number_of_pages_median: entry.pages ?? undefined,
        subject: entry.subjects ? entry.subjects.split(",").map((subject) => subject.trim()) : undefined,
        publisher: entry.publisher ? [entry.publisher] : undefined,
        // Where the results read their publisher from
        editions: entry.publisher ? { docs: [{ publisher: [entry.publisher], language: ["eng"] }] } : undefined,
        edition_count: entry.editions ?? undefined,
      }),
    ),
  ).slice(0, KNOWN_LIMIT);
  return {
    docs,
    wantKeys: docs
      .filter((doc) => doc.key && wishes.some((wish) => sameWork(wish, { title: doc.title, openLibraryKey: doc.key })))
      .map((doc) => doc.key as string),
    covers: await sharedCoversForWorks(docs.map((doc) => doc.key)),
  };
}

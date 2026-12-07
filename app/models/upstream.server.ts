import { ENGLISH_EDITION_FIELDS, ENGLISH_EDITION_PARAMS } from "~/utils";

import { fromSearchResult } from "./catalog.server";
import { openLibraryJson } from "./openlibrary-cache.server";
import { inEnglish, PATIENT_MS } from "./openlibrary.server";

// Open Library's own version of a work as its search gives it now, to set a
// hand fix against. Fresh for an hour, so a fix made there shows soon.
const FIELDS = `key,title,author_name,author_key,cover_i,first_publish_year,number_of_pages_median,subject,edition_count,${ENGLISH_EDITION_FIELDS}`;
const HOUR = 60 * 60 * 1000;

export async function openLibraryVersion(key: string) {
  const data = await openLibraryJson<{ docs?: Record<string, unknown>[] }>(
    `https://openlibrary.org/search.json?q=${encodeURIComponent(`key:${key}`)}&limit=1&${ENGLISH_EDITION_PARAMS}&fields=${FIELDS}`,
    { timeoutMs: PATIENT_MS, maxAgeMs: HOUR },
  );
  const doc = data.docs?.find((found) => found.key === key);
  if (!doc) return null;
  // In English, as Stacks takes it, so only the hand fix differs
  const [english] = await inEnglish([doc]);
  return fromSearchResult(english);
}

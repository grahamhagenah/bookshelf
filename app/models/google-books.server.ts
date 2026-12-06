import { cleanSubjects } from "~/utils";

// A second source for what Open Library often lacks: a description and
// subjects for newer books, small presses and translations. Asked only
// when Open Library came up empty, and only with a key of our own
// (GOOGLE_BOOKS_API_KEY): without one, Google counts every request
// against a shared daily quota that is usually used up.
const TIMEOUT_MS = 4000;

export interface GoogleDetails {
  description: string | null;
  subjects: string | null;
}

// How the last request to Google went, for the dashboard: an HTTP status
// (200 fine, 400/403 a key Google won't take, 429 out of quota), or
// "unreachable"
let lastAnswer: { at: Date; status: number | "unreachable" } | null = null;

export function googleBooksStatus() {
  return { configured: Boolean(process.env.GOOGLE_BOOKS_API_KEY), last: lastAnswer };
}

// Google's descriptions carry a little HTML (<p>, <br>, <b>); keep the prose
export function plainDescription(html: string) {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Categories come as paths ("Fiction / Fantasy / General"): each step is
// a subject, apart from the catch-alls
export function categorySubjects(categories: unknown) {
  if (!Array.isArray(categories)) return null;
  const parts = categories
    .filter((category): category is string => typeof category === "string")
    .flatMap((category) => category.split("/"))
    .map((part) => part.trim())
    .filter((part) => part && !/^(general|other)$/i.test(part));
  return cleanSubjects(parts).join(", ") || null;
}

const simple = (text: string) =>
  text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");

// A search by title can land on another book: keep it only if the title
// and the author's surname agree
function sameBook(
  info: { title?: unknown; authors?: unknown },
  book: { title: string; author: string },
) {
  const title = typeof info.title === "string" ? simple(info.title) : "";
  const wanted = simple(book.title.split(":")[0]);
  if (!title || !wanted || !(title.startsWith(wanted) || wanted.startsWith(title)))
    return false;
  const surname = simple(book.author.trim().split(/\s+/).pop() ?? "");
  if (!surname) return true;
  const authors = Array.isArray(info.authors) ? info.authors.join(" ") : "";
  return simple(authors).includes(surname);
}

interface Volume { id?: string; volumeInfo?: Record<string, unknown> }

async function googleJson(url: string, timeoutMs: number) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  lastAnswer = { at: new Date(), status: response.status };
  return response.ok ? ((await response.json()) as Record<string, unknown>) : null;
}

export async function googleBooksDetails(
  book: { title: string; author: string; isbn?: string | null },
  timeoutMs = TIMEOUT_MS,
): Promise<GoogleDetails | null> {
  const key = process.env.GOOGLE_BOOKS_API_KEY;
  if (!key) return null;
  const search = (query: string) =>
    googleJson(
      `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=3&printType=books&key=${encodeURIComponent(key)}`,
      timeoutMs,
    );
  const byTitle = `intitle:${book.title}${book.author ? ` inauthor:${book.author}` : ""}`;
  try {
    // By ISBN first; Google doesn't know every edition's, so then by title
    let volumes: Volume[] = [];
    if (book.isbn) volumes = ((await search(`isbn:${book.isbn}`))?.items as Volume[] | undefined) ?? [];
    const byIsbn = volumes.length > 0;
    if (!byIsbn) volumes = ((await search(byTitle))?.items as Volume[] | undefined) ?? [];
    const found = volumes
      .filter((volume): volume is Volume & { volumeInfo: Record<string, unknown> } => Boolean(volume.volumeInfo))
      // An ISBN names the book; a title search has to be checked
      .filter((volume) => byIsbn || sameBook(volume.volumeInfo, book));
    if (!found.length) return null;

    // The first result with a description, and the first with categories,
    // which aren't always the same edition
    const withText = found.find((volume) => typeof volume.volumeInfo.description === "string");
    let description = withText ? plainDescription(withText.volumeInfo.description as string) : "";
    let subjects =
      found.map((volume) => categorySubjects(volume.volumeInfo.categories)).find(Boolean) ?? null;

    // Search results carry only a book's broad category ("Fiction"), which
    // says nothing; its own record has the full ones ("Fiction / Family
    // Life / Siblings"), and sometimes a description the search left out
    const first = found[0];
    if ((!subjects || !description) && first.id) {
      const full = await googleJson(
        `https://www.googleapis.com/books/v1/volumes/${encodeURIComponent(first.id)}?key=${encodeURIComponent(key)}`,
        timeoutMs,
      );
      const info = (full?.volumeInfo ?? {}) as Record<string, unknown>;
      subjects ??= categorySubjects(info.categories);
      if (!description && typeof info.description === "string") description = plainDescription(info.description);
    }
    return { description: description || null, subjects };
  } catch {
    lastAnswer = { at: new Date(), status: "unreachable" };
    // Slow, unreachable or over quota: Open Library's answer stands
    return null;
  }
}

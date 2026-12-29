// Telling whether two records are the same book, without a database

// "The Fellowship of the Ring (The Lord of the Rings, #1)" and "the
// fellowship of the ring" are the same book. Letters of every alphabet
// count: a title in Russian or Japanese is as much a title as an English
// one, and one with no letters at all is only itself.
export function normalizeTitle(title: string) {
  const bare = unaccented(title.toLowerCase())
    .replace(/\s*\([^)]*\)\s*$/, "")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
  return bare || title.trim().toLowerCase();
}

// "é" as "e", for Latin and Greek letters. Elsewhere a mark makes another
// letter (й isn't и), so it stays.
const unaccented = (text: string) =>
  text
    .normalize("NFD")
    .replace(/([a-z\u0370-\u03ff])[\u0300-\u036f]+/g, "$1")
    .normalize("NFC");

// Text as it's searched: no capitals, accents or apostrophes, so "cafe"
// finds Café and a phone's curly ’ finds a straight '
const searchable = (text: string) =>
  unaccented(text.toLowerCase())
    .replace(/['’‘`]/g, "")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();

// Whether every typed word is somewhere in a book's title or author, in
// any order: "hobbit tolkien" finds The Hobbit. Nothing typed finds
// everything; only punctuation finds nothing.
export function matchesSearch(
  query: string,
  book: { title: string; author?: string | null },
) {
  if (!query.trim()) return true;
  const words = searchable(query).split(" ").filter(Boolean);
  const text = searchable(`${book.title} ${book.author ?? ""}`);
  return words.length > 0 && words.every((word) => text.includes(word));
}

export interface Work {
  title: string;
  openLibraryKey?: string | null;
  isbn?: string | null;
  // When both are known, two books that only share a title are told apart
  author?: string | null;
}

// Whether two authors can't be the same: not a word in common, however
// each is written ("Larkin, Philip"). Unknown, or in different alphabets,
// there's no telling.
function differentAuthors(a?: string | null, b?: string | null) {
  const names = (author?: string | null) =>
    normalizeTitle(author ?? "").split(" ").filter((word) => word.length > 1);
  const [one, other] = [names(a), names(b)];
  if (!one.length || !other.length) return false;
  if (one[0] === "unknown" || other[0] === "unknown") return false;
  const latin = (words: string[]) => /[a-z]/.test(words.join(""));
  if (latin(one) !== latin(other)) return false;
  return !one.some((word) => other.includes(word));
}

// Two records describe the same book when they share a work key or ISBN,
// or failing those, a title (and no two different authors). Different ISBNs prove nothing: every edition
// has its own, so a paperback and a hardback still go by title.
export function sameWork(a: Work, b: Work) {
  if (a.openLibraryKey && b.openLibraryKey) {
    return a.openLibraryKey === b.openLibraryKey;
  }
  if (a.isbn && b.isbn && a.isbn === b.isbn) return true;
  return (
    normalizeTitle(a.title) === normalizeTitle(b.title) &&
    !differentAuthors(a.author, b.author)
  );
}

// Open Library files some books without their "The": "Overstory". When
// someone's record of the same book has it, that's the title to show.
export function withArticle(title: string, known: (string | null | undefined)[]) {
  const bare = normalizeTitle(title);
  return (
    known.find((other) => {
      const match = other?.trim().match(/^(?:the|a|an)\s+(.+)$/i);
      return match && normalizeTitle(match[1]) === bare;
    }) ?? title
  ).trim();
}

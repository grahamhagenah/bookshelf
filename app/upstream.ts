// What a hand fix in Stacks' catalog says that Open Library doesn't, so it
// can be made there too. On Open Library a book's title, author, subjects,
// first year and covers belong to the work; its pages and publisher to each
// edition, so those are fixed on an edition.

export interface UpstreamBook {
  title: string;
  author: string | null;
  coverId: number | null;
  year: number | null;
  pages: number | null;
  subjects: string | null;
  publisher: string | null;
}

export type UpstreamField =
  "title" | "author" | "subjects" | "year" | "cover" | "pages" | "publisher";

export interface UpstreamChange {
  field: UpstreamField;
  label: string;
  // Open Library's, or null when it has none
  theirs: string | null;
  ours: string;
  // Where on Open Library it's fixed
  level: "work" | "edition";
}

const tidy = (text: string | null | undefined) =>
  (text ?? "").replace(/\s+/g, " ").trim();

const subjectList = (text: string | null) =>
  tidy(text)
    .split(",")
    .map((subject) => subject.trim())
    .filter(Boolean);

// Only what Stacks has and Open Library has differently or not at all:
// something left blank in Stacks isn't worth taking off Open Library
export function upstreamDiff(
  ours: UpstreamBook,
  theirs: UpstreamBook,
): UpstreamChange[] {
  const changes: UpstreamChange[] = [];
  const text = (
    field: UpstreamField,
    label: string,
    level: UpstreamChange["level"],
    mine: string | null,
    open: string | null,
  ) => {
    if (!tidy(mine) || tidy(mine) === tidy(open)) return;
    changes.push({
      field,
      label,
      level,
      ours: tidy(mine),
      theirs: tidy(open) || null,
    });
  };
  const number = (n: number | null) => (n === null ? null : String(n));

  text("title", "Title", "work", ours.title, theirs.title);
  text("author", "Author", "work", ours.author, theirs.author);
  // Subjects Stacks adds; Open Library's long tail of others is left alone
  const known = new Set(
    subjectList(theirs.subjects).map((subject) => subject.toLowerCase()),
  );
  const added = subjectList(ours.subjects).filter(
    (subject) => !known.has(subject.toLowerCase()),
  );
  if (added.length)
    changes.push({
      field: "subjects",
      label: "Subjects to add",
      level: "work",
      ours: added.join(", "),
      theirs: subjectList(theirs.subjects).slice(0, 6).join(", ") || null,
    });
  text(
    "year",
    "First published",
    "work",
    number(ours.year),
    number(theirs.year),
  );
  text("cover", "Cover", "work", number(ours.coverId), number(theirs.coverId));
  text("pages", "Pages", "edition", number(ours.pages), number(theirs.pages));
  text("publisher", "Publisher", "edition", ours.publisher, theirs.publisher);
  return changes;
}

export const openLibraryUrl = (key: string) => `https://openlibrary.org${key}`;
export const openLibraryEditUrl = (key: string) =>
  `https://openlibrary.org${key}/-/edit`;

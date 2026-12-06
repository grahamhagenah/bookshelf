// What looks wrong with a book in the catalog, for the dashboard's list of
// books that need a look. Each problem is one an admin can put right on
// the book's page.

export type IssueKey =
  | "cover"
  | "author"
  | "subjects"
  | "year"
  | "title-author"
  | "title-edition"
  | "title-brackets"
  | "title-caps"
  | "title-long"
  | "title-spacing";

export const ISSUE_LABELS: Record<IssueKey, string> = {
  cover: "No cover",
  author: "No author",
  subjects: "No subjects",
  year: "No year",
  "title-author": "Author in the title",
  "title-edition": "Edition in the title",
  "title-brackets": "Brackets in the title",
  "title-caps": "Title in capitals",
  "title-long": "Very long title",
  "title-spacing": "Stray spaces or punctuation",
};

// How much each matters: what people notice first
const WEIGHT: Record<IssueKey, number> = {
  cover: 3,
  "title-author": 3,
  "title-edition": 2,
  "title-brackets": 2,
  "title-caps": 2,
  author: 2,
  "title-long": 1,
  "title-spacing": 1,
  subjects: 1,
  year: 0.5,
};

// What an edition's listing tacks on that isn't the book's title
const EDITION_WORDS =
  /\b(edition|ed\.|unabridged|abridged|illustrated|annotated|paperback|hardcover|hardback|box(ed)? set|collector'?s|deluxe|large print|reprint|vol\.|volume \d)\b/i;

export interface IssueBook {
  title: string;
  author: string | null;
  coverId: number | null;
  subjects: string | null;
  year: number | null;
  // Fixed by hand: its title was written by someone, so it isn't second-guessed
  edited: boolean;
  // A cover from a link stands in for Open Library's
  linkedCover?: boolean;
}

export function catalogIssues(book: IssueBook): IssueKey[] {
  const issues: IssueKey[] = [];
  if (!(book.coverId && book.coverId > 0) && !book.linkedCover)
    issues.push("cover");
  if (!book.author?.trim()) issues.push("author");
  if (!book.subjects?.trim()) issues.push("subjects");
  if (!book.year) issues.push("year");
  if (!book.edited) issues.push(...titleIssues(book.title, book.author));
  return issues;
}

function titleIssues(title: string, author: string | null): IssueKey[] {
  const issues: IssueKey[] = [];
  const lower = title.toLowerCase();
  const surname = author?.trim().split(/\s+/).pop()?.toLowerCase();
  if (
    /\sby\s+[A-Z]/.test(title) ||
    (surname && surname.length > 2 && lower.includes(surname))
  )
    issues.push("title-author");
  if (EDITION_WORDS.test(title)) issues.push("title-edition");
  if (/[[\]{}]/.test(title)) issues.push("title-brackets");
  const letters = title.replace(/[^A-Za-z]/g, "");
  if (letters.length >= 4 && letters === letters.toUpperCase())
    issues.push("title-caps");
  if (title.length > 90) issues.push("title-long");
  if (
    /\s{2,}/.test(title) ||
    title !== title.trim() ||
    /^[\s.,;:\-–]|[,;:\-–]$/.test(title)
  )
    issues.push("title-spacing");
  return issues;
}

export const issueWeight = (issues: IssueKey[]) =>
  issues.reduce((sum, issue) => sum + WEIGHT[issue], 0);

// How many people would see a fix: copies on shelves count most, then
// wishes, then how widely read it is out in the world
export const reach = ({
  copies,
  wants,
  editions,
}: {
  copies: number;
  wants: number;
  editions: number | null;
}) => copies * 10 + wants * 5 + Math.log2(1 + (editions ?? 0));

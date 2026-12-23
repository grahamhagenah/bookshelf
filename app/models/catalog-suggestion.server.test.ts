// @vitest-environment node
import { googleBooksDetails, googleCovers } from "~/models/google-books.server";
import { openLibraryJson } from "~/models/openlibrary-cache.server";

import { sortListings, suggestFix } from "./catalog-suggestion.server";

vi.mock("~/models/google-books.server", async (original) => ({
  ...(await original<object>()),
  googleCovers: vi.fn(async () => []),
  googleBooksDetails: vi.fn(async () => null),
}));
vi.mock("~/models/openlibrary-cache.server", async (original) => ({
  ...(await original<object>()),
  openLibraryJson: vi.fn(),
}));

const lady = {
  key: "/works/OL1W",
  title: "There was an Old Lady",
  author: "Kate Toms",
  year: 2012,
  pages: null,
  publisher: "Make Believe Ideas",
  subjects: null,
};
const swallowed = {
  key: "/works/OL2W",
  title: "There Was an Old Lady Who Swallowed a Fly",
  author_name: ["Kate Toms"],
  publisher: ["Make Believe Ideas"],
  cover_i: 10813241,
  number_of_pages_median: 28,
  isbn: ["9781780653235"],
};
const answers = (docs: object[]) => vi.mocked(openLibraryJson).mockResolvedValue({ docs });

afterEach(() => vi.clearAllMocks());

test("a similar listing gives its cover, and its title only as a question", async () => {
  answers([swallowed]);
  expect(await suggestFix(lady, [])).toEqual({
    details: {},
    otherTitle: "There Was an Old Lady Who Swallowed a Fly",
    covers: [
      { field: "10813241", thumb: "https://covers.openlibrary.org/b/id/10813241-M.jpg" },
    ],
  });
});

test("the same ISBN, written either way, is surely the book and fills what's missing", async () => {
  answers([{ ...swallowed, subject: ["Flies", "Päron"] }]);
  const { details } = await suggestFix(lady, ["1780653239"]);
  // The year it has stays
  expect(details).toEqual({ pages: "28", subjects: "Flies" });
});

test("other authors, other publishers and study guides are left out", () => {
  const { sure, near } = sortListings(lady, [], [
    { ...swallowed, key: "/works/OL3W", author_name: ["Pam Adams"] },
    { ...swallowed, key: "/works/OL4W", publisher: ["Someone Else"] },
    { ...swallowed, key: "/works/OL5W", title: "Summary of There Was an Old Lady" },
    { ...swallowed, key: "/works/OL6W", title: "There Was An Old Lady\r\n      \r\n    Kate Toms" },
  ]);
  expect(sure.map((doc) => doc.key)).toEqual(["/works/OL6W"]);
  expect(near).toEqual([]);
});

test("a title with clutter in it is tidied; an edition's title isn't suggested", async () => {
  answers([{ ...swallowed, title: "There Was an Old Lady Bilingual Edition" }]);
  const { details, otherTitle } = await suggestFix(
    { ...lady, title: "There Was An Old Lady\r\n      Kate Toms" },
    [],
  );
  expect(details.title).toBe("There Was An Old Lady");
  expect(otherTitle).toBeNull();
});

test("Google's covers come first, and its subjects stand in; Open Library being down is no failure", async () => {
  vi.mocked(openLibraryJson).mockRejectedValue(new Error("down"));
  vi.mocked(googleCovers).mockResolvedValue([{ id: "g", thumb: "small", full: "large" }]);
  vi.mocked(googleBooksDetails).mockResolvedValue({ description: null, subjects: "Nursery rhymes" });
  expect(await suggestFix(lady, [])).toEqual({
    details: { subjects: "Nursery rhymes" },
    otherTitle: null,
    covers: [{ field: "large", thumb: "small" }],
  });
});

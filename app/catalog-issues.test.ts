import { expect, test } from "vitest";

import { catalogIssues, issueWeight, reach } from "./catalog-issues";

const book = (over: Partial<Parameters<typeof catalogIssues>[0]> = {}) => ({
  title: "Piranesi",
  author: "Susanna Clarke",
  coverId: 1,
  subjects: "Fiction",
  year: 2020,
  edited: false,
  ...over,
});

test("a complete book has nothing to fix", () => {
  expect(catalogIssues(book())).toEqual([]);
});

test("missing details are flagged, and a linked cover counts as a cover", () => {
  expect(
    catalogIssues(
      book({ coverId: null, author: "", subjects: null, year: null }),
    ),
  ).toEqual(["cover", "author", "subjects", "year"]);
  expect(catalogIssues(book({ coverId: null, linkedCover: true }))).toEqual([]);
});

test("titles with an edition's clutter are flagged", () => {
  expect(
    catalogIssues(book({ title: "Piranesi by Susanna Clarke" })),
  ).toContain("title-author");
  expect(catalogIssues(book({ title: "Piranesi (Clarke)" }))).toContain(
    "title-author",
  );
  expect(catalogIssues(book({ title: "Piranesi: Deluxe Edition" }))).toContain(
    "title-edition",
  );
  expect(catalogIssues(book({ title: "Piranesi [Paperback]" }))).toEqual(
    expect.arrayContaining(["title-brackets", "title-edition"]),
  );
  expect(catalogIssues(book({ title: "PIRANESI" }))).toContain("title-caps");
  expect(catalogIssues(book({ title: "Piranesi  " }))).toContain(
    "title-spacing",
  );
  expect(catalogIssues(book({ title: "x".repeat(91) }))).toContain(
    "title-long",
  );
  // Short capitals are just how some titles are
  expect(catalogIssues(book({ title: "IT", author: "Stephen King" }))).toEqual(
    [],
  );
});

test("a title someone fixed by hand isn't second-guessed, but missing details still show", () => {
  expect(
    catalogIssues(book({ title: "PIRANESI", edited: true, year: null })),
  ).toEqual(["year"]);
});

test("books more people see, with more wrong, come first", () => {
  expect(reach({ copies: 1, wants: 0, editions: 0 })).toBeGreaterThan(
    reach({ copies: 0, wants: 1, editions: 0 }),
  );
  expect(issueWeight(["cover"])).toBeGreaterThan(issueWeight(["year"]));
});

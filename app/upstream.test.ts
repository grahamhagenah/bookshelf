import { describe, expect, it } from "vitest";

import { upstreamDiff, type UpstreamBook } from "./upstream";

const base: UpstreamBook = {
  title: "Dune",
  author: "Frank Herbert",
  coverId: 1,
  year: 1965,
  pages: 412,
  subjects: "Science fiction, Deserts",
  publisher: "Ace",
};

describe("upstreamDiff", () => {
  it("finds nothing when Open Library matches", () => {
    expect(upstreamDiff(base, { ...base, title: " Dune " })).toEqual([]);
  });

  it("puts title, author, year and cover on the work, pages and publisher on an edition", () => {
    const changes = upstreamDiff(base, {
      title: "Dune (Dune Chronicles 1)",
      author: "Herbert",
      coverId: 2,
      year: 1966,
      pages: 500,
      subjects: "Science fiction, Deserts",
      publisher: null,
    });
    expect(changes.map((c) => [c.field, c.level])).toEqual([
      ["title", "work"],
      ["author", "work"],
      ["year", "work"],
      ["cover", "work"],
      ["pages", "edition"],
      ["publisher", "edition"],
    ]);
    expect(changes.find((c) => c.field === "publisher")).toMatchObject({
      theirs: null,
      ours: "Ace",
    });
  });

  it("lists only the subjects Stacks adds", () => {
    const [change] = upstreamDiff(
      { ...base, subjects: "science fiction, Ecology, Politics" },
      base,
    );
    expect(change).toMatchObject({
      field: "subjects",
      ours: "Ecology, Politics",
    });
  });

  it("leaves out what Stacks has blank", () => {
    expect(
      upstreamDiff(
        {
          ...base,
          author: null,
          coverId: null,
          year: null,
          pages: null,
          subjects: null,
          publisher: null,
        },
        base,
      ),
    ).toEqual([]);
  });
});

import { expect, test } from "vitest";

import { matchesSearch, normalizeTitle, sameWork, withArticle } from "./works";

test("a title Open Library cut the article from gets it back from a record that has it", () => {
  expect(withArticle("Overstory", [undefined, "The Overstory"])).toBe("The Overstory");
  expect(withArticle("Gentleman in Moscow", ["A Gentleman in Moscow"])).toBe("A Gentleman in Moscow");
  // Someone's own wording, or a different book, doesn't rename it
  expect(withArticle("Overstory", ["Overstory (signed!)", "The Overstory Companion"])).toBe("Overstory");
  expect(withArticle("The Overstory", ["Overstory"])).toBe("The Overstory");
});

test("titles in any alphabet are told apart, accents aside", () => {
  expect(normalizeTitle("Война и мир")).toBe("война и мир");
  expect(sameWork({ title: "Война и мир" }, { title: "Идиот" })).toBe(false);
  expect(sameWork({ title: "Les Misérables" }, { title: "les miserables" })).toBe(true);
  expect(sameWork({ title: "???" }, { title: "!!!" })).toBe(false);
});

test("one title by two people is two books, however the author's written", () => {
  const by = (author: string | null) => ({ title: "Collected Poems", author });
  expect(sameWork(by("Sylvia Plath"), by("Philip Larkin"))).toBe(false);
  expect(sameWork(by("Larkin, Philip"), by("Philip Larkin"))).toBe(true);
  expect(sameWork(by("J.R.R. Tolkien"), by("John Ronald Reuel Tolkien"))).toBe(true);
  // No telling: nobody given, or in another alphabet
  expect(sameWork(by(null), by("Philip Larkin"))).toBe(true);
  expect(sameWork(by("Unknown author"), by("Philip Larkin"))).toBe(true);
  expect(sameWork(by("Лев Толстой"), by("Leo Tolstoy"))).toBe(true);
});

test("a shelf search sees past word order, accents and a phone's curly apostrophe", () => {
  const book = { title: "The Handmaid's Tale", author: "Margaret Atwood" };
  for (const typed of ["handmaid’s", "handmaids tale", "atwood tale", "HAND", "", "  "]) {
    expect(matchesSearch(typed, book), typed).toBe(true);
  }
  expect(matchesSearch("handmaid tolkien", book)).toBe(false);
  expect(matchesSearch("!!", book)).toBe(false);
  expect(matchesSearch("bronte", { title: "Villette", author: "Charlotte Brontë" })).toBe(true);
  expect(matchesSearch("ВОЙНА", { title: "Война и мир" })).toBe(true);
});

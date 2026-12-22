import { expect, test } from "vitest";

import { suggestTitle } from "./title-suggestion";

test("a listing's clutter is taken off the title", () => {
  expect(suggestTitle("Piranesi [Paperback]", "Susanna Clarke")).toBe("Piranesi");
  expect(suggestTitle("Piranesi (Large Print)", "Susanna Clarke")).toBe("Piranesi");
  expect(suggestTitle("Dune: Deluxe Edition", "Frank Herbert")).toBe("Dune");
  expect(suggestTitle("Dune, 50th Anniversary Edition", "Frank Herbert")).toBe("Dune");
  expect(suggestTitle("Carrie by Stephen King (Paperback)", "Stephen King")).toBe("Carrie");
});

test("a title in capitals is written normally", () => {
  expect(suggestTitle("THE LORD OF THE RINGS")).toBe("The Lord of the Rings");
  expect(suggestTitle("HENRY IV: THE FIRST PART")).toBe("Henry IV: The First Part");
});

test("a title that's just how it is gets no suggestion", () => {
  for (const [title, author] of [
    ["SPQR", "Mary Beard"],
    ["Stand by Me", "Stephen King"],
    ["milk and honey", "Rupi Kaur"],
    ["The Diary of Anne Frank", "Anne Frank"],
    ["Campbell Biology, Fourth Edition", "Neil Campbell"],
    ["Harry Potter and the Sorcerer’s Stone (Book 1)", "J. K. Rowling"],
    ["The Paperback", "Someone"],
    ["Illustrated Edition", ""],
    ["2666", "Roberto Bolaño"],
    ["戦争と平和 戦争と平和", ""],
  ])
    expect(suggestTitle(title, author)).toBeNull();
});

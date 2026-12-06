// @vitest-environment node
import { expect, test } from "vitest";

import { alphabetical } from "./share.server";

test("a public shelf goes A to Z by title, leaving out The, A and An", () => {
  const titles = ["The Remains of the Day", "dawn", "A Wrinkle in Time", "Jane Eyre", "Catch-22", "An Abundance of Katherines", "Book 10", "Book 9"];
  expect(alphabetical(titles.map((title) => ({ title }))).map((book) => book.title)).toEqual([
    "An Abundance of Katherines",
    "Book 9",
    "Book 10",
    "Catch-22",
    "dawn",
    "Jane Eyre",
    "The Remains of the Day",
    "A Wrinkle in Time",
  ]);
});

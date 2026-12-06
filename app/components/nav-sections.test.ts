import { expect, test } from "vitest";

import { sectionOf } from "./nav-sections";

test("each page lights up the main section it belongs to", () => {
  expect(sectionOf("/")).toBe("home");
  for (const path of ["/books", "/want-to-read", "/read-elsewhere", "/history", "/stats"]) {
    expect(sectionOf(path)).toBe("shelf");
  }
  expect(sectionOf("/friends/books")).toBe("borrow");
  expect(sectionOf("/feed")).toBe("feed");
  for (const path of ["/friends", "/friends/requests", "/friend/abc", "/groups/xyz"]) {
    expect(sectionOf(path)).toBe("friends");
  }
  // A book's own page, search and settings aren't one of the five
  for (const path of ["/books/abc", "/search", "/account", "/checkout"]) {
    expect(sectionOf(path)).toBeNull();
  }
});

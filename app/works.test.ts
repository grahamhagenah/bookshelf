import { expect, test } from "vitest";

import { withArticle } from "./works";

test("a title Open Library cut the article from gets it back from a record that has it", () => {
  expect(withArticle("Overstory", [undefined, "The Overstory"])).toBe("The Overstory");
  expect(withArticle("Gentleman in Moscow", ["A Gentleman in Moscow"])).toBe("A Gentleman in Moscow");
  // Someone's own wording, or a different book, doesn't rename it
  expect(withArticle("Overstory", ["Overstory (signed!)", "The Overstory Companion"])).toBe("Overstory");
  expect(withArticle("The Overstory", ["Overstory"])).toBe("The Overstory");
});

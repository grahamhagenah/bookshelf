import { expect, test } from "vitest";

import { BOOK_SHAPE, coverShape } from "./cover-shape";

test("ordinary covers are trimmed to one shape; square and wide ones keep theirs", () => {
  expect(coverShape(400, 600)).toBe(BOOK_SHAPE);
  // A narrow paperback, and one a little wide
  expect(coverShape(330, 600)).toBe(BOOK_SHAPE);
  expect(coverShape(440, 600)).toBe(BOOK_SHAPE);
  // Picture books: 8 by 10, square, landscape
  expect(coverShape(400, 500)).toBe(0.8);
  expect(coverShape(500, 500)).toBe(1);
  expect(coverShape(600, 450)).toBeCloseTo(1.333);
  expect(coverShape(0, 0)).toBe(BOOK_SHAPE);
});

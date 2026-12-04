import { countPath } from "./analytics";

test("pages are counted without their ids, tokens or query strings", () => {
  // Ids become one page each
  expect(countPath("/books/cmvsekl3c00m97x7dh3g7308a")).toBe("/books/:id");
  expect(countPath("/friend/cmvltcvzm00047dinynpwoc9z")).toBe("/friend/:id");
  expect(countPath("/groups/cmvsekl3c00m97x7dh3g7308a/about")).toBe("/groups/:id/about");
  // Secrets never leave
  expect(countPath("/share/k3Jd9_xQ2mPzL8vT4yWb")).toBe("/share/:token");
  expect(countPath("/share/k3Jd9_xQ2mPzL8vT4yWb/preview.png")).toBe("/share/:token/preview.png");
  expect(countPath("/lent/abc123")).toBe("/lent/:token");
  expect(countPath("/invite/shortone")).toBe("/invite/:token");
  expect(countPath("/g/Zm9vYmFy")).toBe("/g/:token");
  expect(countPath("/household/join/Zm9vYmFyYmF6cXV4")).toBe("/household/join/:token");
  expect(countPath("/reset-password?token=secret")).toBe("/reset-password");
  // Words, handles and Open Library ids stay as they are
  expect(countPath("/")).toBe("/");
  expect(countPath("/feed")).toBe("/feed");
  expect(countPath("/@graham")).toBe("/@graham");
  expect(countPath("/works/OL45804W")).toBe("/works/OL45804W");
  expect(countPath("/lend-books-to-friends")).toBe("/lend-books-to-friends");
});

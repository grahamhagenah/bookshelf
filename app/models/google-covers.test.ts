import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

import { googleCoverUrl, googleCovers, isRealGoogleCover } from "./google-books.server";

const picture = (width: number, height: number, format: "jpeg" | "png") =>
  sharp({ create: { width, height, channels: 3, background: "#8a6" } })
    [format]()
    .toBuffer();

describe("Google Books covers", () => {
  it("asks by ISBN or by volume, as wide as Google has up to a width", () => {
    expect(googleCoverUrl({ isbn: "9780593135204" }, 300)).toBe(
      "https://books.google.com/books/content?vid=ISBN9780593135204&printsec=frontcover&img=1&zoom=1&fife=w300",
    );
    expect(googleCoverUrl({ id: "abc_D" }, 800)).toBe(
      "https://books.google.com/books/content?id=abc_D&printsec=frontcover&img=1&zoom=1&fife=w800",
    );
  });

  it("takes a cover-sized picture, not the small placeholder or a non-picture", async () => {
    expect(await isRealGoogleCover(await picture(300, 452, "jpeg"), "image/jpeg")).toBe(true);
    // Google's "image not available", as it sends it asked this way
    expect(await isRealGoogleCover(await picture(128, 170, "png"), "image/png")).toBe(false);
    expect(await isRealGoogleCover(await picture(300, 452, "jpeg"), "text/html")).toBe(false);
    expect(await isRealGoogleCover(Buffer.alloc(5000, 7), "image/jpeg")).toBe(false);
  });

  it("offers the ISBN's cover when Google has one, without a key", async () => {
    vi.stubEnv("GOOGLE_BOOKS_API_KEY", "");
    const asked: string[] = [];
    const answer = (bytes: Buffer, type: string) =>
      vi.fn(async (url: string) => {
        asked.push(url);
        return new Response(new Uint8Array(bytes), { headers: { "content-type": type } });
      });
    const book = { title: "Project Hail Mary", author: "Andy Weir", isbn: "0593135202" };

    vi.stubGlobal("fetch", answer(await picture(400, 603, "jpeg"), "image/jpeg"));
    expect(await googleCovers(book)).toEqual([
      {
        id: "google:isbn:9780593135204",
        thumb: googleCoverUrl({ isbn: "9780593135204" }, 300),
        full: googleCoverUrl({ isbn: "9780593135204" }, 800),
      },
    ]);
    // No key, so no search
    expect(asked).toHaveLength(1);

    vi.stubGlobal("fetch", answer(await picture(128, 170, "png"), "image/png"));
    expect(await googleCovers(book)).toEqual([]);
    expect(await googleCovers({ ...book, isbn: null })).toEqual([]);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
});

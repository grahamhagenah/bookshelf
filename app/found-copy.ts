// Limits for found copies, shared by their forms and the server

// The longest "where" anyone can type: a place, not a story
export const PLACE_MAX = 80;
// Stickers made in one go
export const BATCH_MAX = 60;

// A book picked from search for a sticker: what the search showed
export interface PickedBook {
  title: string;
  author: string;
  key: string | null;
  cover: string;
}

const text = (value: unknown, max: number) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

// The picked books as the form sent them, keeping only what looks like a
// book: a title, an Open Library work key, an Open Library cover
export function readPicked(json: unknown): PickedBook[] {
  let list: unknown;
  try {
    list = JSON.parse(typeof json === "string" ? json : "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  return list
    .map((item: Record<string, unknown>) => {
      const key = text(item?.key, 40);
      const cover = text(item?.cover, 200);
      return {
        title: text(item?.title, 300),
        author: text(item?.author, 200),
        key: /^\/works\/OL\d+W$/.test(key) ? key : null,
        cover: /^https:\/\/covers\.openlibrary\.org\/b\/id\/\d+-L\.jpg$/.test(
          cover,
        )
          ? cover
          : "",
      };
    })
    .filter((book) => book.title)
    .slice(0, BATCH_MAX);
}

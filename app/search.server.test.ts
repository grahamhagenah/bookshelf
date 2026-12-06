// @vitest-environment node
import { rememberBooks } from "~/models/catalog.server";

import { knownBooks } from "./search.server";

const search = (query: string, extra: Partial<Parameters<typeof knownBooks>[0]> = {}) =>
  knownBooks({ query, searchType: "all", language: "", page: 1, wishes: [], ...extra });

test("books Stacks already knows answer a search at once, one row per book", async () => {
  const word = `Zq${crypto.randomUUID().slice(0, 6)}`;
  const real = `/works/OL${crypto.randomUUID().slice(0, 8)}W`;
  const stray = `/works/OL${crypto.randomUUID().slice(0, 8)}W`;
  await rememberBooks([
    { key: real, title: `The ${word} Gatsby`, author: "F. Scott Fitzgerald", coverId: 1, year: 1925, pages: 180, subjects: "Wealth, Love", publisher: "Scribner", editions: 700 },
    { key: stray, title: `${word} Gatsby`, author: "F. Scott Fitzgerald", coverId: 2, year: 1951, pages: 159, subjects: null, publisher: null, editions: 2 },
  ]);

  const found = await search(`${word.toLowerCase()} gats`, { wishes: [{ title: `The ${word} Gatsby`, openLibraryKey: real } as never] });
  expect(found.docs.map((doc) => doc.key)).toEqual([real]);
  expect(found.docs[0]).toMatchObject({ first_publish_year: 1925, number_of_pages_median: 180, cover_i: 1 });
  expect(found.wantKeys).toEqual([real]);
});

test("only a plain first-page search gets them", async () => {
  const word = `Zq${crypto.randomUUID().slice(0, 6)}`;
  await rememberBooks([
    { key: `/works/OL${crypto.randomUUID().slice(0, 8)}W`, title: `${word} Halls`, author: "Susanna Clarke", coverId: 1, year: 2020, pages: null, subjects: null, publisher: null, editions: 5 },
  ]);
  expect((await search(word)).docs).toHaveLength(1);
  expect((await search(word, { page: 2 })).docs).toHaveLength(0);
  expect((await search(word, { language: "fre" })).docs).toHaveLength(0);
  expect((await search(word, { searchType: "author" })).docs).toHaveLength(0);
  // A title search ignores the author's name
  expect((await search(`${word} clarke`, { searchType: "title" })).docs).toHaveLength(0);
});

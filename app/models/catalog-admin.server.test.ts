// @vitest-environment node
import { makeUser, prisma } from "../../test/db";

import { createBook } from "./book.server";
import { applyFixToCopies, readCoverField } from "./catalog-admin.server";

const work = () => `/works/OL${Math.floor(Math.random() * 1e9)}W`;

test("a catalog fix reaches the copies on shelves, but not covers owners picked", async () => {
  const key = work();
  await prisma.catalogBook.create({
    data: {
      key,
      title: "Piranesi",
      author: "Susanna Clarke",
      year: 2020,
      pages: 272,
      coverId: 42,
    },
  });
  const owner = await makeUser("Olive");
  const add = (cover: string, coverPicked = false) =>
    createBook({
      title: "Piranesi (Bloomsbury edition) by Susanna Clarke",
      author: "",
      body: "",
      cover,
      openLibraryKey: key,
      userId: owner.id,
      coverPicked,
    });
  const plain = await add("https://covers.openlibrary.org/b/id/1-L.jpg");
  const own = await add("/covers/custom/mine-L.jpg", true);

  expect(await applyFixToCopies(key)).toBe(2);
  const after = await prisma.book.findMany({
    where: { id: { in: [plain.id, own.id] } },
  });
  const byId = Object.fromEntries(after.map((book) => [book.id, book]));
  expect(byId[plain.id]).toMatchObject({
    title: "Piranesi",
    author: "Susanna Clarke",
    datePublished: "2020",
    pageCount: 272,
    cover: "https://covers.openlibrary.org/b/id/42-L.jpg",
  });
  expect(byId[own.id]).toMatchObject({
    title: "Piranesi",
    cover: "/covers/custom/mine-L.jpg",
  });
});

test("the cover field takes an ID, Open Library's links, or a link elsewhere", () => {
  expect(readCoverField("")).toEqual({ kind: "none" });
  expect(readCoverField(" 12345 ")).toEqual({ kind: "id", id: 12345 });
  expect(
    readCoverField("https://covers.openlibrary.org/b/id/12345-M.jpg"),
  ).toEqual({ kind: "id", id: 12345 });
  expect(
    readCoverField("https://covers.openlibrary.org/b/isbn/9780547928227-S.jpg"),
  ).toEqual({
    kind: "openLibrary",
    url: "https://covers.openlibrary.org/b/isbn/9780547928227-L.jpg",
  });
  expect(
    readCoverField("https://openlibrary.org/books/OL7353617M/Fantastic_Mr_Fox"),
  ).toEqual({
    kind: "openLibrary",
    url: "https://covers.openlibrary.org/b/olid/OL7353617M-L.jpg",
  });
  expect(
    readCoverField("https://m.media-amazon.com/images/I/81abc.jpg"),
  ).toEqual({
    kind: "link",
    url: "https://m.media-amazon.com/images/I/81abc.jpg",
  });
  expect(readCoverField("https://openlibrary.org/works/OL45804W")).toEqual({
    kind: "bad",
  });
  expect(readCoverField("javascript:alert(1)")).toEqual({ kind: "bad" });
  expect(readCoverField("not a cover")).toEqual({ kind: "bad" });
});

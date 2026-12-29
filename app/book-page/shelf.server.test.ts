// @vitest-environment node
import { createBook, getBookById, settleTitles } from "~/models/book.server";

import { makeUser, prisma } from "../../test/db";


import { shelfActions } from "./shelf.server";

async function send(
  bookId: string,
  managerIds: string[],
  fields: Record<string, string>,
) {
  const formData = new FormData();
  for (const [name, value] of Object.entries(fields)) formData.set(name, value);
  const book = await getBookById(bookId);
  if (!book) throw new Error("no book");
  return shelfActions({
    request: new Request("http://localhost/"),
    userId: managerIds[0],
    bookId,
    formData,
    intent: fields.intent,
    book,
    managerIds,
  });
}

const cluttered = async () => {
  const owner = await makeUser();
  const book = await createBook({
    title: "Piranesi [Paperback]",
    author: "Susanna Clarke",
    cover: "",
    body: "",
    userId: owner.id,
  });
  return { owner, book };
};
const saved = (id: string) =>
  prisma.book.findUniqueOrThrow({ where: { id }, select: { title: true, titleKept: true } });

test("the suggested title is taken in one tap", async () => {
  const { owner, book } = await cluttered();
  await send(book.id, [owner.id], { intent: "fixTitle" });
  expect(await saved(book.id)).toEqual({ title: "Piranesi", titleKept: true });
});

test("turning it down keeps the title and settles it", async () => {
  const { owner, book } = await cluttered();
  await send(book.id, [owner.id], { intent: "keepTitle" });
  expect(await saved(book.id)).toEqual({ title: "Piranesi [Paperback]", titleKept: true });
});

test("a title written by hand is settled; saving other changes isn't an answer", async () => {
  const { owner, book } = await cluttered();
  const edit = { intent: "edit", author: "Susanna Clarke", body: "" };
  await send(book.id, [owner.id], { ...edit, title: "Piranesi [Paperback]", body: "A house." });
  expect((await saved(book.id)).titleKept).toBe(false);
  await send(book.id, [owner.id], { ...edit, title: "PIRANESI, A NOVEL" });
  expect(await saved(book.id)).toEqual({ title: "PIRANESI, A NOVEL", titleKept: true });
});

test("only the owner's shelf can answer", async () => {
  const { book } = await cluttered();
  const other = await makeUser();
  await expect(send(book.id, [other.id], { intent: "fixTitle" })).rejects.toMatchObject({ status: 403 });
  expect((await saved(book.id)).title).toBe("Piranesi [Paperback]");
});

test("titles settled together leave other people's books alone", async () => {
  const mine = await cluttered();
  const theirs = await cluttered();
  await settleTitles([mine.book.id, theirs.book.id], [mine.owner.id], true);
  expect((await saved(mine.book.id)).title).toBe("Piranesi");
  expect(await saved(theirs.book.id)).toEqual({ title: "Piranesi [Paperback]", titleKept: false });
});

test("the cover a book already has never stops its title being saved", async () => {
  const { owner, book } = await cluttered();
  const edit = { intent: "edit", author: "Susanna Clarke", body: "" };
  const asked = vi.fn(async () => new Response("", { status: 404 }));
  vi.stubGlobal("fetch", asked);
  // One kept here, and an old link that no longer works
  for (const cover of ["/covers/custom/abc-L.jpg", "https://m.media-amazon.com/gone.jpg"]) {
    await prisma.book.update({ where: { id: book.id }, data: { cover } });
    await send(book.id, [owner.id], { ...edit, title: `Piranesi, ${cover.length}`, cover });
    expect(await prisma.book.findUniqueOrThrow({ where: { id: book.id } })).toMatchObject({
      title: `Piranesi, ${cover.length}`,
      cover,
      coverPicked: false,
    });
  }
  expect(asked).not.toHaveBeenCalled();
  // A new one that isn't a link we take is still turned down, and says so
  const result = await send(book.id, [owner.id], { ...edit, title: "Nope", cover: "not a link" });
  expect(result).toMatchObject({ data: { edited: false, coverError: expect.stringContaining("couldn't be fetched") } });
  expect((await saved(book.id)).title).not.toBe("Nope");
  vi.unstubAllGlobals();
});

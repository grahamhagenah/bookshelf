// @vitest-environment node
// Everyday things people do to their shelf, each of which once went wrong
import { lendingActions } from "~/book-page/lending.server";
import { shelfActions } from "~/book-page/shelf.server";
import type { ImportRow } from "~/import-books";
import { getBookById } from "~/models/book.server";
import { createHouseholdInvite, joinHousehold, shelfIds } from "~/models/household.server";
import { importBooks } from "~/models/import.server";
import { fillInBook } from "~/models/openlibrary.server";
import { createBookRequestNotification, createFriendship } from "~/models/user.server";
import { addWantToRead, getWantToRead, moveToWantToRead } from "~/models/wish.server";
import { listMyWorkNotes } from "~/models/work-note.server";
import { action as searchAction } from "~/routes/search";
import { createUserSession } from "~/session.server";

import { makeBook, makeUser, prisma } from "../test/db";
import { bodyOf, routeArgs } from "../test/route";

afterEach(() => {
  vi.unstubAllGlobals();
});

const formOf = (fields: Record<string, string>) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
};

async function onBook(userId: string, bookId: string, fields: Record<string, string>) {
  const book = await getBookById(bookId);
  if (!book) throw new Error("no book");
  const args = {
    request: new Request("http://localhost/"),
    userId,
    bookId,
    formData: formOf(fields),
    intent: fields.intent,
    book,
    managerIds: await shelfIds(userId),
  };
  return (await lendingActions(args)) ?? (await shelfActions(args));
}

async function household() {
  const [dana, kim] = [await makeUser("Dana"), await makeUser("Kim")];
  await joinHousehold(kim.id, await createHouseholdInvite(dana.id));
  return { dana, kim };
}

const row = (title: string, over: Partial<ImportRow> = {}): ImportRow => ({
  title,
  author: "Someone",
  isbn: null,
  owned: true,
  status: "unknown",
  readAt: null,
  addedAt: null,
  pageCount: null,
  year: null,
  publisher: null,
  rating: null,
  review: null,
  ...over,
});
const everything = { shelf: "all", wantToRead: false } as const;
const find = (id: string) => prisma.book.findUniqueOrThrow({ where: { id } });

test("either person sharing a shelf can delete a book from it", async () => {
  const { dana, kim } = await household();
  const book = await makeBook(kim.id, "Circe");
  await onBook(dana.id, book.id, { intent: "delete" });
  expect(await prisma.book.findUnique({ where: { id: book.id } })).toBeNull();
});

test("lending a housemate's book to whoever asked for it answers their request", async () => {
  const { dana, kim } = await household();
  const sam = await makeUser("Sam");
  await createFriendship(dana.id, sam.id);
  const book = await makeBook(kim.id, "Circe");
  const asked = await createBookRequestNotification(sam.id, kim.id, "Sam Reader", book.id, "Circe");
  await onBook(dana.id, book.id, { intent: "lendTo", friendId: sam.id, weeks: "4" });
  expect((await find(book.id)).borrowerId).toBe(sam.id);
  expect(await prisma.notification.findUniqueOrThrow({ where: { id: asked.id } })).toMatchObject({
    read: true,
    actionTaken: "approved",
  });
});

test("deleting a book closes the requests for it", async () => {
  const [dana, sam] = [await makeUser("Dana"), await makeUser("Sam")];
  const book = await makeBook(dana.id, "Circe");
  const asked = await createBookRequestNotification(sam.id, dana.id, "Sam Reader", book.id, "Circe");
  await onBook(dana.id, book.id, { intent: "delete" });
  expect((await prisma.notification.findUniqueOrThrow({ where: { id: asked.id } })).read).toBe(true);
});

test("an edit is trimmed, needs a title and an author, and takes only a real page count", async () => {
  const dana = await makeUser("Dana");
  const book = await makeBook(dana.id, "Circe");
  const edit = { intent: "edit", body: "" };
  await onBook(dana.id, book.id, { ...edit, title: "  Circe  ", author: " Madeline Miller ", pageCount: "393" });
  const right = { title: "Circe", author: "Madeline Miller", pageCount: 393 };
  expect(await find(book.id)).toMatchObject(right);
  // An ISBN typed in the wrong box, and other things that aren't pages
  for (const pageCount of ["9780316556347", "-3", "0", "lots"]) {
    const result = await onBook(dana.id, book.id, { ...edit, title: "Circe", author: "Madeline Miller", pageCount });
    expect(result).toMatchObject({ data: { edited: false, editError: expect.stringContaining("number") } });
  }
  await onBook(dana.id, book.id, { ...edit, title: "   ", author: "  " });
  expect(await find(book.id)).toMatchObject(right);
  // Emptied on purpose, it goes
  await onBook(dana.id, book.id, { ...edit, title: "Circe", author: "Madeline Miller", pageCount: "" });
  expect((await find(book.id)).pageCount).toBeNull();
});

test("emptying the cover link takes the cover off", async () => {
  const dana = await makeUser("Dana");
  const book = await makeBook(dana.id, "Circe");
  await onBook(dana.id, book.id, { intent: "edit", title: "Circe", author: "Madeline Miller", cover: "" });
  expect((await find(book.id)).cover).toBe("");
});

test("saving a title doesn't wipe details found since the form was opened, or claim their cover", async () => {
  const dana = await makeUser("Dana");
  const book = await makeBook(dana.id, "Circe");
  const opened = { title: "Circe", author: "Someone", cover: book.cover, body: "", datePublished: null, pageCount: null, publisher: null, subjects: null };
  const found = { cover: "https://covers.openlibrary.org/b/id/7-L.jpg", body: "A witch.", pageCount: 393, datePublished: "2018" };
  await prisma.book.update({ where: { id: book.id }, data: found });
  await onBook(dana.id, book.id, {
    intent: "edit", was: JSON.stringify(opened), title: "Circe: A Novel", author: "Someone",
    cover: book.cover, body: "", datePublished: "", pageCount: "", publisher: "", subjects: "",
  });
  expect(await find(book.id)).toMatchObject({ ...found, title: "Circe: A Novel", coverPicked: false });
});

test("pressing a button on a page that's out of date reloads it, rather than failing", async () => {
  const [dana, sam] = [await makeUser("Dana"), await makeUser("Sam")];
  await createFriendship(dana.id, sam.id);
  const book = await makeBook(dana.id, "Circe");
  // Sam returned it already
  for (const intent of ["markReturned", "extendLoan", "sendReminder"]) {
    expect(await onBook(dana.id, book.id, { intent })).toBeTruthy();
  }
  expect(await onBook(sam.id, book.id, { intent: "return" })).toBeTruthy();
  expect(await onBook(sam.id, book.id, { intent: "placeHold" })).toBeTruthy();
  // Or it's gone to someone else
  const kim = await makeUser("Kim");
  await prisma.book.update({ where: { id: book.id }, data: { borrowerId: kim.id } });
  expect(await onBook(sam.id, book.id, { intent: "request" })).toMatchObject({ data: { success: false } });
  expect(await onBook(dana.id, book.id, { intent: "lendTo", friendId: sam.id })).toMatchObject({
    data: { lendError: expect.any(String) },
  });
  expect((await find(book.id)).borrowerId).toBe(kim.id);
  expect(await prisma.notification.count({ where: { bookId: book.id } })).toBe(0);
});

// Open Library, answering only once told to
function slowOpenLibrary() {
  const gate = () => {
    let open: () => void = () => undefined;
    const opened = new Promise<void>((resolve) => (open = resolve));
    return { open: () => open(), opened };
  };
  const { open: ask, opened: asked } = gate();
  const { open: answer, opened: waiting } = gate();
  vi.stubGlobal("fetch", async (input: string | URL) => {
    ask();
    await waiting;
    const url = String(input);
    const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    if (url.includes("/search.json"))
      return reply({ docs: [{ key: "/works/OL777W", cover_i: 5, title: "Zanzibar", number_of_pages_median: 100 }] });
    if (url.includes("/works/")) return reply({ description: "Theirs." });
    return new Response("{}", { status: 404 });
  });
  return { answer, asked };
}

test("details that arrive late don't undo an edit made meanwhile", async () => {
  const { answer, asked } = slowOpenLibrary();
  const dana = await makeUser("Dana");
  const book = await makeBook(dana.id, `Zanzibar ${crypto.randomUUID()}`);
  await prisma.book.update({ where: { id: book.id }, data: { cover: "" } });
  const filling = fillInBook(book.id);
  await asked;
  await prisma.book.update({
    where: { id: book.id },
    data: { cover: "/covers/custom/mine-L.jpg", coverPicked: true, body: "Mine.", pageCount: 222 },
  });
  answer();
  await filling;
  expect(await find(book.id)).toMatchObject({
    cover: "/covers/custom/mine-L.jpg",
    body: "Mine.",
    pageCount: 222,
    openLibraryKey: "/works/OL777W",
  });
});

test("looking up details keeps an Open Library cover its owner picked", async () => {
  slowOpenLibrary().answer();
  const dana = await makeUser("Dana");
  const key = `/works/OL${Math.floor(Math.random() * 1e9)}W`;
  const picked = "https://covers.openlibrary.org/b/id/42-L.jpg";
  const book = await makeBook(dana.id, `Zanzibar ${key}`);
  await prisma.book.update({ where: { id: book.id }, data: { cover: picked, coverPicked: true, openLibraryKey: key } });
  await prisma.sharedCover.create({ data: { key, cover: "/covers/custom/other-L.jpg", userId: dana.id } });
  await fillInBook(book.id, 1000, { fresh: true });
  expect((await find(book.id)).cover).toBe(picked);
});

test("books titled in another alphabet are told apart", async () => {
  const dana = await makeUser("Dana");
  const rows = [row("Война и мир"), row("Преступление и наказание"), row("ノルウェイの森"), row("الخبز الحافي"), row("???"), row("!!!")];
  expect(await importBooks(dana.id, rows, everything)).toMatchObject({ added: 6, skipped: 0 });
  await addWantToRead(dana.id, { title: "Мастер и Маргарита", author: "", cover: "" });
  await addWantToRead(dana.id, { title: "Идиот", author: "", cover: "" });
  expect(await getWantToRead(dana.id)).toHaveLength(2);
});

test("two books with one title by different people both import", async () => {
  const dana = await makeUser("Dana");
  const rows = [
    row("Collected Poems", { author: "Sylvia Plath" }),
    row("Collected Poems", { author: "Philip Larkin" }),
    // The same one, its author written another way
    row("Collected Poems", { author: "Larkin, Philip" }),
  ];
  expect(await importBooks(dana.id, rows, everything)).toMatchObject({ added: 2, skipped: 1 });
});

test("moving a book to Want to read keeps the day it was read, and notes without a known work", async () => {
  const dana = await makeUser("Dana");
  const readAt = new Date("2019-05-04T12:00:00Z");
  const known = await makeBook(dana.id, "Circe");
  await prisma.book.update({ where: { id: known.id }, data: { openLibraryKey: "/works/OL55W", readAt } });
  await moveToWantToRead(dana.id, known.id);
  expect(await listMyWorkNotes(dana.id)).toMatchObject([{ title: "Circe", readAt }]);

  const byHand = await makeBook(dana.id, "Grandma's Recipes");
  await prisma.readerNote.create({ data: { bookId: byHand.id, userId: dana.id, body: "The pie!" } });
  await moveToWantToRead(dana.id, byHand.id);
  expect(await prisma.workNote.findFirst({ where: { userId: dana.id, body: "The pie!" } })).not.toBeNull();
});

test("a search result with no cover is added with none, not a broken one", async () => {
  vi.stubGlobal("fetch", async () => new Response("{}", { status: 503 }));
  const dana = await makeUser("Dana");
  const signedIn = await createUserSession({
    request: new Request("http://localhost/"),
    userId: dana.id,
    remember: false,
    redirectTo: "/",
  });
  const request = new Request("http://localhost/search", {
    method: "POST",
    headers: { Cookie: signedIn.headers.get("Set-Cookie") ?? "" },
    body: formOf({ title: "Zanzibar Nights", author: "A. Writer", cover: "", openLibraryKey: "/works/OL8812W" }),
  });
  expect(await bodyOf(await searchAction(routeArgs(request)))).toMatchObject({ success: true });
  expect(await prisma.book.findFirstOrThrow({ where: { userId: dana.id } })).toMatchObject({ cover: "" });
});

// @vitest-environment node
import { makeBook, makeUser, prisma } from "../../test/db";

import { checkIn, checkOut, checkOutByEmail, deskFriends, findOnShelf, loansOut, pastBorrowers } from "./checkout.server";
import { placeHold } from "./hold.server";
import { addNames, nameList } from "./name-list.server";
import { createFriendship } from "./user.server";

afterEach(() => {
  vi.unstubAllGlobals();
});

// A book of Dana's with an ISBN, as a class set would be
async function copyOf(userId: string, title: string, details: { isbn?: string; openLibraryKey?: string } = {}) {
  const book = await makeBook(userId, title);
  return prisma.book.update({ where: { id: book.id }, data: details });
}

test("a scanned barcode finds the copy saved with either form of its ISBN", async () => {
  const dana = await makeUser("Dana");
  const wonder = await copyOf(dana.id, "Wonder", { isbn: "0375869026" });
  await copyOf((await makeUser("Priya")).id, "Wonder", { isbn: "9780375869020" });

  // Only Dana's own copy
  expect((await findOnShelf(dana.id, "9780375869020")).map((book) => book.id)).toEqual([wonder.id]);
  expect((await findOnShelf(dana.id, "978-0-375-86902-0")).map((book) => book.id)).toEqual([wonder.id]);
});

test("another edition's barcode finds the book through Open Library's work", async () => {
  const dana = await makeUser("Dana");
  const key = `/works/OL${crypto.randomUUID().slice(0, 8)}W`;
  const holes = await copyOf(dana.id, "Holes", { isbn: "0440414806", openLibraryKey: key });
  vi.stubGlobal("fetch", async () =>
    new Response(JSON.stringify({ docs: [{ key, title: "Holes", author_name: ["Louis Sachar"] }] }), { status: 200 }),
  );
  // A paperback with a barcode of its own
  expect((await findOnShelf(dana.id, "9780374332662")).map((book) => book.id)).toEqual([holes.id]);
});

test("typed words find titles and authors on the shelf", async () => {
  const dana = await makeUser("Dana");
  const word = `Zq${crypto.randomUUID().slice(0, 6)}`;
  const book = await copyOf(dana.id, `The ${word} Tree`);
  expect((await findOnShelf(dana.id, word.toLowerCase())).map((found) => found.id)).toEqual([book.id]);
  expect(await findOnShelf(dana.id, "z")).toEqual([]);
});

test("each typed word can match the title or the author, whatever the apostrophe", async () => {
  const dana = await makeUser("Dana");
  const word = `Zq${crypto.randomUUID().slice(0, 6)}`;
  const book = await prisma.book.update({
    where: { id: (await makeBook(dana.id, `The ${word}’s Stone`)).id },
    data: { author: "J. K. Rowling" },
  });
  const ids = async (query: string) => (await findOnShelf(dana.id, query)).map((found) => found.id);
  expect(await ids(`${word} rowling`)).toEqual([book.id]);
  expect(await ids(`${word.toLowerCase()}'s stone`)).toEqual([book.id]);
  expect(await ids(`${word} tolkien`)).toEqual([]);
});

test("of a class set, a copy on the shelf goes to a name on the list; back, it's asked for by whoever's waiting", async () => {
  const dana = await makeUser("Dana");
  const copies = [
    await copyOf(dana.id, "Wonder", { isbn: "0375869026" }),
    await copyOf(dana.id, "Wonder", { isbn: "0375869026" }),
  ];
  await addNames(dana.id, ["Theo", "Ava Chen"]);
  const [ava, theo] = await nameList(dana.id);
  const bookIds = copies.map((copy) => copy.id);

  const first = await checkOut(dana.id, { bookIds, personId: theo.id, weeks: 2 });
  expect(first).toMatchObject({ title: "Wonder", person: { firstname: "Theo" } });
  const second = await checkOut(dana.id, { bookIds, personId: ava.id, weeks: 2 });
  expect(second).toMatchObject({ person: { firstname: "Ava" } });
  // None left to lend
  expect(await checkOut(dana.id, { bookIds, personId: ava.id, weeks: 2 })).toMatchObject({ ok: false });
  expect((await loansOut(dana.id)).map((book) => book.borrower?.firstname).sort()).toEqual(["Ava", "Theo"]);

  // A friend waiting for it hears when it's back
  const friend = await makeUser("Friend");
  await placeHold(copies[0].id, friend.id);
  expect(await checkIn(dana.id, copies[0].id)).toMatchObject({ title: "Wonder", person: { firstname: "Theo" } });
  expect((await prisma.book.findUniqueOrThrow({ where: { id: copies[0].id } })).borrowerId).toBeNull();
  expect(
    await prisma.notification.count({ where: { type: "BOOK_REQUEST", bookId: copies[0].id, senderId: friend.id } }),
  ).toBe(1);
  // It isn't out any more
  expect(await checkIn(dana.id, copies[0].id)).toBeNull();
});

test("only your own books, and only names on your list", async () => {
  const dana = await makeUser("Dana");
  const priya = await makeUser("Priya");
  const theirs = await copyOf(priya.id, "Holes");
  const mine = await copyOf(dana.id, "Holes");
  await addNames(dana.id, ["Theo"]);
  await addNames(priya.id, ["Mo"]);
  const [theo] = await nameList(dana.id);
  const [mo] = await nameList(priya.id);

  expect(await checkOut(dana.id, { bookIds: [theirs.id], personId: theo.id, weeks: 2 })).toMatchObject({ ok: false });
  expect(await checkOut(dana.id, { bookIds: [mine.id], personId: mo.id, weeks: 2 })).toMatchObject({ ok: false });
  await checkOut(priya.id, { bookIds: [theirs.id], personId: mo.id, weeks: 2 });
  expect(await checkIn(dana.id, theirs.id)).toBeNull();
});

test("a friend on Stacks can be lent to from the desk, and is told", async () => {
  const dana = await makeUser("Dana");
  const priya = await makeUser("Priya");
  const stranger = await makeUser("Stranger");
  await createFriendship(dana.id, priya.id);
  const book = await makeBook(dana.id, "Wonder");

  expect((await deskFriends(dana.id)).map((friend) => friend.id)).toEqual([priya.id]);
  // Not someone who isn't a friend or on the list
  expect(await checkOut(dana.id, { bookIds: [book.id], personId: stranger.id, weeks: 2 })).toMatchObject({ ok: false });
  expect(await checkOut(dana.id, { bookIds: [book.id], personId: priya.id, weeks: 2 })).toMatchObject({
    ok: true,
    title: "Wonder",
    told: true,
  });
  expect((await prisma.book.findUniqueOrThrow({ where: { id: book.id } })).borrowerId).toBe(priya.id);
  expect(await prisma.notification.count({ where: { receiverId: priya.id } })).toBeGreaterThan(0);
});

test("someone new with an email address is lent to by email", async () => {
  const dana = await makeUser("Dana");
  const book = await makeBook(dana.id, "Holes");
  const email = `sam.${crypto.randomUUID()}@example.test`;
  const lent = await checkOutByEmail(dana.id, { bookIds: [book.id], name: "Sam Rivera", email, weeks: 2 });
  expect(lent).toMatchObject({ ok: true, title: "Holes", person: { firstname: "Sam", surname: "Rivera" } });
  const sam = await prisma.user.findUniqueOrThrow({ where: { email } });
  expect(sam.invitedAt).not.toBe(null);
  expect((await prisma.book.findUniqueOrThrow({ where: { id: book.id } })).borrowerId).toBe(sam.id);
  // A bad address is said, and nothing's lent
  const other = await makeBook(dana.id, "Wonder");
  expect(await checkOutByEmail(dana.id, { bookIds: [other.id], name: "Sam", email: "nope", weeks: 2 })).toMatchObject({
    ok: false,
  });
});

test("someone lent to by email before is suggested, and lent to again by a tap", async () => {
  const dana = await makeUser("Dana");
  const first = await makeBook(dana.id, "Holes");
  const email = `sam.${crypto.randomUUID()}@example.test`;
  await checkOutByEmail(dana.id, { bookIds: [first.id], name: "Sam Rivera", email, weeks: 2 });
  await checkIn(dana.id, first.id);

  const [sam] = await pastBorrowers(dana.id);
  expect(sam).toMatchObject({ firstname: "Sam", surname: "Rivera", waiting: true });
  // The address isn't sent to the page
  expect(sam).not.toHaveProperty("email");

  const second = await makeBook(dana.id, "Wonder");
  expect(await checkOut(dana.id, { bookIds: [second.id], personId: sam.id, weeks: 2 })).toMatchObject({
    ok: true,
    told: true,
  });
  expect((await prisma.book.findUniqueOrThrow({ where: { id: second.id } })).borrowerId).toBe(sam.id);
});

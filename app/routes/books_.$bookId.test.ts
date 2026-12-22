// @vitest-environment node
import { createFriendship } from "~/models/user.server";
import { sessionStorage } from "~/session.server";

import { makeBook, makeUser, prisma } from "../../test/db";
import { routeArgs, statusOf } from "../../test/route";

import { action, loader } from "./books_.$bookId";

// A post to a book's page, signed in as someone
async function post(userId: string, bookId: string, fields: Record<string, string>) {
  const session = await sessionStorage.getSession();
  session.set("userId", userId);
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  return action(
    routeArgs(
      new Request(`http://localhost/books/${bookId}`, {
        method: "POST",
        body,
        headers: { Cookie: await sessionStorage.commitSession(session) },
      }),
      { bookId },
    ),
  ).catch((error: unknown) => error);
}

test("on a friend's copy you've never had, your marks go on the book itself", async () => {
  const me = await makeUser("Me");
  const sam = await makeUser("Sam");
  await createFriendship(me.id, sam.id);
  const theirs = await makeBook(sam.id, "Exhalation");
  await prisma.book.update({ where: { id: theirs.id }, data: { openLibraryKey: "/works/OL20149336W" } });

  await post(me.id, theirs.id, { intent: "toggleRead", read: "true" });
  await post(me.id, theirs.id, { intent: "toggleLove", loved: "true" });
  await post(me.id, theirs.id, { intent: "saveNote", body: "Read it at the library." });

  const note = await prisma.workNote.findUnique({
    where: { userId_workKey: { userId: me.id, workKey: "/works/OL20149336W" } },
  });
  expect(note).toMatchObject({ loved: true, body: "Read it at the library.", title: "Exhalation" });
  expect(note?.readAt).not.toBeNull();
  // Their copy is untouched
  expect(await prisma.readerNote.count({ where: { bookId: theirs.id } })).toBe(0);
});

test("readers of the copy still note the copy, and a copy without a work can't take a stranger's note", async () => {
  const me = await makeUser("Me");
  const mine = await makeBook(me.id, "Dune");
  await prisma.book.update({ where: { id: mine.id }, data: { openLibraryKey: "/works/OL893415W" } });
  await post(me.id, mine.id, { intent: "toggleLove", loved: "true" });
  expect(await prisma.readerNote.count({ where: { bookId: mine.id, userId: me.id, loved: true } })).toBe(1);
  expect(await prisma.workNote.count({ where: { userId: me.id } })).toBe(0);

  // No Open Library work to put it on, and not a reader: refused as before
  const sam = await makeUser("Sam");
  const theirs = await makeBook(sam.id, "Circe");
  const refused = await post(me.id, theirs.id, { intent: "toggleLove", loved: "true" });
  expect(statusOf(refused)).toBe(403);
});

test("asking to borrow is remembered: the page says so after a reload, and asking twice sends one request", async () => {
  const me = await makeUser("Me");
  const sam = await makeUser("Sam");
  await createFriendship(me.id, sam.id);
  const theirs = await makeBook(sam.id, "Piranesi");
  // Nothing to fetch from Open Library
  await prisma.book.update({ where: { id: theirs.id }, data: { detailsFetchedAt: new Date() } });

  const view = async () => {
    const session = await sessionStorage.getSession();
    session.set("userId", me.id);
    const result = await loader(
      routeArgs(
        new Request(`http://localhost/books/${theirs.id}`, {
          headers: { Cookie: await sessionStorage.commitSession(session) },
        }),
        { bookId: theirs.id },
      ),
    );
    return (result as unknown as { data: { requestPending: boolean } }).data;
  };
  expect((await view()).requestPending).toBe(false);

  await post(me.id, theirs.id, { intent: "request" });
  await post(me.id, theirs.id, { intent: "request" });
  const requests = () =>
    prisma.notification.findMany({ where: { type: "BOOK_REQUEST", senderId: me.id, bookId: theirs.id } });
  expect(await requests()).toHaveLength(1);
  expect((await view()).requestPending).toBe(true);

  // Once Sam answers, they can ask again
  await prisma.notification.updateMany({
    where: { type: "BOOK_REQUEST", senderId: me.id, bookId: theirs.id },
    data: { actionTaken: "declined" },
  });
  expect((await view()).requestPending).toBe(false);
});

test("a borrower with no books of their own is asked to add some, until they do or say not now", async () => {
  const maya = await makeUser("Maya");
  const jordan = await makeUser("Jordan");
  await createFriendship(maya.id, jordan.id);
  const lent = await makeBook(jordan.id, "Piranesi");
  const other = await makeBook(jordan.id, "Circe");
  await prisma.book.updateMany({ where: { userId: jordan.id }, data: { detailsFetchedAt: new Date() } });
  await prisma.book.update({ where: { id: lent.id }, data: { borrowerId: maya.id, borrowedAt: new Date() } });
  const loan = await prisma.lendingHistory.create({
    data: { bookId: lent.id, borrowerId: maya.id, borrowedAt: new Date() },
  });
  const asked = async (userId: string, bookId: string, cookie = "") => {
    const session = await sessionStorage.getSession();
    session.set("userId", userId);
    const result = await loader(
      routeArgs(
        new Request(`http://localhost/books/${bookId}`, {
          headers: { Cookie: `${(await sessionStorage.commitSession(session)).split(";")[0]}; ${cookie}` },
        }),
        { bookId },
      ),
    );
    return result.data.addYours;
  };

  expect(await asked(maya.id, lent.id)).toBe(true);
  // Not the lender, nor on a book they've never had
  expect(await asked(jordan.id, lent.id)).toBe(false);
  expect(await asked(maya.id, other.id)).toBe(false);
  // Still there once it's gone back
  await prisma.book.update({ where: { id: lent.id }, data: { borrowerId: null } });
  await prisma.lendingHistory.update({ where: { id: loan.id }, data: { returnedAt: new Date() } });
  expect(await asked(maya.id, lent.id)).toBe(true);
  // "Not now" sets the cookie that puts it away
  const dismissed = (await post(maya.id, lent.id, { intent: "dismissAddYours" })) as {
    init: { headers: Record<string, string> };
  };
  expect(dismissed.init.headers["Set-Cookie"]).toMatch(/^add-yours=dismissed;/);
  expect(await asked(maya.id, lent.id, "add-yours=dismissed")).toBe(false);
  await makeBook(maya.id, "Dune");
  expect(await asked(maya.id, lent.id)).toBe(false);
});

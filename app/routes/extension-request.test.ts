// @vitest-environment node
import { lendBook } from "~/models/book.server";
import { createFriendship } from "~/models/user.server";
import { sessionStorage } from "~/session.server";

import { makeBook, makeUser, prisma } from "../../test/db";
import { routeArgs, statusOf } from "../../test/route";

import { action as bookAction } from "./books_.$bookId";
import { action as notificationsAction } from "./notifications";

const DAY = 24 * 60 * 60 * 1000;

async function signedIn(userId: string, url: string, fields: Record<string, string>) {
  const session = await sessionStorage.getSession();
  session.set("userId", userId);
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  return new Request(url, {
    method: "POST",
    body,
    headers: { Cookie: await sessionStorage.commitSession(session) },
  });
}

const onBook = async (userId: string, bookId: string, fields: Record<string, string>) =>
  bookAction(
    routeArgs(await signedIn(userId, `http://localhost/books/${bookId}`, fields), { bookId }),
  ).catch((error: unknown) => error);

const onNotifications = async (userId: string, fields: Record<string, string>) =>
  notificationsAction(
    routeArgs(await signedIn(userId, "http://localhost/notifications", fields)),
  );

async function lent() {
  const sam = await makeUser("Sam");
  const me = await makeUser("Me");
  await createFriendship(me.id, sam.id);
  const book = await makeBook(sam.id, "Piranesi");
  await lendBook(book.id, me.id, 2);
  const { dueDate } = await prisma.book.findUniqueOrThrow({ where: { id: book.id } });
  return { sam, me, book, dueDate: dueDate! };
}

const request = (bookId: string) =>
  prisma.notification.findFirstOrThrow({ where: { type: "EXTENSION_REQUEST", bookId } });

test("the borrower asks once for more time, and a yes moves the due date and tells them", async () => {
  const { sam, me, book, dueDate } = await lent();

  await onBook(me.id, book.id, { intent: "askForTime", weeks: "2", note: "  Halfway through, slow week  " });
  await onBook(me.id, book.id, { intent: "askForTime", weeks: "4" });
  expect(await prisma.notification.count({ where: { type: "EXTENSION_REQUEST", bookId: book.id } })).toBe(1);
  const asked = await request(book.id);
  expect(asked).toMatchObject({
    receiverId: sam.id,
    senderId: me.id,
    weeks: 2,
    message: "Halfway through, slow week",
  });

  await onNotifications(sam.id, { notificationId: asked.id, extension: "approve" });
  const after = await prisma.book.findUniqueOrThrow({ where: { id: book.id } });
  expect(after.dueDate!.getTime() - dueDate.getTime()).toBe(14 * DAY);
  expect((await request(book.id)).actionTaken).toBe("approved");
  expect(
    await prisma.notification.count({ where: { type: "LOAN_EXTENDED", receiverId: me.id } }),
  ).toBe(1);
});

test("a no leaves the date alone and tells the borrower", async () => {
  const { sam, me, book, dueDate } = await lent();
  await onBook(me.id, book.id, { intent: "askForTime", weeks: "1" });
  await onNotifications(sam.id, { notificationId: (await request(book.id)).id, extension: "decline" });

  const after = await prisma.book.findUniqueOrThrow({ where: { id: book.id } });
  expect(after.dueDate).toEqual(dueDate);
  expect((await request(book.id)).actionTaken).toBe("declined");
  expect(
    await prisma.notification.count({ where: { type: "EXTENSION_DECLINED", receiverId: me.id } }),
  ).toBe(1);
});

test("only the borrower can ask, and returning the book closes the request", async () => {
  const { sam, me, book } = await lent();
  const stranger = await makeUser("Stranger");
  expect(statusOf(await onBook(stranger.id, book.id, { intent: "askForTime", weeks: "1" }))).toBe(403);

  await onBook(me.id, book.id, { intent: "askForTime", weeks: "1" });
  await onBook(me.id, book.id, { intent: "return" });
  expect((await request(book.id)).actionTaken).toBe("returned");
  // A yes after it's back does nothing
  await onNotifications(sam.id, { notificationId: (await request(book.id)).id, extension: "approve" });
  expect(await prisma.notification.count({ where: { type: "LOAN_EXTENDED", bookId: book.id } })).toBe(0);
});

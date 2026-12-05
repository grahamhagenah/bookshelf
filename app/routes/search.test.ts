// @vitest-environment node
import { sessionStorage } from "~/session.server";

import { makeUser, prisma } from "../../test/db";
import { bodyOf, routeArgs } from "../../test/route";

import { action } from "./search";

async function post(userId: string, fields: Record<string, string>) {
  const session = await sessionStorage.getSession();
  session.set("userId", userId);
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  return action(
    routeArgs(
      new Request("http://localhost/search", {
        method: "POST",
        body,
        headers: { Cookie: await sessionStorage.commitSession(session) },
      }),
    ),
  );
}

test("I read it puts a result on Also read, not the shelf, and off the list", async () => {
  const me = await makeUser("Me");
  await prisma.wantToRead.create({
    data: { userId: me.id, title: "Beloved", author: "Toni Morrison", cover: "", openLibraryKey: "/works/OL1W" },
  });
  const result = await post(me.id, {
    intent: "read",
    title: "Beloved",
    author: "Toni Morrison",
    cover: "123",
    openLibraryKey: "/works/OL1W",
  });
  expect(await bodyOf(result)).toMatchObject({ success: true, read: true });
  const note = await prisma.workNote.findFirstOrThrow({ where: { userId: me.id } });
  expect(note).toMatchObject({ workKey: "/works/OL1W", title: "Beloved", cover: "https://covers.openlibrary.org/b/id/123-L.jpg" });
  expect(note.readAt).not.toBeNull();
  expect(await prisma.book.count({ where: { userId: me.id } })).toBe(0);
  expect(await prisma.wantToRead.count({ where: { userId: me.id } })).toBe(0);
});

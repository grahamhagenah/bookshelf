// @vitest-environment node
import { sessionStorage } from "~/session.server";

import { makeBook, makeUser, prisma } from "../../test/db";
import { routeArgs } from "../../test/route";

import { loader } from "./dashboard_.catalog";
import { action, loader as bookLoader } from "./dashboard_.catalog_.$olid";

vi.hoisted(() => {
  process.env.SESSION_SECRET ??= "test-secret";
});

const cookie = async (userId: string) => {
  const session = await sessionStorage.getSession();
  session.set("userId", userId);
  return sessionStorage.commitSession(session);
};

const olid = () => `OL${Math.floor(Math.random() * 1e12)}W`;

test("admins see the catalog, filtered and searched; anyone else is turned away", async () => {
  const word = `Qx${crypto.randomUUID().slice(0, 6)}`;
  const [shelved, popular, junk] = [olid(), olid(), olid()];
  await prisma.catalogBook.createMany({
    data: [
      { key: `/works/${shelved}`, title: `${word} Shelved`, editions: 3 },
      { key: `/works/${popular}`, title: `${word} Popular`, editions: 400, coverId: 5, subjects: "Fiction" },
      { key: `/works/${junk}`, title: `${word} Junk`, hidden: true },
    ],
  });
  const reader = await makeUser("Reader");
  const copy = await makeBook(reader.id, `${word} Shelved`);
  await prisma.book.update({ where: { id: copy.id }, data: { openLibraryKey: `/works/${shelved}` } });

  const ask = async (userId: string, search: string) =>
    loader(routeArgs(new Request(`http://localhost/dashboard/catalog?${search}`, { headers: { Cookie: await cookie(userId) } })));

  await expect(ask(reader.id, `q=${word}`)).rejects.toMatchObject({ status: 403 });

  const admin = await makeUser("Admin");
  await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true } });
  const titles = async (search: string) => (await ask(admin.id, search)).books.map((book) => book.title);

  // Most editions first, hidden ones left out
  expect(await titles(`q=${word}`)).toEqual([`${word} Popular`, `${word} Shelved`]);
  expect(await titles(`q=${word}&show=shelves`)).toEqual([`${word} Shelved`]);
  expect(await titles(`q=${word}&show=popular`)).toEqual([`${word} Popular`]);
  expect(await titles(`q=${word}&show=no-cover`)).toEqual([`${word} Shelved`]);
  expect(await titles(`q=${word}&show=hidden`)).toEqual([`${word} Junk`]);
  const shelvedRow = (await ask(admin.id, `q=${word}&show=shelves`)).books[0];
  expect(shelvedRow.copies).toBe(1);
});

test("an admin fixes a book by hand, hides it, and lets Open Library update it again", async () => {
  const id = olid();
  const key = `/works/${id}`;
  await prisma.catalogBook.create({ data: { key, title: "Flowers for Algernon [by] Daniel Keyes", editions: 50 } });
  const admin = await makeUser("Admin");
  await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true } });
  const headers = { Cookie: await cookie(admin.id) };
  const post = (fields: Record<string, string>) =>
    action(
      routeArgs(
        new Request(`http://localhost/dashboard/catalog/${id}`, { method: "POST", headers, body: new URLSearchParams(fields) }),
        { olid: id },
      ),
    );

  await post({ intent: "fix", title: "Flowers for Algernon", author: "Daniel Keyes", year: "1966", pages: "", cover: "https://covers.openlibrary.org/b/id/123-L.jpg" });
  expect(await prisma.catalogBook.findUniqueOrThrow({ where: { key } })).toMatchObject({
    title: "Flowers for Algernon",
    author: "Daniel Keyes",
    year: 1966,
    pages: null,
    coverId: 123,
    editedAt: expect.any(Date),
  });

  await post({ intent: "hide" });
  expect((await prisma.catalogBook.findUniqueOrThrow({ where: { key } })).hidden).toBe(true);
  await post({ intent: "undo" });
  expect((await prisma.catalogBook.findUniqueOrThrow({ where: { key } })).editedAt).toBeNull();

  // A title is needed
  const refused = await post({ intent: "fix", title: " " });
  expect((refused as { data: { error: boolean } }).data.error).toBe(true);

  // The page itself, with Open Library's covers streamed in
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ covers: [9] })));
  const page = await bookLoader(routeArgs(new Request(`http://localhost/dashboard/catalog/${id}`, { headers }), { olid: id }));
  expect(page.book.title).toBe("Flowers for Algernon");
  expect(await page.covers).toEqual([9]);
  vi.unstubAllGlobals();

  await expect(
    bookLoader(routeArgs(new Request("http://localhost/dashboard/catalog/nope", { headers }), { olid: "nope" })),
  ).rejects.toMatchObject({ status: 404 });
});

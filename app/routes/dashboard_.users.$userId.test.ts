// @vitest-environment node
import { sessionStorage } from "~/session.server";

import { makeBook, makeUser, prisma } from "../../test/db";
import { bodyOf, routeArgs } from "../../test/route";

import { loader } from "./dashboard_.users.$userId";

vi.hoisted(() => {
  process.env.SESSION_SECRET ??= "test-secret";
});

const visit = async (viewerId: string, userId: string) => {
  const session = await sessionStorage.getSession();
  session.set("userId", viewerId);
  return loader(
    routeArgs(
      new Request(`http://localhost/dashboard/users/${userId}`, {
        headers: { Cookie: await sessionStorage.commitSession(session) },
      }),
      { userId },
    ),
  );
};

test("an admin sees someone's whole shelf; anyone else is turned away", async () => {
  const reader = await makeUser("Reader");
  await makeBook(reader.id, "Piranesi");
  const kept = await makeBook(reader.id, "Kept Back");
  await prisma.book.update({ where: { id: kept.id }, data: { hiddenFromPage: true } });

  const stranger = await makeUser("Stranger");
  await expect(visit(stranger.id, reader.id)).rejects.toMatchObject({ status: 403 });

  const admin = await makeUser("Admin");
  await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true } });
  const shelf = (await bodyOf(await visit(admin.id, reader.id))) as {
    name: string;
    bookListItems: { title: string }[];
  };
  expect(shelf.name).toBe("Reader Reader");
  // As a friend sees it: books kept off the public page too
  expect(shelf.bookListItems.map((book) => book.title).sort()).toEqual(["Kept Back", "Piranesi"]);

  await expect(visit(admin.id, "no-such-user")).rejects.toMatchObject({ status: 404 });
});

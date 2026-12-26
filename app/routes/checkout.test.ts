// @vitest-environment node
import { nameList } from "~/models/name-list.server";
import { sessionStorage } from "~/session.server";

import { makeBook, makeUser, prisma } from "../../test/db";
import { bodyOf, routeArgs, statusOf } from "../../test/route";

import { action, loader } from "./checkout";

async function cookieFor(userId: string) {
  const session = await sessionStorage.getSession();
  session.set("userId", userId);
  return sessionStorage.commitSession(session);
}

async function post(userId: string, fields: Record<string, string>) {
  const result = await action(
    routeArgs(
      new Request("http://localhost/checkout", {
        method: "POST",
        headers: { Cookie: await cookieFor(userId) },
        body: new URLSearchParams(fields),
      }),
    ),
  );
  return { status: statusOf(result), body: (await bodyOf(result)) as { done?: string | null; error?: string } };
}

test("scan, lend to a new name, and they're on the list; scan again and take it back", async () => {
  const dana = await makeUser("Dana");
  const book = await makeBook(dana.id, "Wonder");
  await prisma.book.update({ where: { id: book.id }, data: { isbn: "0375869026" } });

  const scanned = (await bodyOf(
    await loader(
      routeArgs(new Request("http://localhost/checkout?q=9780375869020", { headers: { Cookie: await cookieFor(dana.id) } })),
    ),
  )) as { found: { id: string }[] };
  expect(scanned.found.map((copy) => copy.id)).toEqual([book.id]);

  const lent = await post(dana.id, { intent: "lend", bookId: book.id, name: "Theo Park", weeks: "2" });
  expect(lent.body.done).toBe("Wonder is out to Theo Park, due in 2 weeks.");
  const [theo] = await nameList(dana.id);
  expect(theo).toMatchObject({ firstname: "Theo", surname: "Park" });
  expect((await prisma.book.findUniqueOrThrow({ where: { id: book.id } })).borrowerId).toBe(theo.id);

  const back = await post(dana.id, { intent: "return", bookId: book.id });
  expect(back.body.done).toBe("Wonder is back from Theo Park.");

  // Lending with no name says so
  expect(await post(dana.id, { intent: "lend", bookId: book.id, name: " " })).toMatchObject({
    status: 400,
    body: { error: "Add their name." },
  });
});

test("a scanned book not on the shelf is added at the desk, ready to lend", async () => {
  const dana = await makeUser("Dana");
  const isbn = `978${String(Math.random()).slice(2, 12)}`;
  const key = `/works/OL${crypto.randomUUID().slice(0, 8)}W`;
  vi.stubGlobal("fetch", async () =>
    new Response(JSON.stringify({ docs: [{ key, title: "Frindle", author_name: ["Andrew Clements"], isbn: [isbn] }] }), {
      status: 200,
    }),
  );

  const added = await action(
    routeArgs(
      new Request("http://localhost/checkout", {
        method: "POST",
        headers: { Cookie: await cookieFor(dana.id) },
        body: new URLSearchParams({ intent: "add", isbn }),
      }),
    ),
  );
  // Back to the desk with it found
  expect(added).toBeInstanceOf(Response);
  expect((added as Response).headers.get("Location")).toBe(`/checkout?q=${isbn}`);
  expect(await prisma.book.findFirst({ where: { userId: dana.id, isbn }, select: { title: true } })).toEqual({
    title: "Frindle",
  });

  // One Open Library doesn't know says where to go instead
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ docs: [] }), { status: 200 }));
  const unknown = await post(dana.id, { intent: "add", isbn: `978${String(Math.random()).slice(2, 12)}` });
  expect(unknown.status).toBe(400);
  expect(unknown.body.error).toMatch(/couldn't find that ISBN/);
  vi.unstubAllGlobals();
});

test("the desk asks a teacher what they need once there are names, until they put it away", async () => {
  const dana = await makeUser("Dana");
  await makeBook(dana.id, "Wonder");
  const asked = async (cookie?: string) =>
    (
      (await bodyOf(
        await loader(
          routeArgs(
            new Request("http://localhost/checkout", {
              headers: { Cookie: [await cookieFor(dana.id), cookie].filter(Boolean).join("; ") },
            }),
          ),
        ),
      )) as { askClassroom: boolean }
    ).askClassroom;

  // Not before anyone's on the list
  expect(await asked()).toBe(false);
  await post(dana.id, { intent: "addNames", names: "Theo Park" });
  expect(await asked()).toBe(true);

  const dismissed = await action(
    routeArgs(
      new Request("http://localhost/checkout", {
        method: "POST",
        headers: { Cookie: await cookieFor(dana.id) },
        body: new URLSearchParams({ intent: "dismissAsk" }),
      }),
    ),
  );
  const setCookie = (dismissed as { init?: ResponseInit }).init?.headers as Record<string, string>;
  expect(setCookie["Set-Cookie"]).toMatch(/^classroom-ask=dismissed;/);
  expect(await asked("classroom-ask=dismissed")).toBe(false);
});

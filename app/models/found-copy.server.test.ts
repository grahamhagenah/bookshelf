// @vitest-environment node
process.env.SESSION_SECRET ??= "test-secret";
import { makeUser, prisma } from "../../test/db";
import { readPicked } from "../found-copy";

import {
  createFoundCopies,
  getFoundCopy,
  holderOf,
  passOn,
  pickUp,
  pickUpByEmail,
  readersOf,
  readPassToken,
  tellEarlierReaders,
} from "./found-copy.server";

const dracula = {
  title: "Dracula",
  author: "Bram Stoker",
  key: "/works/OL85892W",
  cover: "https://covers.openlibrary.org/b/id/12216503-L.jpg",
};

vi.mock("./openlibrary.server", () => ({
  fillInBookOnce: vi.fn(async () => undefined),
}));

test("keeps only what looks like a picked book", () => {
  expect(readPicked(JSON.stringify([dracula]))).toEqual([dracula]);
  expect(
    readPicked(
      JSON.stringify([
        { title: "  ", author: "x" },
        {
          title: "Piranesi",
          key: "javascript:1",
          cover: "https://evil.test/a.jpg",
        },
      ]),
    ),
  ).toEqual([{ title: "Piranesi", author: "", key: null, cover: "" }]);
  expect(readPicked("not json")).toEqual([]);
  expect(readPicked(JSON.stringify(Array(80).fill(dracula)))).toHaveLength(60);
});

test("a found copy goes onto each finder's shelf and off it when they pass it on", async () => {
  const [code] = await createFoundCopies([dracula], "A bench in Leeds");
  if (!code) throw new Error("no copy made");
  expect(code).toMatch(/^[2-9A-HJKMNP-Z]{5}$/);
  // Typed in lowercase, it's still found
  expect((await getFoundCopy(code.toLowerCase()))?.code).toBe(code);

  const ana = await makeUser("Ana");
  await pickUp(code, ana, "The bench");
  let copy = await getFoundCopy(code);
  expect(holderOf(copy!.events)?.userId).toBe(ana.id);
  const anasCopy = await prisma.book.findMany({
    where: { userId: ana.id, title: "Dracula" },
  });
  expect(anasCopy).toHaveLength(1);
  // A second tap doesn't add a second copy
  await pickUp(code, ana, null);
  expect(
    await prisma.book.count({ where: { userId: ana.id, title: "Dracula" } }),
  ).toBe(1);

  // Only the person who has it can pass it on
  const ben = await makeUser("Ben");
  expect(await passOn(code, ben.id, "Somewhere")).toBe(null);
  await passOn(code, ana.id, "A café in York");
  expect(
    await prisma.book.count({ where: { userId: ana.id, title: "Dracula" } }),
  ).toBe(0);

  await pickUp(code, ben, null);
  copy = await getFoundCopy(code);
  expect(copy!.events.map((event) => event.kind)).toEqual([
    "left",
    "picked",
    "passed",
    "picked",
  ]);
  expect(readersOf(copy!.events)).toBe(2);
});

test("someone finding it before the last reader said they'd left it ends that reader's turn", async () => {
  const [code] = await createFoundCopies([dracula], null);
  if (!code) throw new Error("no copy made");
  const cara = await makeUser("Cara");
  const dev = await makeUser("Dev");
  await pickUp(code, cara, null);
  await pickUp(code, dev, null);
  const copy = await getFoundCopy(code);
  expect(holderOf(copy!.events)?.userId).toBe(dev.id);
  expect(
    await prisma.book.count({ where: { userId: cara.id, title: "Dracula" } }),
  ).toBe(0);
});

const sent = vi.hoisted(() => ({
  welcome: [] as {
    toEmail: string;
    passLink: string;
    claimLink: string | null;
  }[],
  again: [] as { toEmail: string; place: string | null; readers: number }[],
}));
vi.mock("../email.server", () => ({
  sendFoundWelcomeEmail: vi.fn(async (email) => {
    sent.welcome.push(email);
    return { success: true };
  }),
  sendFoundAgainEmail: vi.fn(async (email) => {
    sent.again.push(email);
    return { success: true };
  }),
}));

const address = () => `finder.${crypto.randomUUID()}@example.test`;

test("taking a book with just an email makes a waiting account and emails the links", async () => {
  const [code] = await createFoundCopies([dracula], null);
  if (!code) throw new Error("no copy made");
  const email = address();

  const result = await pickUpByEmail(code, {
    email: ` ${email.toUpperCase()} `,
    name: "Maya Chen",
    place: "A bench",
  });
  expect(result).toEqual({ ok: true, email });
  const maya = await prisma.user.findUniqueOrThrow({ where: { email } });
  expect(maya).toMatchObject({
    firstname: "Maya",
    surname: "Chen",
    discoverable: false,
  });
  expect(maya.invitedAt).not.toBe(null);
  expect(
    await prisma.book.count({ where: { userId: maya.id, title: "Dracula" } }),
  ).toBe(1);
  const copy = await getFoundCopy(code);
  expect(
    await prisma.foundCopyEvent.findFirst({
      where: { copyId: copy!.id, kind: "picked" },
      select: { userId: true, joined: true, place: true },
    }),
  ).toEqual({ userId: maya.id, joined: true, place: "A bench" });

  // The welcome email: a pass-on link for this copy, and one to set up the account
  const welcome = sent.welcome.find((message) => message.toEmail === email)!;
  expect(welcome.claimLink).toContain("/lent/");
  const token = new URL(welcome.passLink).searchParams.get("pass")!;
  expect(readPassToken(token, process.env.SESSION_SECRET!)).toEqual({
    userId: maya.id,
    copyId: copy!.id,
  });

  // The link passes it on, with no password
  await passOn(code, maya.id, "A café in York");
  expect(holderOf((await getFoundCopy(code))!.events)).toBe(null);
});

test("an address that's already a full account is asked to sign in", async () => {
  const [code] = await createFoundCopies([dracula], null);
  if (!code) throw new Error("no copy made");
  const ana = await makeUser("Ana");
  expect(
    await pickUpByEmail(code, { email: ana.email, name: "", place: null }),
  ).toEqual({ ok: false, signIn: true });
  expect(
    await pickUpByEmail(code, { email: "not an email", name: "", place: null }),
  ).toMatchObject({ ok: false });
  expect(holderOf((await getFoundCopy(code))!.events)).toBe(null);
});

test("earlier readers hear when it's found again, unless they turned it off", async () => {
  const [code] = await createFoundCopies([dracula], null);
  if (!code) throw new Error("no copy made");
  const first = address();
  const second = address();
  await pickUpByEmail(code, { email: first, name: "Ira", place: null });
  await pickUpByEmail(code, { email: second, name: "Jo", place: null });
  await vi.waitFor(() =>
    expect(sent.again.some((message) => message.toEmail === first)).toBe(true),
  );
  expect(sent.again.find((message) => message.toEmail === first)).toMatchObject(
    { readers: 2 },
  );

  await prisma.user.update({
    where: { email: first },
    data: { foundEmails: false },
  });
  const ben = await makeUser("Ben");
  await pickUp(code, ben, "A park");
  const copy = (await getFoundCopy(code))!;
  await tellEarlierReaders(copy.id, ben.id, "A park");
  const toFirst = sent.again.filter((message) => message.toEmail === first);
  const toSecond = sent.again.filter((message) => message.toEmail === second);
  expect(toFirst).toHaveLength(1);
  expect(toSecond.at(-1)).toMatchObject({ place: "A park", readers: 3 });
});

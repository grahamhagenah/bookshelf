// @vitest-environment node
import { makeUser, prisma } from "../../test/db";

import {
  createFoundCopies,
  getFoundCopy,
  holderOf,
  passOn,
  pickUp,
  readLine,
  readersOf,
} from "./found-copy.server";

// No Open Library from tests: every lookup finds Dracula
vi.mock("./openlibrary.server", () => {
  const found = {
    title: "Dracula",
    author: "Bram Stoker",
    key: "/works/OL85892W",
    cover: "",
    isbn: "9780141439846",
  };
  return {
    lookupWork: vi.fn(async () => found),
    lookupIsbn: vi.fn(async () => found),
    fillInBookOnce: vi.fn(async () => undefined),
  };
});

test("reads a line as an ISBN or as a title and author", () => {
  expect(readLine("978-0-14-143984-6")).toEqual({ isbn: "9780141439846" });
  expect(readLine("Dracula by Bram Stoker")).toEqual({ title: "Dracula", author: "Bram Stoker" });
  expect(readLine("Dracula — Bram Stoker")).toEqual({ title: "Dracula", author: "Bram Stoker" });
  expect(readLine("Piranesi")).toEqual({ title: "Piranesi", author: "" });
  expect(readLine("   ")).toBe(null);
});

test("a found copy goes onto each finder's shelf and off it when they pass it on", async () => {
  const [code] = await createFoundCopies(["Dracula by Bram Stoker", ""], "A bench in Leeds");
  if (!code) throw new Error("no copy made");
  expect(code).toMatch(/^[2-9A-HJKMNP-Z]{5}$/);
  // Typed in lowercase, it's still found
  expect((await getFoundCopy(code.toLowerCase()))?.code).toBe(code);

  const ana = await makeUser("Ana");
  await pickUp(code, ana, "The bench");
  let copy = await getFoundCopy(code);
  expect(holderOf(copy!.events)?.userId).toBe(ana.id);
  const anasCopy = await prisma.book.findMany({ where: { userId: ana.id, title: "Dracula" } });
  expect(anasCopy).toHaveLength(1);
  // A second tap doesn't add a second copy
  await pickUp(code, ana, null);
  expect(await prisma.book.count({ where: { userId: ana.id, title: "Dracula" } })).toBe(1);

  // Only the person who has it can pass it on
  const ben = await makeUser("Ben");
  expect(await passOn(code, ben.id, "Somewhere")).toBe(null);
  await passOn(code, ana.id, "A café in York");
  expect(await prisma.book.count({ where: { userId: ana.id, title: "Dracula" } })).toBe(0);

  await pickUp(code, ben, null);
  copy = await getFoundCopy(code);
  expect(copy!.events.map((event) => event.kind)).toEqual(["left", "picked", "passed", "picked"]);
  expect(readersOf(copy!.events)).toBe(2);
});

test("someone finding it before the last reader said they'd left it ends that reader's turn", async () => {
  const [code] = await createFoundCopies(["9780141439846"], null);
  if (!code) throw new Error("no copy made");
  const cara = await makeUser("Cara");
  const dev = await makeUser("Dev");
  await pickUp(code, cara, null);
  await pickUp(code, dev, null);
  const copy = await getFoundCopy(code);
  expect(holderOf(copy!.events)?.userId).toBe(dev.id);
  expect(await prisma.book.count({ where: { userId: cara.id, title: "Dracula" } })).toBe(0);
});

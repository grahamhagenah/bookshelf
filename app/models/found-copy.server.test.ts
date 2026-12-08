// @vitest-environment node
import { makeUser, prisma } from "../../test/db";
import { readPicked } from "../found-copy";

import {
  createFoundCopies,
  getFoundCopy,
  holderOf,
  passOn,
  pickUp,
  readersOf,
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

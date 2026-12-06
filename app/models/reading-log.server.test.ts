// @vitest-environment node
import { makeBook, makeUser, prisma } from "../../test/db";
import { badReadDate, parseReadDate } from "../utils";

import { setRead } from "./book.server";
import { getReadings } from "./stats.server";
import { finishWish } from "./wish.server";
import { saveWorkNote } from "./work-note.server";

const now = new Date("2026-06-15T12:00:00Z");

test("a finish date is a real past day, kept at noon UTC", () => {
  expect(parseReadDate("2026-03-14", now)?.toISOString()).toBe("2026-03-14T12:00:00.000Z");
  // A day ahead is allowed, for time zones ahead of the server
  expect(parseReadDate("2026-06-16", now)).not.toBeNull();
  expect(parseReadDate("2026-06-20", now)).toBeNull();
  expect(parseReadDate("2026-02-30", now)).toBeNull();
  expect(parseReadDate("14/03/2026", now)).toBeNull();
  expect(parseReadDate("", now)).toBeNull();
  expect(parseReadDate(null, now)).toBeNull();
});

test("marking a copy read keeps the day given", async () => {
  const me = await makeUser("Me");
  const book = await makeBook(me.id);
  await setRead(book.id, me.id, true, new Date("2026-03-14T12:00:00Z"));
  expect((await getReadings(me.id))[0].readAt.toISOString()).toBe("2026-03-14T12:00:00.000Z");
  // Changing it later
  await setRead(book.id, me.id, true, new Date("2026-02-01T12:00:00Z"));
  expect((await getReadings(me.id))[0].readAt.toISOString()).toBe("2026-02-01T12:00:00.000Z");
});

test("a book read elsewhere keeps the day given", async () => {
  const me = await makeUser("Me");
  await saveWorkNote(
    me.id,
    { key: "/works/OL1W", title: "Library book", author: "A", cover: "" },
    { read: true, readAt: new Date("2025-11-02T12:00:00Z") },
  );
  const [reading] = await getReadings(me.id);
  expect(reading).toMatchObject({ title: "Library book" });
  expect(reading.readAt.toISOString()).toBe("2025-11-02T12:00:00.000Z");
});

test("finishing a want-to-read book moves it to Also read", async () => {
  const me = await makeUser("Me");
  const known = await prisma.wantToRead.create({
    data: { userId: me.id, title: "Known", author: "A", cover: "", openLibraryKey: "/works/OL5W" },
  });
  const unknown = await prisma.wantToRead.create({
    data: { userId: me.id, title: "Unplaced", author: "B", cover: "", isbn: "9780000000001" },
  });

  await finishWish(known.id, me.id);
  await finishWish(unknown.id, me.id, new Date("2026-01-10T12:00:00Z"));

  expect(await prisma.wantToRead.count({ where: { userId: me.id } })).toBe(0);
  const notes = await prisma.workNote.findMany({ where: { userId: me.id }, orderBy: { title: "asc" } });
  expect(notes.map((note) => [note.title, note.workKey])).toEqual([
    ["Known", "/works/OL5W"],
    ["Unplaced", "import:isbn:9780000000001"],
  ]);
  expect(notes.every((note) => note.readAt)).toBe(true);
  expect(notes[1].readAt?.toISOString()).toBe("2026-01-10T12:00:00.000Z");
  // Someone else's can't be finished
  const other = await makeUser("Other");
  const theirs = await prisma.wantToRead.create({
    data: { userId: other.id, title: "Theirs", author: "C", cover: "" },
  });
  expect(await finishWish(theirs.id, me.id)).toBeNull();
});

test("a read date that was sent but can't be used is refused, not today", () => {
  expect(badReadDate("0002-03-14")).toBe(true);
  expect(badReadDate("2025-02-30")).toBe(true);
  expect(badReadDate("2025-03-14")).toBe(false);
  expect(badReadDate("")).toBe(false);
  expect(badReadDate(null)).toBe(false);
});

// @vitest-environment node
import { makeBook, makeUser, prisma } from "../../test/db";

import { categorySubjects, googleBooksStatus, plainDescription } from "./google-books.server";
import { fillInBook } from "./openlibrary.server";

const reply = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

// Open Library knows the work but has no description or subjects for it;
// Google Books answers with the given volumes
function stubSources(volumes: Record<string, unknown>[]) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (input: string | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.startsWith("https://openlibrary.org/search.json"))
      return reply({ docs: [{ key: "/works/OL77W", title: "Small Things" }] });
    if (url.startsWith("https://openlibrary.org/works/")) return reply({});
    if (url.startsWith("https://www.googleapis.com/books/v1/volumes"))
      return reply({ items: volumes.map((volumeInfo) => ({ volumeInfo })) });
    throw new Error(`Unexpected fetch: ${url}`);
  });
  return calls;
}

// Each test its own book: a copy filled in by one would answer for the next
async function blankBook(title: string, isbn: string | null = null) {
  isbn = isbn && `${isbn.slice(0, 7)}${String(Math.random()).slice(2, 8)}`;
  const owner = await makeUser("Olive");
  const book = await makeBook(owner.id, title);
  await prisma.book.update({
    where: { id: book.id },
    data: { author: "Claire Keegan", body: "", subjects: null, isbn, cover: "" },
  });
  return book;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("Google's description and categories fill what Open Library lacks", async () => {
  vi.stubEnv("GOOGLE_BOOKS_API_KEY", "test-key");
  const calls = stubSources([
    {
      title: "Small Things Like These",
      authors: ["Claire Keegan"],
      description: "<p>It is 1985, in an Irish town.</p><p>Bill Furlong, a <b>coal merchant</b> &amp; father&hellip;</p>",
      categories: ["Fiction / Literary", "Fiction / General"],
    },
  ]);
  const book = await blankBook("Small Things Like These", "9780802158741");

  await fillInBook(book.id);

  const filled = await prisma.book.findUniqueOrThrow({ where: { id: book.id } });
  expect(filled.body).toBe("It is 1985, in an Irish town.\n\nBill Furlong, a coal merchant & father&hellip;");
  expect(filled.subjects).toBe("Literary");
  const google = calls.find((url) => url.includes("googleapis"));
  expect(google).toContain(`isbn%3A${filled.isbn}`);
  expect(google).toContain("key=test-key");
});

test("a title search that lands on another book is ignored", async () => {
  vi.stubEnv("GOOGLE_BOOKS_API_KEY", "test-key");
  stubSources([{ title: "Big Things", authors: ["Someone Else"], description: "Wrong book.", categories: ["Cooking"] }]);
  const book = await blankBook("Walk the Blue Fields");

  await fillInBook(book.id);

  const same = await prisma.book.findUniqueOrThrow({ where: { id: book.id } });
  expect(same).toMatchObject({ body: "", subjects: null });
});

test("without a key, Google isn't asked", async () => {
  const calls = stubSources([{ title: "Foster", description: "Never seen." }]);
  const book = await blankBook("Foster", "9780802158741");

  await fillInBook(book.id);

  expect(calls.some((url) => url.includes("googleapis"))).toBe(false);
  expect((await prisma.book.findUniqueOrThrow({ where: { id: book.id } })).body).toBe("");
});

test("Google's quota running out leaves the book as Open Library had it", async () => {
  vi.stubEnv("GOOGLE_BOOKS_API_KEY", "test-key");
  vi.stubGlobal("fetch", async (input: string | URL) => {
    const url = String(input);
    if (url.includes("googleapis")) return new Response("{}", { status: 429 });
    return reply(url.includes("search.json") ? { docs: [{ key: "/works/OL77W" }] } : {});
  });
  const book = await blankBook("Antarctica", "9780802158741");

  await fillInBook(book.id);

  const same = await prisma.book.findUniqueOrThrow({ where: { id: book.id } });
  expect(same).toMatchObject({ body: "", openLibraryKey: "/works/OL77W" });
  expect(same.detailsFetchedAt).not.toBeNull();
});

test("categories become subjects without the catch-alls", () => {
  expect(categorySubjects(["Fiction / Fantasy / General", "Fiction / Fantasy / Epic"])).toBe("Fantasy, Epic");
  expect(categorySubjects(undefined)).toBeNull();
  expect(plainDescription("One.<br>Two &quot;three&quot;")).toBe('One.\nTwo "three"');
});

test("Google is still asked when Open Library doesn't answer", async () => {
  vi.stubEnv("GOOGLE_BOOKS_API_KEY", "test-key");
  vi.stubGlobal("fetch", async (input: string | URL) => {
    const url = String(input);
    if (url.includes("googleapis"))
      return reply({ items: [{ volumeInfo: { title: "Foster", description: "A girl spends a summer with relatives.", categories: ["Fiction / Literary"] } }] });
    throw new Error("Open Library is down");
  });
  const book = await blankBook("Foster", "9780802160157");

  await fillInBook(book.id);

  const filled = await prisma.book.findUniqueOrThrow({ where: { id: book.id } });
  expect(filled).toMatchObject({ body: "A girl spends a summer with relatives.", subjects: "Literary" });
  // Open Library gets another go next time
  expect(filled.detailsFetchedAt).toBeNull();
  expect(googleBooksStatus()).toMatchObject({ configured: true, last: { status: 200 } });
});

test("a broad category sends it to the book's own record for the full ones", async () => {
  vi.stubEnv("GOOGLE_BOOKS_API_KEY", "test-key");
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (input: string | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.startsWith("https://www.googleapis.com/books/v1/volumes/vol123"))
      return reply({ volumeInfo: { categories: ["Juvenile Fiction / Animals / Horses", "Juvenile Fiction / General"] } });
    if (url.includes("isbn%3A")) return reply({ totalItems: 0 });
    if (url.includes("googleapis"))
      return reply({ items: [{ id: "vol123", volumeInfo: { title: "Das tollste Pony der Welt", authors: ["Doris Arend"], description: "Ein Pony.", categories: ["Juvenile Fiction"] } }] });
    return reply(url.includes("search.json") ? { docs: [] } : {});
  });
  const owner = await makeUser("Anja");
  const book = await makeBook(owner.id, "Das tollste Pony der Welt");
  await prisma.book.update({
    where: { id: book.id },
    data: { author: "Doris Arend", body: "", subjects: null, isbn: `97834733${String(Math.random()).slice(2, 7)}` },
  });

  await fillInBook(book.id);

  const filled = await prisma.book.findUniqueOrThrow({ where: { id: book.id } });
  expect(filled).toMatchObject({ body: "Ein Pony.", subjects: "Animals, Horses" });
  // Not known by its ISBN, so found by its title
  expect(calls.filter((url) => url.includes("googleapis")).length).toBe(3);
});

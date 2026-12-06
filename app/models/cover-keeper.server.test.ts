// @vitest-environment node
import { makeBook, makeUser, prisma } from "../../test/db";

import { coverPaths, getCoverStatus, keepCovers, roomForCovers, wantedCoverPaths } from "./cover-keeper.server";

// The disk as the server sees it; roomy unless a test fills it
const disk = vi.hoisted(() => ({ usedMb: 100, totalMb: 1000 }));
vi.mock("~/server-stats.server", () => ({
  getServerStats: async () => ({ disk }),
}));

const shelve = async (userId: string, cover: string) => {
  const book = await makeBook(userId);
  await prisma.book.update({ where: { id: book.id }, data: { cover } });
};

const unique = () => String(Math.floor(Math.random() * 1e9) + 1e9);

test("a stored cover maps to its medium and large paths under /covers", () => {
  expect(coverPaths("https://covers.openlibrary.org/b/id/123-L.jpg")).toEqual([
    "b/id/123-M.jpg",
    "b/id/123-L.jpg",
  ]);
  expect(coverPaths(`/covers/custom/${"a".repeat(40)}-L.jpg`)).toEqual([
    `custom/${"a".repeat(40)}-M.jpg`,
    `custom/${"a".repeat(40)}-L.jpg`,
  ]);
  // Kept somewhere else, or none at all: nothing to fetch
  expect(coverPaths("https://example.com/cover.jpg")).toEqual([]);
  expect(coverPaths("")).toEqual([]);
});

test("shelf covers and widely read search results are wanted, obscure ones aren't", async () => {
  const user = await makeUser();
  const shelf = unique();
  const popular = unique();
  const obscure = unique();
  await shelve(user.id, `https://covers.openlibrary.org/b/id/${shelf}-L.jpg`);
  await prisma.catalogBook.createMany({
    data: [
      { key: `/works/OL${popular}W`, title: "Popular", coverId: Number(popular), editions: 300 },
      { key: `/works/OL${obscure}W`, title: "Obscure", coverId: Number(obscure), editions: 2 },
    ],
  });
  const paths = await wantedCoverPaths();
  expect(paths).toContain(`b/id/${shelf}-M.jpg`);
  expect(paths).toContain(`b/id/${shelf}-L.jpg`);
  expect(paths).toContain(`b/id/${popular}-M.jpg`);
  expect(paths.some((path) => path.includes(obscure))).toBe(false);
});

test("keepCovers fetches covers not kept yet, and the status counts them", async () => {
  const user = await makeUser();
  const id = unique();
  await shelve(user.id, `https://covers.openlibrary.org/b/id/${id}-L.jpg`);
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(String(url));
    return String(url).includes(id)
      ? new Response(new Uint8Array(900), { status: 200 })
      : new Response("", { status: 404 });
  });
  const run = await keepCovers();
  await vi.waitFor(() => expect(run.finishedAt).not.toBeNull(), { timeout: 5000 });
  vi.unstubAllGlobals();

  expect(asked).toContain(`https://covers.openlibrary.org/b/id/${id}-M.jpg`);
  expect(asked).toContain(`https://covers.openlibrary.org/b/id/${id}-L.jpg`);
  const status = await getCoverStatus();
  expect(status.kept).toBeGreaterThanOrEqual(2);
  expect(status.run).toBe(run);
});

test("a run copies kept covers the backup doesn't have yet", async () => {
  vi.stubEnv("LITESTREAM_BUCKET", "bucket");
  vi.stubEnv("LITESTREAM_ENDPOINT", "https://r2.example.test");
  vi.stubEnv("LITESTREAM_ACCESS_KEY_ID", "id");
  vi.stubEnv("LITESTREAM_SECRET_ACCESS_KEY", "secret");
  const user = await makeUser();
  const id = unique();
  await shelve(user.id, `https://covers.openlibrary.org/b/id/${id}-L.jpg`);
  const stored = new Set<string>();
  vi.stubGlobal("fetch", async (input: Request | string) => {
    const request = input instanceof Request ? input : new Request(input);
    const url = new URL(request.url);
    if (url.hostname === "r2.example.test") {
      if (url.searchParams.get("list-type")) return new Response("<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>");
      if (request.method === "PUT") stored.add(url.pathname);
      return new Response("", { status: request.method === "PUT" ? 200 : 404 });
    }
    return url.pathname.includes(id)
      ? new Response(new Uint8Array(900), { status: 200 })
      : new Response("", { status: 404 });
  });
  const run = await keepCovers();
  await vi.waitFor(() => expect(run.finishedAt).not.toBeNull(), { timeout: 5000 });
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();

  expect(run.backupFailed).toBe(false);
  expect(stored).toContain(`/bucket/covers/b/id/${id}-M.jpg`);
  expect(stored).toContain(`/bucket/covers/b/id/${id}-L.jpg`);
  expect((await getCoverStatus()).backup.count).toBeGreaterThanOrEqual(2);
});

test("no covers are fetched while the disk is getting full", async () => {
  expect(await roomForCovers()).toBe(true);
  Object.assign(disk, { usedMb: 800, totalMb: 1000 });
  expect(await roomForCovers()).toBe(false);
  // Plenty of share left, but too little room in all
  Object.assign(disk, { usedMb: 100, totalMb: 300 });
  expect(await roomForCovers()).toBe(false);

  const user = await makeUser();
  await shelve(user.id, `https://covers.openlibrary.org/b/id/${unique()}-L.jpg`);
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(String(url));
    return new Response(new Uint8Array(900), { status: 200 });
  });
  const run = await keepCovers();
  await vi.waitFor(() => expect(run.finishedAt).not.toBeNull(), { timeout: 5000 });
  vi.unstubAllGlobals();
  Object.assign(disk, { usedMb: 100, totalMb: 1000 });

  expect(run.stoppedForSpace).toBe(true);
  expect(run.kept).toBe(0);
  expect(asked.filter((url) => url.includes("covers.openlibrary.org"))).toEqual([]);
});

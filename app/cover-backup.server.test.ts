// @vitest-environment node
import { rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { backedUpCoverPaths, backUpCover, coverBackupEnabled, restoreCover } from "./cover-backup.server";
import { loadCover } from "./covers.server";

// A pretend R2 bucket: PUT stores, GET returns, a listing gives one key a page
function fakeBucket() {
  const objects = new Map<string, Buffer>();
  const requests: Request[] = [];
  vi.stubGlobal("fetch", async (input: Request | string, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    requests.push(request);
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/bucket")) return new Response("", { status: 404 });
    if (url.searchParams.get("list-type") === "2") {
      const keys = [...objects.keys()].sort();
      const from = Number(url.searchParams.get("continuation-token") ?? 0);
      const more = from + 1 < keys.length;
      return new Response(
        `<ListBucketResult>${keys[from] ? `<Contents><Key>${keys[from]}</Key></Contents>` : ""}<IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${from + 1}</NextContinuationToken>` : ""}</ListBucketResult>`,
      );
    }
    const key = decodeURIComponent(url.pathname.slice("/bucket/".length));
    if (request.method === "PUT") {
      objects.set(key, Buffer.from(await request.arrayBuffer()));
      return new Response("");
    }
    const found = objects.get(key);
    return found ? new Response(new Uint8Array(found)) : new Response("", { status: 404 });
  });
  return { objects, requests };
}

const withBucket = () => {
  vi.stubEnv("LITESTREAM_BUCKET", "bucket");
  vi.stubEnv("LITESTREAM_ENDPOINT", "https://r2.example.test/");
  vi.stubEnv("LITESTREAM_ACCESS_KEY_ID", "id");
  vi.stubEnv("LITESTREAM_SECRET_ACCESS_KEY", "secret");
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("without the backup secrets, nothing is sent anywhere", async () => {
  vi.stubEnv("LITESTREAM_BUCKET", "");
  const { requests } = fakeBucket();
  expect(coverBackupEnabled()).toBe(false);
  expect(await backUpCover("b/id/1-L.jpg", Buffer.alloc(300))).toBe(false);
  expect(await restoreCover("b/id/1-L.jpg")).toBeNull();
  expect(await backedUpCoverPaths()).toBeNull();
  expect(requests).toHaveLength(0);
});

test("a cover is copied under covers/, signed, read back and listed across pages", async () => {
  withBucket();
  const { objects, requests } = fakeBucket();
  expect(await backUpCover("b/id/1-L.jpg", Buffer.alloc(300, 1))).toBe(true);
  expect(await backUpCover("custom/abc-L.jpg", Buffer.alloc(300, 2))).toBe(true);
  expect([...objects.keys()].sort()).toEqual(["covers/b/id/1-L.jpg", "covers/custom/abc-L.jpg"]);
  expect(requests[0].headers.get("authorization")).toMatch(/^AWS4-HMAC-SHA256 Credential=id\//);

  expect(await restoreCover("b/id/1-L.jpg")).toEqual(Buffer.alloc(300, 1));
  expect(await restoreCover("b/id/2-L.jpg")).toBeNull();
  expect(await backedUpCoverPaths()).toEqual(new Set(["b/id/1-L.jpg", "custom/abc-L.jpg"]));
});

test("a pasted cover lost from disk comes back from the backup", async () => {
  withBucket();
  const { objects } = fakeBucket();
  const name = `custom/${String(Math.random()).slice(2, 12).padEnd(40, "0")}-L.jpg`;
  objects.set(`covers/${name}`, Buffer.alloc(700, 3));
  const dir = process.env.COVER_CACHE_DIR ?? path.join(os.tmpdir(), "stacks-covers");
  await rm(path.join(dir, name.replace(/\//g, "_")), { force: true });

  expect(await loadCover(name)).toEqual(Buffer.alloc(700, 3));
});

test("a cover fetched from Open Library is copied to the backup", async () => {
  withBucket();
  const { objects } = fakeBucket();
  const id = String(Math.floor(Math.random() * 1e9) + 1e9);
  const bucketFetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: Request | string, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    return url.startsWith("https://covers.openlibrary.org/")
      ? new Response(new Uint8Array(800), { status: 200 })
      : bucketFetch(input, init);
  });

  expect((await loadCover(`b/id/${id}-M.jpg`))?.length).toBe(800);
  await vi.waitFor(() => expect(objects.get(`covers/b/id/${id}-M.jpg`)?.length).toBe(800));
});

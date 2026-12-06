import { hasCover, loadCover } from "~/covers.server";
import { prisma } from "~/db.server";
import { singleton } from "~/singleton.server";
import { coverSrc } from "~/utils";

// Covers are kept on Stacks' own disk the first time anyone looks at one
// (see covers.server.ts). This fetches them ahead of time instead: every
// cover a shelf, wish list or group uses, plus the most widely read books
// people search for, so nobody waits on Open Library for a cover, and an
// Open Library outage leaves them all showing.

// The most-read books Open Library has shown in searches, by edition
// count; enough to cover what people commonly look up
const POPULAR_BOOKS = 2000;
const POPULAR_MIN_EDITIONS = 20;
// At most this many fetched at once, and per run, to go easy on Open Library
const CONCURRENCY = 3;
const PER_RUN = 1500;
// A cover that couldn't be had (Open Library has none, or didn't answer)
// isn't asked for again for a day
const RETRY_AFTER_MS = 24 * 60 * 60 * 1000;
// Production checks for new covers this often, starting soon after a start
const EVERY_MS = 60 * 60 * 1000;
const FIRST_AFTER_MS = 2 * 60 * 1000;

// The paths under /covers a stored cover address is kept at; none for a
// cover kept elsewhere or none at all
export function coverPaths(url: string | null | undefined, sizes: ("M" | "L")[] = ["M", "L"]) {
  if (!url) return [];
  return sizes
    .map((size) => coverSrc(url, size))
    .filter((src) => src.startsWith("/covers/"))
    .map((src) => src.slice("/covers/".length));
}

// Every cover path Stacks should keep, the ones on shelves first
export async function wantedCoverPaths() {
  const [books, wants, shared, notes, groups, popular] = await Promise.all([
    prisma.book.findMany({ select: { cover: true }, distinct: ["cover"], where: { cover: { not: "" } } }),
    prisma.wantToRead.findMany({ select: { cover: true }, distinct: ["cover"], where: { cover: { not: "" } } }),
    prisma.sharedCover.findMany({ select: { cover: true } }),
    prisma.workNote.findMany({ select: { cover: true }, distinct: ["cover"], where: { cover: { not: "" } } }),
    prisma.group.findMany({ select: { pickCover: true }, where: { pickCover: { not: null } } }),
    prisma.catalogBook.findMany({
      select: { coverId: true },
      where: { coverId: { gt: 0 }, editions: { gte: POPULAR_MIN_EDITIONS } },
      orderBy: { editions: "desc" },
      take: POPULAR_BOOKS,
    }),
  ]);
  const paths = new Set<string>();
  for (const { cover } of [...books, ...wants, ...shared, ...notes]) {
    for (const path of coverPaths(cover)) paths.add(path);
  }
  for (const { pickCover } of groups) {
    for (const path of coverPaths(pickCover)) paths.add(path);
  }
  // Search results show the medium size; the large one is fetched when
  // someone opens the book
  for (const { coverId } of popular) paths.add(`b/id/${coverId}-M.jpg`);
  return [...paths];
}

export interface CoverRun {
  startedAt: Date;
  finishedAt: Date | null;
  total: number;
  done: number;
  kept: number;
  missing: number;
}

const state = singleton("cover-keeper", () => ({
  run: null as CoverRun | null,
  gaveUp: new Map<string, number>(),
  timer: null as NodeJS.Timeout | null,
}));

async function pathsToFetch(paths: string[]) {
  const now = Date.now();
  const out: string[] = [];
  for (const path of paths) {
    const at = state.gaveUp.get(path);
    if (at && now - at < RETRY_AFTER_MS) continue;
    if (!(await hasCover(path))) out.push(path);
  }
  return out;
}

// Fetches the covers not kept yet, in the background; a run already going
// is left to finish
export async function keepCovers() {
  if (state.run && !state.run.finishedAt) return state.run;
  const todo = (await pathsToFetch(await wantedCoverPaths())).slice(0, PER_RUN);
  const run: CoverRun = {
    startedAt: new Date(),
    finishedAt: null,
    total: todo.length,
    done: 0,
    kept: 0,
    missing: 0,
  };
  state.run = run;
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const path = todo[next++];
      const bytes = await loadCover(path).catch(() => null);
      if (bytes) run.kept += 1;
      else {
        run.missing += 1;
        state.gaveUp.set(path, Date.now());
      }
      run.done += 1;
    }
  };
  void Promise.all(Array.from({ length: CONCURRENCY }, worker)).finally(() => {
    run.finishedAt = new Date();
  });
  return run;
}

// How many of the covers Stacks uses are kept on its own disk
export async function getCoverStatus() {
  const paths = await wantedCoverPaths();
  let kept = 0;
  for (const path of paths) if (await hasCover(path)) kept += 1;
  return { wanted: paths.length, kept, run: state.run };
}

// Runs keepCovers now and then, in production only
export function startCoverKeeper() {
  if (state.timer || process.env.NODE_ENV !== "production" || process.env.VITEST) return;
  const tick = () => void keepCovers().catch(() => undefined);
  state.timer = setTimeout(() => {
    tick();
    state.timer = setInterval(tick, EVERY_MS);
    state.timer.unref();
  }, FIRST_AFTER_MS);
  state.timer.unref();
}

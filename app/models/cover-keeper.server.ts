import { backedUpCoverPaths, backUpCover, coverBackupEnabled } from "~/cover-backup.server";
import { hasCover, loadCover } from "~/covers.server";
import { prisma } from "~/db.server";
import { getServerStats } from "~/server-stats.server";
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
      where: { coverId: { gt: 0 }, editions: { gte: POPULAR_MIN_EDITIONS }, hidden: false },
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

// Covers share the disk with the database, which can't be let run out of
// room: fetching stops while the disk is fuller than this, or has less
// than this left
export const DISK_FULL_SHARE = 0.75;
export const DISK_MIN_FREE_MB = 250;

// Whether there's room on the disk for more covers; yes when it can't be told
export async function roomForCovers() {
  const disk = (await getServerStats()).disk;
  if (!disk || disk.totalMb === 0) return true;
  return disk.usedMb / disk.totalMb < DISK_FULL_SHARE && disk.totalMb - disk.usedMb > DISK_MIN_FREE_MB;
}

export interface CoverRun {
  startedAt: Date;
  finishedAt: Date | null;
  total: number;
  done: number;
  kept: number;
  missing: number;
  // Copying kept covers to the backup, after fetching: how many weren't
  // there yet, and how many have been copied. Null when there's no backup
  // or it couldn't be listed (backupFailed)
  toBackUp: number | null;
  backedUp: number;
  backupFailed: boolean;
  // Stopped because the disk was getting full
  stoppedForSpace: boolean;
}

const state = singleton("cover-keeper", () => ({
  run: null as CoverRun | null,
  gaveUp: new Map<string, number>(),
  timer: null as NodeJS.Timeout | null,
  // What the backup held at its last listing, plus what's been copied since
  backedUp: null as Set<string> | null,
}));

// Runs `work` over `items`, a few at a time
async function inTurn<T>(items: T[], work: (item: T) => Promise<void>) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await work(items[next++]);
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
}

// Copies kept covers the backup doesn't have yet
async function backUpKept(paths: string[], run: CoverRun) {
  if (!coverBackupEnabled()) return;
  const listed = await backedUpCoverPaths();
  if (!listed) {
    run.backupFailed = true;
    return;
  }
  state.backedUp = listed;
  const todo: string[] = [];
  for (const path of paths) {
    if (!listed.has(path) && (await hasCover(path))) todo.push(path);
  }
  run.toBackUp = todo.length;
  await inTurn(todo.slice(0, PER_RUN), async (path) => {
    const bytes = await loadCover(path).catch(() => null);
    if (bytes && (await backUpCover(path, bytes))) {
      listed.add(path);
      run.backedUp += 1;
    }
  });
}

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
  const wanted = await wantedCoverPaths();
  const todo = (await pathsToFetch(wanted)).slice(0, PER_RUN);
  const run: CoverRun = {
    startedAt: new Date(),
    finishedAt: null,
    total: todo.length,
    done: 0,
    kept: 0,
    missing: 0,
    toBackUp: null,
    backedUp: 0,
    backupFailed: false,
    stoppedForSpace: false,
  };
  state.run = run;
  void inTurn(todo, async (path) => {
    // The disk is checked every so often: a run can add a lot
    if (run.stoppedForSpace) return;
    if (run.done % 25 === 0 && !(await roomForCovers())) {
      run.stoppedForSpace = true;
      return;
    }
    const bytes = await loadCover(path).catch(() => null);
    if (bytes) run.kept += 1;
    else {
      run.missing += 1;
      state.gaveUp.set(path, Date.now());
    }
    run.done += 1;
  })
    .then(() => backUpKept(wanted, run))
    .catch(() => undefined)
    .finally(() => {
      run.finishedAt = new Date();
    });
  return run;
}

// How many of the covers Stacks uses are kept on its own disk, and how
// many of those the backup had at its last check (null before one)
export async function getCoverStatus() {
  const paths = await wantedCoverPaths();
  let kept = 0;
  for (const path of paths) if (await hasCover(path)) kept += 1;
  const listed = state.backedUp;
  return {
    wanted: paths.length,
    kept,
    run: state.run,
    backup: {
      enabled: coverBackupEnabled(),
      count: listed ? paths.filter((path) => listed.has(path)).length : null,
    },
  };
}

// Whether the backup had a cover at its last check; null before one
export function coverBackedUp(path: string) {
  return state.backedUp ? state.backedUp.has(path) : null;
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

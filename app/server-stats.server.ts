import { readFile, statfs } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { databaseFile } from "../prisma/database-url";

// How the machine Stacks runs on is holding up, for the dashboard: memory
// (and the swap start.sh sets up on disk), room on the disk the database
// lives on, how busy it is, and how long since the app last started. Read
// from the machine itself, so it's the server's view, not Fly's.

const MB = 1024 * 1024;

// Linux's own count, in kB; MemAvailable is what's free to use, counting
// caches it would give back
async function meminfo() {
  try {
    const text = await readFile("/proc/meminfo", "utf8");
    const value = (key: string) => {
      const match = text.match(new RegExp(`^${key}:\\s+(\\d+) kB`, "m"));
      return match ? Number(match[1]) * 1024 : null;
    };
    return {
      total: value("MemTotal"),
      available: value("MemAvailable"),
      swapTotal: value("SwapTotal"),
      swapFree: value("SwapFree"),
    };
  } catch {
    return null;
  }
}

async function disk(dir: string) {
  try {
    const stats = await statfs(dir);
    const total = stats.blocks * stats.bsize;
    return { total, used: total - stats.bavail * stats.bsize };
  } catch {
    return null;
  }
}

export async function getServerStats() {
  const mem = await meminfo();
  const total = mem?.total ?? os.totalmem();
  const available = mem?.available ?? os.freemem();
  const swapTotal = mem?.swapTotal ?? 0;
  const swapUsed = swapTotal - (mem?.swapFree ?? swapTotal);
  const database = process.env.DATABASE_URL ? databaseFile(process.env.DATABASE_URL) : null;
  const storage = database ? await disk(path.dirname(database)) : null;
  return {
    memory: { usedMb: Math.round((total - available) / MB), totalMb: Math.round(total / MB) },
    swap: { usedMb: Math.round(swapUsed / MB), totalMb: Math.round(swapTotal / MB) },
    disk: storage
      ? { usedMb: Math.round(storage.used / MB), totalMb: Math.round(storage.total / MB) }
      : null,
    // Busy as a share of its CPUs, over the last minute
    load: Math.round((os.loadavg()[0] / Math.max(1, os.cpus().length)) * 100),
    // Since the app last started: a deploy, or a crash and restart
    upSeconds: Math.round(process.uptime()),
  };
}

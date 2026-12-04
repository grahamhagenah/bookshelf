// @vitest-environment node
import { getServerStats } from "./server-stats.server";

test("the server's memory, disk, load and uptime read as sensible numbers", async () => {
  const stats = await getServerStats();
  expect(stats.memory.totalMb).toBeGreaterThan(0);
  expect(stats.memory.usedMb).toBeGreaterThan(0);
  expect(stats.memory.usedMb).toBeLessThanOrEqual(stats.memory.totalMb);
  expect(stats.swap.usedMb).toBeGreaterThanOrEqual(0);
  // The test database's disk
  expect(stats.disk?.totalMb).toBeGreaterThan(0);
  expect(stats.disk!.usedMb).toBeLessThanOrEqual(stats.disk!.totalMb);
  expect(stats.load).toBeGreaterThanOrEqual(0);
  expect(stats.upSeconds).toBeGreaterThanOrEqual(0);
});

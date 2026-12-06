import { milestones, project, totalsAt, WEEK, weeklyTimes } from "./projections";

test("totals count starts up to each time, less any that ended", () => {
  expect(totalsAt([0, 10, 20], [1, 5, 15], [null, 12, null])).toEqual([0, 2, 2]);
  expect(totalsAt([5], [5])).toEqual([1]);
});

test("weekly points run from the first week to now, a week apart", () => {
  const now = 100 * WEEK;
  expect(weeklyTimes(now, now - 2.5 * WEEK)).toEqual([now - 3 * WEEK, now - 2 * WEEK, now - WEEK, now]);
  expect(weeklyTimes(now, null)).toEqual([now]);
  expect(weeklyTimes(now, 0, 4)).toHaveLength(5);
});

test("the steady pace adds the recent weekly average", () => {
  // 10 a week for the last 4 weeks: 100 → 140
  const { perWeek, steady } = project([50, 100, 110, 120, 130, 140], 3, 4);
  expect(perWeek).toBe(10);
  expect(steady).toEqual([150, 160, 170]);
});

test("slowing halves the weekly additions every six months, and never goes past the steady pace", () => {
  const { steady, slowing } = project([100, 110, 120, 130, 140], 104, 4);
  // Half a year on, a week adds about half as many
  expect(slowing[26] - slowing[25]).toBeCloseTo(5, 0);
  expect(slowing.every((value, index) => value <= steady[index])).toBe(true);
  // Every week still adds a little
  expect(slowing[103]).toBeGreaterThan(slowing[102]);
});

test("picking up follows the weekly additions' own trend, capped at 2% more a week", () => {
  // Weekly additions going 10, 10, 20, 20: picking up fast, so the cap holds
  const fast = project([0, 10, 20, 40, 60], 52, 4);
  expect(fast.trend).toBeGreaterThan(0.02);
  expect(fast.rising[1] - fast.rising[0]).toBeCloseTo(15 * 1.02 ** 2, 5);
  // Flat additions: nothing to pick up
  const flat = project([100, 110, 120, 130, 140], 10, 4);
  expect(flat.rising).toEqual(flat.steady);
});

test("a small app growing 6% a week doesn't project to hundreds of times its size", () => {
  // 500 people, up 6% every week for the last 8
  const values = Array.from({ length: 9 }, (_, week) => Math.round(500 * 1.06 ** week));
  const { steady, rising, slowing } = project(values, 104, 8);
  const now = values.at(-1) as number;
  // Constant 6% compounding would make it about 425 times bigger
  expect(now * 1.06 ** 104).toBeGreaterThan(400 * now);
  // Additions picking up at most 2% a week: under 30 times, even then
  expect(rising[103] / now).toBeLessThan(30);
  expect(steady[103] / now).toBeLessThan(10);
  expect(slowing[103]).toBeLessThan(steady[103]);
});

test("a fall never goes below zero, and nothing to go on is flat", () => {
  const falling = project([30, 20, 10], 4, 2);
  expect(falling.steady).toEqual([0, 0, 0, 0]);
  expect(falling.rising).toEqual(falling.steady);
  expect(project([7], 2, 8)).toMatchObject({ perWeek: 0, steady: [7, 7], slowing: [7, 7], rising: [7, 7] });
});

test("milestones are the next round numbers, with the week each way reaches them", () => {
  const projection = project([80, 85, 90, 95, 100], 200, 4);
  expect(milestones(100, projection)).toEqual([
    { value: 250, steady: 30, slowing: expect.any(Number), rising: 30 },
    { value: 500, steady: 80, slowing: null, rising: 80 },
  ]);
  // Slowing gets there later
  expect(milestones(100, projection)[0].slowing).toBeGreaterThan(30);
  // Out of reach in the time looked at
  expect(milestones(100, project([100, 100], 10, 1))[0].steady).toBeNull();
});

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

test("the steady pace adds the recent weekly average; compounding grows by its rate", () => {
  // 10 a week for the last 4 weeks: 100 → 140
  const { perWeek, growth, steady, compounding } = project([50, 100, 110, 120, 130, 140], 3, 4);
  expect(perWeek).toBe(10);
  expect(steady).toEqual([150, 160, 170]);
  expect(growth).toBeCloseTo((140 / 100) ** (1 / 4) - 1);
  expect(compounding[0]).toBeCloseTo(140 * (1 + growth));
  // Compounding pulls ahead of the steady pace
  expect(compounding[2]).toBeGreaterThan(steady[2]);
});

test("compounding is capped, falls never go below zero, and nothing to go on is flat", () => {
  expect(project([1, 2, 4, 8, 16], 1, 4).growth).toBe(0.1);
  expect(project([30, 20, 10], 4, 2).steady).toEqual([0, 0, 0, 0]);
  // From zero there's no rate: the steady pace stands in
  const fromNothing = project([0, 0, 2, 4], 2, 3);
  expect(fromNothing.compounding).toEqual(fromNothing.steady);
  expect(project([7], 2, 8)).toMatchObject({ perWeek: 0, steady: [7, 7], compounding: [7, 7] });
});

test("milestones are the next round numbers, with the week each way reaches them", () => {
  const projection = project([80, 85, 90, 95, 100], 200, 4);
  expect(milestones(100, projection)).toEqual([
    { value: 250, steady: 30, compounding: expect.any(Number) },
    { value: 500, steady: 80, compounding: expect.any(Number) },
  ]);
  const [first] = milestones(100, projection);
  expect(first.compounding).toBeLessThan(30);
  // Out of reach in the time looked at
  expect(milestones(100, project([100, 100], 10, 1))[0].steady).toBeNull();
});

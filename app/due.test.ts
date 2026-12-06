import { monthDay } from "./dates";
import { daysUntil, dueText, dueTone } from "./due";

test("due dates read the way you'd say them", () => {
  // A Monday, midday
  const now = new Date(2026, 9, 26, 12);
  const on = (days: number) => new Date(2026, 9, 26 + days, 9);

  expect(dueText(on(0), now)).toBe("due today");
  expect(dueText(on(1), now)).toBe("due tomorrow");
  expect(dueText(on(3), now)).toBe("due Thursday");
  expect(dueText(on(6), now)).toBe("due Sunday");
  expect(dueText(on(7), now)).toBe("due in a week");
  expect(dueText(on(10), now)).toBe("due in a week");
  expect(dueText(on(14), now)).toBe("due in 2 weeks");
  expect(dueText(on(25), now)).toBe("due Nov 20");
});

test("late loans count days, then weeks", () => {
  const now = new Date(2026, 9, 26, 12);
  const on = (days: number) => new Date(2026, 9, 26 + days, 9);

  expect(dueText(on(-1), now)).toBe("due yesterday");
  expect(dueText(on(-2), now)).toBe("2 days late");
  expect(dueText(on(-6), now)).toBe("6 days late");
  expect(dueText(on(-7), now)).toBe("a week late");
  expect(dueText(on(-15), now)).toBe("2 weeks late");
});

test("a loan is due soon within two days and late once its day has passed", () => {
  const now = new Date(2026, 2, 2, 20, 0);
  const on = (days: number) => new Date(2026, 2, 2 + days, 9, 0);
  expect(dueTone(on(-1), now)).toBe("late");
  // Earlier today still counts as today, not late
  expect(dueTone(on(0), now)).toBe("soon");
  expect(dueTone(on(2), now)).toBe("soon");
  expect(dueTone(on(3), now)).toBe(null);
});

test("due dates go by the calendar where the person is", () => {
  // 3am on Mar 3 in UTC is still the evening of Mar 2 in Chicago
  const now = new Date(Date.UTC(2026, 2, 3, 3));
  const due = new Date(Date.UTC(2026, 2, 3, 15));
  expect(daysUntil(due, now, "UTC")).toBe(0);
  expect(dueText(due, now, "UTC")).toBe("due today");
  expect(daysUntil(due, now, "America/Chicago")).toBe(1);
  expect(dueText(due, now, "America/Chicago")).toBe("due tomorrow");
  expect(dueTone(new Date(Date.UTC(2026, 2, 3, 1)), now, "America/Chicago")).toBe("soon");
  expect(monthDay(new Date(Date.UTC(2026, 2, 3, 1)), "America/Chicago")).toBe("Mar 2");
});

import { dayIn } from "./dates";

// How a loan's due date reads, the way you'd say it: "due today", "due
// tomorrow", the weekday while it's within the week ("due Thursday"),
// then weeks ("due in 2 weeks"), and the date once it's further off.
// Past it: "due yesterday", then days, then weeks late.

const DAY = 24 * 60 * 60 * 1000;

// Whole days from today to the date, by the calendar in the time zone
// (see ~/time-zone); negative once it's passed
export function daysUntil(
  date: string | Date,
  now = new Date(),
  timeZone?: string,
) {
  return Math.round((dayIn(date, timeZone) - dayIn(now, timeZone)) / DAY);
}

const weeks = (days: number) => {
  const count = Math.round(days / 7);
  return count === 1 ? "a week" : `${count} weeks`;
};

// A loan due within this many days is due soon (amber); past its date
// it's late (red). The lists, the book page and Borrow all go by this.
export const DUE_SOON_DAYS = 2;
export type DueTone = "late" | "soon" | null;

export function dueTone(
  dueDate: string | Date,
  now = new Date(),
  timeZone?: string,
): DueTone {
  const days = daysUntil(dueDate, now, timeZone);
  return days < 0 ? "late" : days <= DUE_SOON_DAYS ? "soon" : null;
}

export function dueText(
  dueDate: string | Date,
  now = new Date(),
  timeZone?: string,
) {
  const days = daysUntil(dueDate, now, timeZone);
  if (days < -6) return `${weeks(-days)} late`;
  if (days < -1) return `${-days} days late`;
  if (days === -1) return "due yesterday";
  if (days === 0) return "due today";
  if (days === 1) return "due tomorrow";
  if (days < 7) {
    return `due ${new Date(dueDate).toLocaleDateString("en-US", { timeZone, weekday: "long" })}`;
  }
  if (days < 18) return `due in ${weeks(days)}`;
  return `due ${new Date(dueDate).toLocaleDateString("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
  })}`;
}

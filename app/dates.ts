// Dates as the pages show them: in English, in the time zone of the
// person reading (see ~/time-zone), so the server's page and the
// browser's agree on the day. The runtime's own zone when none is given.

export function formatDate(
  date: string | Date,
  options: Intl.DateTimeFormatOptions,
  timeZone?: string,
) {
  return new Date(date).toLocaleDateString("en-US", { ...options, timeZone });
}

// The calendar day a moment falls on in the time zone, as that day's
// midnight in UTC
export function dayIn(date: string | Date, timeZone?: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(new Date(date));
  const part = (type: string) =>
    Number(parts.find((item) => item.type === type)?.value);
  return Date.UTC(part("year"), part("month") - 1, part("day"));
}

export function isThisYear(date: string | Date, timeZone?: string) {
  const year = (when: string | Date) =>
    new Date(dayIn(when, timeZone)).getUTCFullYear();
  return year(date) === year(new Date());
}

// "Oct 21", adding the year only when it isn't this year
export function monthDay(date: string | Date, timeZone?: string) {
  return formatDate(
    date,
    {
      month: "short",
      day: "numeric",
      ...(isThisYear(date, timeZone) ? {} : { year: "numeric" }),
    },
    timeZone,
  );
}

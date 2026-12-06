import { useEffect, useRef } from "react";
import { useRevalidator, useRouteLoaderData } from "react-router";

import { formatDate, monthDay } from "~/dates";
import { daysUntil, dueText, dueTone } from "~/due";
import { DEFAULT_TIME_ZONE, TIME_ZONE_COOKIE } from "~/time-zone";

// The time zone the root loader read from the cookie: the same on the
// server and in the browser, so dates drawn with it never disagree
export function useTimeZone(): string {
  const root = useRouteLoaderData("root") as { timeZone?: string } | undefined;
  return root?.timeZone ?? DEFAULT_TIME_ZONE;
}

// Tells the server the browser's time zone when it doesn't know it yet
// (or the person has travelled), then loads the page's data again so its
// dates are drawn in it. Once: a browser that won't keep the cookie just
// stays on UTC.
export function useKeepTimeZone(timeZone: string) {
  const revalidator = useRevalidator();
  const tried = useRef(false);
  useEffect(() => {
    if (tried.current) return;
    const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!own || own === timeZone) return;
    tried.current = true;
    document.cookie = `${TIME_ZONE_COOKIE}=${encodeURIComponent(own)}; path=/; max-age=31536000; samesite=lax`;
    void revalidator.revalidate();
  }, [timeZone, revalidator]);
}

// Dates and due-date words, in the person's time zone
export function useDates() {
  const timeZone = useTimeZone();
  return {
    timeZone,
    monthDay: (date: string | Date) => monthDay(date, timeZone),
    formatDate: (date: string | Date, options: Intl.DateTimeFormatOptions) =>
      formatDate(date, options, timeZone),
    daysUntil: (date: string | Date) => daysUntil(date, new Date(), timeZone),
    dueText: (date: string | Date) => dueText(date, new Date(), timeZone),
    dueTone: (date: string | Date) => dueTone(date, new Date(), timeZone),
  };
}

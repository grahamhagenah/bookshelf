import { useEffect, useState } from "react";

// A day as a date field writes it ("2026-03-14"), by the clock where the
// person is
export function localDay(date = new Date()) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Today where the person is, once the page is in their browser: the
// server runs on UTC, which is already tomorrow on an American evening.
// Null until then, so the page as sent matches the page as built.
export function useLocalToday() {
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => setToday(localDay()), []);
  return today;
}

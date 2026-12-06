// The time zone dates are shown in: the person's own, which their browser
// keeps in a cookie (see useKeepTimeZone), so the page the server sends
// says the same day the browser will. UTC until the browser has said.

export const TIME_ZONE_COOKIE = "tz";
export const DEFAULT_TIME_ZONE = "UTC";

// A name Intl knows ("America/Chicago"), or null for anything else
export function validTimeZone(value: unknown): string | null {
  if (typeof value !== "string" || !value || value.length > 64) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return value;
  } catch {
    return null;
  }
}

export function timeZoneFromRequest(request: Request): string {
  return timeZoneFromCookie(request.headers.get("cookie"));
}

export function timeZoneFromCookie(header: string | null): string {
  return timeZoneCookie(header) ?? DEFAULT_TIME_ZONE;
}

// The zone the browser has said, or null when it hasn't (or said nonsense)
export function timeZoneCookie(header: string | null): string | null {
  const cookies = header ?? "";
  const match = cookies.match(
    new RegExp(`(?:^|;\\s*)${TIME_ZONE_COOKIE}=([^;]*)`),
  );
  let value: string | null;
  try {
    value = match ? decodeURIComponent(match[1]) : null;
  } catch {
    value = null;
  }
  return validTimeZone(value);
}

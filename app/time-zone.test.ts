import { timeZoneFromCookie, validTimeZone } from "./time-zone";

test("the time zone comes from the browser's cookie, or UTC", () => {
  expect(timeZoneFromCookie("a=1; tz=America%2FChicago")).toBe("America/Chicago");
  expect(timeZoneFromCookie("xtz=Europe%2FBerlin")).toBe("UTC");
  expect(timeZoneFromCookie("tz=Not/AZone")).toBe("UTC");
  expect(timeZoneFromCookie("tz=%E0%A4%A")).toBe("UTC");
  expect(timeZoneFromCookie(null)).toBe("UTC");
  expect(validTimeZone("Europe/Berlin")).toBe("Europe/Berlin");
  expect(validTimeZone(42)).toBe(null);
});

import { expect, test } from "vitest";

import { comparedTo, heightText, stackMeters } from "./stack-height";

test("a pile's height, in feet and inches and in meters", () => {
  expect(heightText(stackMeters(300))).toEqual({ imperial: "1 in", metric: "2 cm" });
  expect(heightText(stackMeters(7275))).toEqual({ imperial: "20 in", metric: "51 cm" });
  expect(heightText(3.1)).toEqual({ imperial: "10 ft 2 in", metric: "3.1 m" });
  expect(heightText(3.048)).toEqual({ imperial: "10 ft", metric: "3.0 m" });
});

test("set beside something its size, or the tallest thing it passes", () => {
  expect(comparedTo(0.05)).toBeNull();
  expect(comparedTo(0.51)).toBe("Taller than a bowling pin");
  expect(comparedTo(5.3)).toBe("About as tall as a giraffe");
  expect(comparedTo(3.6)).toBe("Taller than a basketball hoop");
  // Two close together: whichever is nearer
  expect(comparedTo(2.04)).toBe("About as tall as a front door");
  expect(comparedTo(2.12)).toBe("About as tall as a library bookcase");
  expect(comparedTo(9)).toBe("Taller than a two-story house");
  expect(comparedTo(12)).toBe("Taller than a telephone pole");
  expect(comparedTo(500)).toBe("Taller than Big Ben");
});

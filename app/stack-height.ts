// How tall a pile of books would stand, guessed from its pages: a
// 300-page book is about two centimeters thick, covers and all
const METERS_PER_PAGE = 0.00007;

export const stackMeters = (pages: number) => pages * METERS_PER_PAGE;

// "10 ft 4 in (3.1 m)"; inches alone under two feet
export function heightText(meters: number) {
  const inches = Math.round(meters / 0.0254);
  const feet = Math.floor(inches / 12);
  const imperial =
    inches < 24 ? `${inches} in` : inches % 12 ? `${feet} ft ${inches % 12} in` : `${feet} ft`;
  const metric = meters < 1 ? `${Math.round(meters * 100)} cm` : `${meters.toFixed(1)} m`;
  return { imperial, metric };
}

// Things most people can picture, shortest first, by their usual height
const THINGS: [meters: number, name: string][] = [
  [0.1, "a coffee mug"],
  [0.38, "a bowling pin"],
  [0.75, "a kitchen table"],
  [1.15, "an emperor penguin"],
  [2.03, "a front door"],
  [2.7, "an ostrich"],
  [3.05, "a basketball hoop"],
  [4.4, "a double-decker bus"],
  [5.5, "a giraffe"],
  [13.7, "the Hollywood sign"],
  [46, "the Statue of Liberty, without her base"],
  [96, "Big Ben"],
];

// "About as tall as a giraffe", "Taller than a front door"; null for a
// pile shorter than any of them
export function comparedTo(meters: number) {
  const close = THINGS.find(([height]) => Math.abs(meters - height) / height <= 0.08);
  if (close) return `About as tall as ${close[1]}`;
  const passed = THINGS.filter(([height]) => height < meters).at(-1);
  return passed ? `Taller than ${passed[1]}` : null;
}

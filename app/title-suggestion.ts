import { tidyTitle } from "~/utils";

// What a listing says about the format, not the book. Numbered editions
// aren't here: "Fourth Edition" can matter to whoever's borrowing.
const FORMAT =
  "paperback|hardcover|hardback|mass market|large print|unabridged|abridged|reprint|movie tie-in|kindle|(?:deluxe|illustrated|annotated|collector['’]?s|anniversary|special) edition";
const IN_BRACKETS = new RegExp(`\\s*[([][^()[\\]]*\\b(?:${FORMAT})\\b[^()[\\]]*[)\\]]\\s*$`, "i");
const AFTER_A_BREAK = new RegExp(
  `\\s*(?::|,|\\s[-–—])\\s*(?:the\\s+)?(?:\\d+(?:st|nd|rd|th)\\s+)?(?:${FORMAT})\\s*$`,
  "i",
);

const SMALL_WORDS = new Set([
  "a", "an", "and", "as", "at", "but", "by", "for", "from", "in", "nor", "of",
  "on", "or", "the", "to", "with",
]);

// "THE GREAT GATSBY" as it's written on a page
function calm(title: string) {
  const words = title.split(" ");
  return words
    .map((word, index) => {
      if (/^[IVX]+[:.,]?$/.test(word)) return word;
      const lower = word.toLowerCase();
      const opens = index === 0 || /[:.?!–—-]$/.test(words[index - 1]);
      if (!opens && index < words.length - 1 && SMALL_WORDS.has(lower)) return lower;
      return lower.replace(/(^|[-("“])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase());
    })
    .join(" ");
}

// Whether it's all capitals and long enough that it isn't just how the
// title is ("SPQR", "MAUS")
function shouting(title: string) {
  const letters = title.replace(/[^\p{L}]/gu, "");
  return title.includes(" ") && letters.length >= 8 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
}

// A cleaner version of a title that came with a listing's clutter, or null
// when there's nothing sure enough to suggest. Only what can be put right
// in one tap: a title that merely looks odd is left to its owner.
export function suggestTitle(title: string, author = ""): string | null {
  let tidied = title.replace(/\s+/g, " ").trim();
  for (let before = ""; before !== tidied; ) {
    before = tidied;
    tidied = tidyTitle(
      tidied.replace(IN_BRACKETS, "").replace(AFTER_A_BREAK, "") || tidied,
      author,
    );
  }
  if (shouting(tidied)) tidied = calm(tidied);
  // Spaces no one can see aren't worth asking about
  return tidied && tidied !== title.replace(/\s+/g, " ").trim() ? tidied : null;
}

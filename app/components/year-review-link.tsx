import { Link } from "react-router";

import type { ReadingStats } from "~/models/stats.server";

import BookCover from "./book-cover";

const plural = (count: number, one: string) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? one : `${one}s`}`;

// The way to the year in review, at the top of the page: dark, with the
// year large and the latest covers fanned beside it, so it reads as the
// thing to open. Free accounts get it too, without numbers, and find
// Plus behind it.
export default function YearReviewLink({ year, reading }: { year: number; reading: ReadingStats | null }) {
  const covers = reading?.recent ?? [];
  return (
    <Link
      to={`/stats/${year}`}
      className="group relative flex items-center justify-between gap-6 overflow-hidden rounded-2xl bg-stone-900 px-6 py-7 text-white shadow-sm transition-shadow hover:shadow-md sm:px-8 dark:bg-stone-800"
    >
      <div className="relative min-w-0">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-stone-400">Year in review</p>
        <p className="mt-2 font-serif text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
          Your {year} in books
        </p>
        <p className="mt-2 max-w-md text-stone-300">
          {reading && reading.readThisYear
            ? `${plural(reading.readThisYear, "book")} and ${plural(reading.pagesThisYear, "page")} so far. See the whole year, and get a picture of it to share.`
            : "What you read, lent and added this year, and a picture of it to share."}
        </p>
        <span className="mt-5 inline-flex items-center gap-2 rounded-md bg-forest-600 px-4 py-2 text-sm font-medium text-white transition-colors group-hover:bg-forest-700 dark:bg-forest-600">
          See your year
          <span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">→</span>
        </span>
      </div>
      {covers.length ? (
        // A small fan of the latest covers, the newest on top
        <div aria-hidden="true" className="relative mr-2 hidden h-40 w-44 flex-shrink-0 sm:block">
          {covers
            .slice()
            .reverse()
            .map((book, index, all) => {
              const fromTop = all.length - 1 - index;
              return (
                <span
                  key={book.key}
                  className="absolute top-1/2 w-24"
                  style={{ right: `${fromTop * 22}px`, rotate: `${fromTop * -5 + 4}deg`, translate: "0 -50%" }}
                >
                  <BookCover
                    cover={book.cover}
                    title={book.title}
                    author={book.author}
                    compact
                    className="aspect-[2/3] w-full rounded"
                    frame="shadow-lg ring-black/20"
                  />
                </span>
              );
            })}
        </div>
      ) : null}
    </Link>
  );
}

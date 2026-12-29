import { data, Link, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";

import Avatar from "~/components/avatar";
import BookCover from "~/components/book-cover";
import Layout from "~/components/layout";
import LogReadingHint from "~/components/log-reading-hint";
import ShelfTabs from "~/components/shelf-tabs";
import { primaryButton, sectionHeading } from "~/components/ui";
import YearReviewLink from "~/components/year-review-link";
import { getShelfCounts } from "~/models/history.server";
import { getHeadlineStats, getReadingStats, getShelfStats, getStack } from "~/models/stats.server";
import type { ReadingStats, ShelfStats, Stack } from "~/models/stats.server";
import { PLUS_PRICES, UPGRADE_PATH } from "~/plan";
import { hasPlus } from "~/plan.server";
import { seo } from "~/seo";
import { requireUserId } from "~/session.server";
import { comparedTo, heightText, stackMeters } from "~/stack-height";
import { workPath } from "~/utils";
import { YEAR_REVIEW_READY } from "~/year-review";

// Your shelf and your lending, drawn with books where they can be: the
// stack and the headline numbers for everyone, the rest on Stacks Plus.
// The one page with charts, and so with colors of its own: a book cloth
// each (see tailwind.css), one per chart, always beside words.

export const meta: MetaFunction = () => seo({ title: "Stats", noindex: true });

export const handle = {
  breadcrumb: () => <span>Stats</span>,
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const userId = await requireUserId(request);
  const [plus, headline, stack, counts] = await Promise.all([
    hasPlus(userId),
    getHeadlineStats(userId),
    getStack(userId),
    getShelfCounts(userId),
  ]);
  // The rest is worked out only for Plus, and never sent otherwise
  const full = plus
    ? await Promise.all([getShelfStats(userId), getReadingStats(userId)]).then(([shelf, reading]) => ({ ...shelf, reading }))
    : null;
  return data({ plus, headline, stack, counts, full });
};

const number = (value: number) => value.toLocaleString("en-US");
const plural = (count: number, one: string, many = `${one}s`) =>
  `${number(count)} ${count === 1 ? one : many}`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthName = (key: string) => {
  const [year, month] = key.split("-").map(Number);
  return { short: MONTHS[month - 1], long: `${MONTHS[month - 1]} ${year}` };
};

const card = "border-t border-stone-200 pt-4 dark:border-stone-800";
const muted = "text-sm text-stone-500 dark:text-stone-400";
const strong = "font-medium text-stone-800 dark:text-stone-200";

// A chart's one color, on its bars
const CLOTH = {
  blue: "bg-cloth-blue dark:bg-cloth-blue-light",
  clay: "bg-cloth-clay dark:bg-cloth-clay-light",
  plum: "bg-cloth-plum dark:bg-cloth-plum-light",
  ochre: "bg-cloth-ochre dark:bg-cloth-ochre-light",
  green: "bg-forest-600 dark:bg-forest-400",
} as const;
type Cloth = keyof typeof CLOTH;

// One number with its name under it
function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div>
      <p className="text-3xl font-semibold tabular-nums text-stone-900 dark:text-stone-50">{value}</p>
      <p className="mt-0.5 text-sm font-medium text-stone-700 dark:text-stone-200">{label}</p>
      {note ? <p className={muted}>{note}</p> : null}
    </div>
  );
}

const SPINES = ["bg-cloth-blue", "bg-cloth-clay", "bg-forest-600", "bg-cloth-ochre", "bg-cloth-plum"];
// A little out of line, as a real pile is
const NUDGES = ["ml-3 mr-1", "mr-4", "ml-1 mr-2", "ml-5", "mr-3", "ml-2 mr-3", "mr-1", "ml-1"];

// How tall the whole shelf would stand in one pile, beside its thickest
// books, each as thick as its pages
function StackOfBooks({ stack }: { stack: Stack }) {
  const meters = stackMeters(stack.pages);
  const { imperial, metric } = heightText(meters);
  const comparison = comparedTo(meters);
  const most = stack.thickest[0].pages;
  return (
    <section
      aria-labelledby="stack"
      className="grid gap-x-10 gap-y-8 rounded-2xl bg-stone-100 px-5 py-7 sm:px-8 md:grid-cols-[1fr_minmax(0,26rem)] md:items-end dark:bg-stone-900"
    >
      <div className="md:self-center">
        <h2 id="stack" className="text-stone-600 dark:text-stone-300">
          In one stack, your {plural(stack.books, "book")} would stand
        </h2>
        <p className="mt-1 font-serif text-5xl font-semibold leading-tight tracking-tight text-stone-900 sm:text-6xl dark:text-stone-50">
          {imperial}
        </p>
        <p className="mt-2 text-lg text-stone-700 dark:text-stone-200">
          {comparison ? `${comparison}.` : "Every stack starts somewhere."}
        </p>
        <p className={`mt-1 ${muted}`}>About {metric}, going by page counts.</p>
      </div>
      <div className="min-w-0">
        <p className={`mb-2 ${muted}`}>The thickest of them, by pages</p>
        {/* The thickest at the bottom, where you'd put it */}
        <ol className="flex flex-col-reverse gap-px">
          {stack.thickest.map((book, index) => (
            <li key={book.id} className={NUDGES[index % NUDGES.length]}>
              <Link
                to={`/books/${book.id}`}
                className={`flex items-center justify-between gap-3 rounded-sm px-3 text-white transition-[filter] hover:brightness-110 ${SPINES[index % SPINES.length]}`}
                // Never too thin for its title
                style={{ height: `${Math.max(22, Math.round((book.pages / most) * 48))}px` }}
              >
                {/* The bands on a spine, either side of its title */}
                <span aria-hidden="true" className="h-full w-1 flex-shrink-0 border-x border-white/35" />
                <span className="min-w-0 flex-1 truncate font-serif text-sm font-semibold leading-5">{book.title}</span>
                <span className="flex-shrink-0 text-xs tabular-nums">{number(book.pages)}</span>
                <span aria-hidden="true" className="h-full w-1 flex-shrink-0 border-x border-white/35" />
              </Link>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

// Columns from one baseline, a value per column in its tooltip and in a
// table for screen readers; the tallest is labeled
function Columns({
  caption,
  rows,
  cloth,
}: {
  caption: string;
  rows: { key: string; short: string; long: string; count: number }[];
  cloth: Cloth;
}) {
  const max = Math.max(...rows.map((row) => row.count), 1);
  const tallest = rows.reduce((best, row) => (row.count > best.count ? row : best), rows[0]);
  return (
    <figure>
      <div aria-hidden="true" className="flex h-40 items-end gap-0.5 border-b border-stone-200 dark:border-stone-800">
        {rows.map((row) => (
          <div
            key={row.key}
            className="group relative flex h-full flex-1 flex-col items-center justify-end"
          >
            {row === tallest && row.count > 0 ? (
              <span className="mb-1 text-xs tabular-nums text-stone-600 dark:text-stone-300">
                {number(row.count)}
              </span>
            ) : null}
            <div
              className={`w-full max-w-8 rounded-t transition-[filter] group-hover:brightness-110 ${CLOTH[cloth]}`}
              style={{ height: `${(row.count / max) * 85}%`, minHeight: row.count ? 2 : 0 }}
            />
            {/* The column's own tooltip, on hover */}
            <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-stone-900 px-2 py-1 text-xs text-white shadow group-hover:block dark:bg-stone-100 dark:text-stone-900">
              {row.long}: {plural(row.count, "book")}
            </span>
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="mt-1.5 flex gap-0.5">
        {rows.map((row, index) => (
          <span
            key={row.key}
            className={`flex-1 text-center text-[11px] text-stone-500 dark:text-stone-400 ${
              // Every other label where there are many, so they don't crowd
              rows.length > 8 && index % 2 ? "invisible sm:visible" : ""
            }`}
          >
            {row.short}
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption>{caption}</caption>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">{row.long}</th>
              <td>{plural(row.count, "book")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

// A ranked list: a picture for a person, the name, a bar for how many
function Ranked({
  rows,
  cloth,
}: {
  rows: { key: string; name: string; count: number; picture?: React.ReactNode }[];
  cloth: Cloth;
}) {
  const max = Math.max(...rows.map((row) => row.count), 1);
  return (
    <ol className="space-y-3">
      {rows.map((row) => (
        <li key={row.key} className="flex items-center gap-3">
          {row.picture}
          <div className="min-w-0 flex-1">
            <p className="flex items-baseline justify-between gap-3 text-sm">
              <span className="truncate font-medium text-stone-800 dark:text-stone-200">{row.name}</span>
              <span className="tabular-nums text-stone-600 dark:text-stone-300">{number(row.count)}</span>
            </p>
            <span aria-hidden="true" className="mt-1 block h-2.5">
              <span
                className={`block h-2.5 rounded-r ${CLOTH[cloth]}`}
                style={{ width: `${(row.count / max) * 100}%` }}
              />
            </span>
          </div>
        </li>
      ))}
    </ol>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className={card}>
      <h3 className="font-semibold text-stone-900 dark:text-stone-100">{title}</h3>
      {note ? <p className={`mt-0.5 ${muted}`}>{note}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className={muted}>{children}</p>;
}

type Month = ReadingStats["byMonth"][number];

// The year's books as their covers, piled up in the month each was
// finished, the first at the bottom. A busy month's overlap, so the
// tallest pile stays on the screen.
function CoverMonths({ months }: { months: Month[] }) {
  const most = Math.max(...months.map((month) => month.count), 1);
  // How much of each cover shows above the one below it
  const showing = Math.min(1, 4.5 / most);
  return (
    <ol className="grid grid-cols-12 items-end gap-1 sm:gap-2">
      {months.map((month) => {
        const { short, long } = monthName(month.month);
        return (
          <li key={month.month} className="min-w-0">
            <h4 className="sr-only">
              {long}: {plural(month.count, "book")}
            </h4>
            {month.count ? (
              <p aria-hidden="true" className="mb-1 text-center text-xs font-medium tabular-nums text-stone-700 dark:text-stone-200">
                {month.count}
              </p>
            ) : null}
            <ul className="mx-auto w-full max-w-14 border-b border-stone-300 dark:border-stone-700">
              {month.books
                .slice()
                .reverse()
                .map((book, index) => {
                  const cover = (
                    <BookCover
                      cover={book.cover}
                      title={book.title}
                      author={book.author}
                      compact
                      className="aspect-[2/3] w-full"
                      frame="ring-1 ring-white dark:ring-stone-950"
                    />
                  );
                  const to = book.bookId ? `/books/${book.bookId}` : workPath(book.key);
                  return (
                    <li
                      key={book.key}
                      title={book.title}
                      className="relative"
                      // Of the pile's width, which covers are 150% as tall as
                      style={index ? { marginTop: `${(showing - 1) * 150}%` } : undefined}
                    >
                      {to ? (
                        <Link to={to} className="block transition-transform hover:-translate-y-1 motion-reduce:transition-none">
                          <span className="sr-only">{book.title}</span>
                          {cover}
                        </Link>
                      ) : (
                        <>
                          <span className="sr-only">{book.title}</span>
                          {cover}
                        </>
                      )}
                    </li>
                  );
                })}
            </ul>
            <p aria-hidden="true" className="mt-1.5 text-center text-[11px] text-stone-500 dark:text-stone-400">
              <span className="sm:hidden">{short[0]}</span>
              <span className="hidden sm:inline">{short}</span>
            </p>
          </li>
        );
      })}
    </ol>
  );
}

function ReadingSection({ reading }: { reading: ReadingStats }) {
  const busiest = reading.byMonth.reduce((best, month) => (month.count > best.count ? month : best));
  const authors = reading.topAuthors.length > 0;
  const years = reading.byYear.length > 1;
  return (
    <div className="space-y-6">
      <h2 className={sectionHeading}>Reading</h2>
      <div className="grid grid-cols-2 gap-x-4 gap-y-6 md:grid-cols-4">
        <Tile
          label={`Read in ${reading.year}`}
          value={number(reading.readThisYear)}
          note={busiest.count > 1 ? `Most in ${monthName(busiest.month).short}` : undefined}
        />
        <Tile label={`Pages in ${reading.year}`} value={number(reading.pagesThisYear)} />
        <Tile label="Read, all time" value={number(reading.readAllTime)} />
        <Tile
          label="Want to read"
          value={number(reading.wantToRead.books)}
          note={reading.wantToRead.atFriends ? `${number(reading.wantToRead.atFriends)} on a friend's shelf` : undefined}
        />
      </div>
      <Section title={`What you read in ${reading.year}`} note="Piled up by the month you finished them">
        {reading.readThisYear ? (
          <CoverMonths months={reading.byMonth} />
        ) : (
          <Empty>Mark a book read and its cover goes here.</Empty>
        )}
        <LogReadingHint className="mt-5" />
      </Section>
      {years || authors ? (
        <div className={`grid gap-6 ${years && authors ? "md:grid-cols-2" : ""}`}>
          {years ? (
            <Section title="Books read each year">
              <Columns
                cloth="blue"
                caption="Books read each year"
                rows={reading.byYear.map((entry) => ({
                  key: String(entry.year),
                  short: `'${String(entry.year).slice(2)}`,
                  long: String(entry.year),
                  count: entry.count,
                }))}
              />
            </Section>
          ) : null}
          {authors ? (
            <Section title="Authors you read most">
              <Ranked
                cloth="blue"
                rows={reading.topAuthors.map((entry) => ({ key: entry.name, name: entry.name, count: entry.count }))}
              />
            </Section>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// At most this many spines, so they stay wide enough to see on a phone
const SPINES_SHOWN = 60;
// Books on a shelf aren't all one height; it means nothing here
const HEIGHTS = ["h-full", "h-[88%]", "h-[95%]", "h-[82%]", "h-[92%]", "h-[86%]", "h-[97%]"];

// "about 8 months", "about 3 years"
function howLong(years: number) {
  const months = Math.max(1, Math.round(years * 12));
  return months < 18 ? `about ${plural(months, "month")}` : `about ${plural(Math.round(years), "year")}`;
}

// The shelf as a row of spines, the ones you've read in green
function ReadSoFar({ shelf, pace }: { shelf: ShelfStats["shelf"]; pace: number }) {
  const each = Math.ceil(shelf.books / SPINES_SHOWN);
  const spines = Math.ceil(shelf.books / each);
  const read = Math.round((shelf.read / shelf.books) * spines);
  const { unread } = shelf;
  return (
    <Section title="How much of it you've read">
      <p className="text-stone-700 dark:text-stone-200">
        <span className="font-serif text-4xl font-semibold text-stone-900 dark:text-stone-50">
          {Math.round((shelf.read / shelf.books) * 100)}%
        </span>{" "}
        {number(shelf.read)} of {plural(shelf.books, "book")}
      </p>
      <div aria-hidden="true" className="mt-3 border-b-4 border-stone-300 dark:border-stone-700">
        <div className="flex h-20 items-end gap-px sm:h-24 sm:gap-0.5">
          {Array.from({ length: spines }, (_, index) => (
            <span
              key={index}
              className={`max-w-12 flex-1 rounded-t-xs ${HEIGHTS[index % HEIGHTS.length]} ${
                index < read ? CLOTH.green : "bg-stone-200 dark:bg-stone-800"
              }`}
            />
          ))}
        </div>
      </div>
      <p className={`mt-3 ${muted}`}>
        Green is read{each > 1 ? `; each spine is about ${each} books` : ""}.{" "}
        {unread.books === 0 ? (
          "You've read every one."
        ) : (
          <>
            <span className={strong}>{plural(unread.books, "book")}</span>
            {unread.pages ? ` and ${plural(unread.pages, "page")}` : ""} to go
            {/* A pace from a book or two isn't one */}
            {pace >= 3 ? `: ${howLong(unread.books / pace)}, at the rate of your last twelve months` : ""}.
          </>
        )}
      </p>
    </Section>
  );
}

function ShelfSection({ shelf, pace }: { shelf: ShelfStats["shelf"]; pace: number }) {
  const added = shelf.addedByMonth.map((entry) => ({
    key: entry.month,
    ...monthName(entry.month),
    count: entry.count,
  }));
  return (
    <div className="space-y-6">
      <h2 className={sectionHeading}>Your shelf</h2>
      {shelf.books ? <ReadSoFar shelf={shelf} pace={pace} /> : null}
      <div className="grid gap-6 md:grid-cols-2">
        <Section
          title="When they were published"
          note={shelf.halfSince ? `By decade. Half came out in ${shelf.halfSince} or later` : "By decade"}
        >
          {shelf.decades.length ? (
            <Columns
              cloth="clay"
              caption="Books by the decade they were published"
              rows={shelf.decades.map((entry) => ({
                key: String(entry.decade),
                short: `'${String(entry.decade).slice(2)}`,
                long: entry.orEarlier ? `${entry.decade}s or earlier` : `${entry.decade}s`,
                count: entry.count,
              }))}
            />
          ) : (
            <Empty>No publication dates yet.</Empty>
          )}
          {shelf.oldest ? (
            <Link to={`/books/${shelf.oldest.id}`} className="group mt-4 flex items-center gap-3">
              <BookCover
                cover={shelf.oldest.cover}
                title={shelf.oldest.title}
                author={shelf.oldest.author}
                compact
                className="h-15 w-10 flex-shrink-0"
              />
              <span className="min-w-0">
                <span className={`block ${muted}`}>Your oldest, from {shelf.oldest.year}</span>
                <span className="line-clamp-2 font-medium leading-snug text-stone-900 underline-offset-4 group-hover:underline dark:text-stone-100">
                  {shelf.oldest.title}
                </span>
              </span>
            </Link>
          ) : null}
        </Section>
        <Section title="What they're about" note="The subjects that come up most">
          {shelf.topSubjects.length ? (
            <Ranked
              cloth="plum"
              rows={shelf.topSubjects.map((entry) => ({ key: entry.name, name: entry.name, count: entry.count }))}
            />
          ) : (
            <Empty>Not enough books share a subject yet.</Empty>
          )}
        </Section>
        <Section title="Books added" note="The last twelve months">
          {added.some((entry) => entry.count) ? (
            <Columns cloth="green" caption="Books added each month" rows={added} />
          ) : (
            <Empty>No books added in the last year.</Empty>
          )}
        </Section>
        <Section title="Authors you own most">
          {shelf.topAuthors.length ? (
            <Ranked
              cloth="plum"
              rows={shelf.topAuthors.map((entry) => ({ key: entry.name, name: entry.name, count: entry.count }))}
            />
          ) : (
            <Empty>No author has more than one book on your shelf yet.</Empty>
          )}
        </Section>
      </div>
    </div>
  );
}

function LendingSection({ lending }: { lending: ShelfStats["lending"] }) {
  const year = new Date().getUTCFullYear();
  const people = (list: ShelfStats["lending"]["topBorrowers"]) =>
    list.map((person) => ({
      key: person.id,
      name: person.name,
      count: person.count,
      picture: <Avatar firstname={person.firstname} surname={person.surname} icon={person.icon} size="sm" />,
    }));
  // One line, rather than a run of zeros
  if (!lending.lent && !lending.borrowed) {
    return (
      <div className="space-y-2">
        <h2 className={sectionHeading}>Lending</h2>
        <Empty>Lend or borrow a book, and who has what, how often and for how long shows here.</Empty>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <h2 className={sectionHeading}>Lending</h2>
      <div className="grid grid-cols-2 gap-x-4 gap-y-6 md:grid-cols-4">
        <Tile label={`Lent in ${year}`} value={number(lending.lentThisYear)} />
        <Tile label={`Borrowed in ${year}`} value={number(lending.borrowedThisYear)} />
        <Tile label="Out right now" value={number(lending.outNow)} />
        {lending.averageLoanDays === null ? null : (
          <Tile
            label="A usual loan"
            value={plural(lending.averageLoanDays, "day")}
            note={
              lending.onTimeShare === null
                ? undefined
                : `${Math.round(lending.onTimeShare * 100)}% back on time`
            }
          />
        )}
      </div>
      <Section title="Your most-lent books">
        {lending.mostLent.length ? (
          <ol className="grid grid-cols-3 gap-3 sm:max-w-3xl sm:grid-cols-5 sm:gap-5">
            {lending.mostLent.map((book, index) => (
              <li key={book.id} className={index >= 3 ? "hidden sm:block" : undefined}>
                <Link to={`/books/${book.id}`} title={book.title} className="block transition-opacity hover:opacity-90">
                  <BookCover
                    cover={book.cover}
                    title={book.title}
                    author={book.author}
                    className="aspect-[2/3] w-full"
                    stands
                  />
                  <span className="sr-only">{book.title}</span>
                  <span className={`mt-1.5 block ${muted}`}>Lent {book.count === 1 ? "once" : book.count === 2 ? "twice" : `${number(book.count)} times`}</span>
                </Link>
              </li>
            ))}
          </ol>
        ) : (
          <Empty>Nothing lent yet.</Empty>
        )}
      </Section>
      <div className="grid gap-6 md:grid-cols-2">
        <Section title="Who borrows most">
          {lending.topBorrowers.length ? (
            <Ranked cloth="ochre" rows={people(lending.topBorrowers)} />
          ) : (
            <Empty>Nobody has borrowed from you yet.</Empty>
          )}
        </Section>
        <Section title="Who you borrow from">
          {lending.topLenders.length ? (
            <Ranked cloth="ochre" rows={people(lending.topLenders)} />
          ) : (
            <Empty>You haven&apos;t borrowed a book yet.</Empty>
          )}
        </Section>
      </div>
    </div>
  );
}

// What free accounts see in place of the rest
function PlusInvite() {
  return (
    <section className="rounded-xl border border-stone-200 dark:border-stone-800 p-6 text-center">
      <h2 className={sectionHeading}>See the rest with Stacks Plus</h2>
      <p className="mx-auto mt-2 max-w-md text-stone-600 dark:text-stone-300">
        The covers you read, piled up month by month, how much of your
        shelf you&apos;ve read, the decades your books come from, the authors
        and subjects you own most, and who borrows from you
        most. Plus also lifts the book limit, for ${PLUS_PRICES.monthly} a
        month or ${PLUS_PRICES.yearly} a year.
      </p>
      <Link to={UPGRADE_PATH} className={`mt-5 inline-flex ${primaryButton("md")}`}>
        Get Stacks Plus
      </Link>
    </section>
  );
}

export default function Stats() {
  const { plus, headline, stack, counts, full } = useLoaderData<typeof loader>();
  return (
    <Layout title="Stats">
      <section className="space-y-12">
        <div className="space-y-8">
          <ShelfTabs counts={counts} />
          {YEAR_REVIEW_READY ? (
            <YearReviewLink year={full?.reading.year ?? new Date().getUTCFullYear()} reading={full?.reading ?? null} />
          ) : null}
          {stack ? <StackOfBooks stack={stack} /> : null}
          <div className="grid grid-cols-2 gap-x-4 gap-y-6 md:grid-cols-4">
            <Tile label={headline.books === 1 ? "Book" : "Books"} value={number(headline.books)} />
            <Tile label="Pages" value={number(headline.pages)} />
            <Tile label="Lent" value={number(headline.lent)} note="Loans, all time" />
            <Tile label="Borrowed" value={number(headline.borrowed)} note="Loans, all time" />
          </div>
        </div>
        {plus && full ? (
          <>
            <ReadingSection reading={full.reading} />
            <ShelfSection shelf={full.shelf} pace={full.reading.readLastTwelveMonths} />
            <LendingSection lending={full.lending} />
          </>
        ) : (
          <PlusInvite />
        )}
      </section>
    </Layout>
  );
}

import { data, Link, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";

import BookCover from "~/components/book-cover";
import Layout from "~/components/layout";
import LogReadingHint from "~/components/log-reading-hint";
import ShelfTabs from "~/components/shelf-tabs";
import { primaryButton, sectionHeading } from "~/components/ui";
import { getShelfCounts } from "~/models/history.server";
import { getHeadlineStats, getReadingStats, getShelfStats } from "~/models/stats.server";
import type { ReadingStats, ShelfStats } from "~/models/stats.server";
import { PLUS_PRICES, UPGRADE_PATH } from "~/plan";
import { hasPlus } from "~/plan.server";
import { seo } from "~/seo";
import { requireUserId } from "~/session.server";

// Numbers about your shelf and your lending: the headline ones for
// everyone, the rest on Stacks Plus

export const meta: MetaFunction = () => seo({ title: "Stats", noindex: true });

export const handle = {
  breadcrumb: () => <span>Stats</span>,
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const userId = await requireUserId(request);
  const [plus, headline, counts] = await Promise.all([
    hasPlus(userId),
    getHeadlineStats(userId),
    getShelfCounts(userId),
  ]);
  // The rest is worked out only for Plus, and never sent otherwise
  const full = plus
    ? await Promise.all([getShelfStats(userId), getReadingStats(userId)]).then(([shelf, reading]) => ({ ...shelf, reading }))
    : null;
  return data({ plus, headline, counts, full });
};

const number = (value: number) => value.toLocaleString("en-US");
const plural = (count: number, one: string, many = `${one}s`) =>
  `${number(count)} ${count === 1 ? one : many}`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthName = (key: string) => {
  const [year, month] = key.split("-").map(Number);
  return { short: MONTHS[month - 1], long: `${MONTHS[month - 1]} ${year}` };
};

// A hairline over each number and section, not a box round it: the page
// is mostly numbers, and a grid of boxes is louder than what's in them
const card = "border-t border-stone-200 pt-4 dark:border-stone-800";
const muted = "text-sm text-stone-500 dark:text-stone-400";
const bookLink =
  "text-stone-900 dark:text-stone-100 underline-offset-4 decoration-stone-300 dark:decoration-stone-600 hover:underline";

// One number with its name over it
function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className={card}>
      <p className={muted}>{label}</p>
      <p className="mt-1 text-3xl font-semibold tabular-nums text-stone-900 dark:text-stone-50">
        {value}
      </p>
      {note ? <p className={`mt-1 ${muted}`}>{note}</p> : null}
    </div>
  );
}

// Columns from one baseline, a value per column in its tooltip and in a
// table for screen readers; the tallest is labeled
function Columns({
  caption,
  rows,
}: {
  caption: string;
  rows: { key: string; short: string; long: string; count: number }[];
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
              <span className="mb-1 text-xs tabular-nums text-stone-500 dark:text-stone-400">
                {number(row.count)}
              </span>
            ) : null}
            <div
              className="w-full max-w-6 rounded-t bg-stone-400 transition-colors group-hover:bg-stone-600 dark:bg-stone-500 dark:group-hover:bg-stone-300"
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

// A ranked list: name, a bar for how many, and the number
function Ranked({
  rows,
}: {
  rows: { key: string; name: React.ReactNode; count: number }[];
}) {
  const max = Math.max(...rows.map((row) => row.count), 1);
  return (
    <ol className="space-y-2.5">
      {rows.map((row) => (
        <li key={row.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,12rem)_1fr_auto]">
          <span className="truncate text-sm text-stone-800 dark:text-stone-200">{row.name}</span>
          <span aria-hidden="true" className="order-last col-span-2 h-2 sm:order-none sm:col-span-1">
            <span
              className="block h-2 rounded-r bg-stone-400 dark:bg-stone-500"
              style={{ width: `${(row.count / max) * 100}%` }}
            />
          </span>
          <span className="text-right text-sm tabular-nums text-stone-600 dark:text-stone-300">
            {number(row.count)}
          </span>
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

function ShelfSection({ shelf }: { shelf: ShelfStats["shelf"] }) {
  const added = shelf.addedByMonth.map((entry) => ({
    key: entry.month,
    ...monthName(entry.month),
    count: entry.count,
  }));
  return (
    <div className="space-y-4">
      <h2 className={sectionHeading}>Your shelf</h2>
      <div className="grid gap-4 md:grid-cols-2">
        <Section title="Books added" note="The last twelve months">
          {added.some((entry) => entry.count) ? (
            <Columns caption="Books added each month" rows={added} />
          ) : (
            <Empty>No books added in the last year.</Empty>
          )}
        </Section>
        <Section title="When they were published" note="By decade">
          {shelf.decades.length ? (
            <Columns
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
        </Section>
        <Section title="Authors you own most">
          {shelf.topAuthors.length ? (
            <Ranked rows={shelf.topAuthors.map((entry) => ({ key: entry.name, name: entry.name, count: entry.count }))} />
          ) : (
            <Empty>No author has more than one book on your shelf yet.</Empty>
          )}
        </Section>
        <Section title="Subjects">
          {shelf.topSubjects.length ? (
            <Ranked rows={shelf.topSubjects.map((entry) => ({ key: entry.name, name: entry.name, count: entry.count }))} />
          ) : (
            <Empty>Not enough books share a subject yet.</Empty>
          )}
        </Section>
      </div>
      <dl className="grid gap-4 sm:grid-cols-3">
        <Fact label="Not marked read">
          {plural(shelf.unread.books, "book")}
          {shelf.unread.pages ? <span className={`block ${muted}`}>{plural(shelf.unread.pages, "page")} to go</span> : null}
        </Fact>
        <Fact label="Oldest">
          {shelf.oldest ? (
            <>
              <Link to={`/books/${shelf.oldest.id}`} className={bookLink}>{shelf.oldest.title}</Link>
              <span className={`block ${muted}`}>Published {shelf.oldest.year}</span>
            </>
          ) : (
            "—"
          )}
        </Fact>
        <Fact label="Longest">
          {shelf.longest ? (
            <>
              <Link to={`/books/${shelf.longest.id}`} className={bookLink}>{shelf.longest.title}</Link>
              <span className={`block ${muted}`}>{plural(shelf.longest.pages, "page")}</span>
            </>
          ) : (
            "—"
          )}
        </Fact>
      </dl>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className={card}>
      <dt className={muted}>{label}</dt>
      <dd className="mt-1 font-medium text-stone-900 dark:text-stone-100">{children}</dd>
    </div>
  );
}

function ReadingSection({ reading }: { reading: ReadingStats }) {
  const months = reading.byMonth.map((entry) => ({ key: entry.month, ...monthName(entry.month), count: entry.count }));
  return (
    <div className="space-y-4">
      <h2 className={sectionHeading}>Reading</h2>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Tile label={`Read in ${reading.year}`} value={number(reading.readThisYear)} />
        <Tile label={`Pages in ${reading.year}`} value={number(reading.pagesThisYear)} />
        <Tile label="Read, all time" value={number(reading.readAllTime)} />
        <Tile
          label="Want to read"
          value={number(reading.wantToRead.books)}
          note={reading.wantToRead.atFriends ? `${number(reading.wantToRead.atFriends)} on a friend's shelf` : undefined}
        />
      </div>
      <LogReadingHint />
      <div className="grid gap-4 md:grid-cols-2">
        <Section title={`Books read in ${reading.year}`} note="By the month you finished them">
          {reading.readThisYear ? (
            <Columns caption={`Books read each month of ${reading.year}`} rows={months} />
          ) : (
            <Empty>Mark a book read and it shows here.</Empty>
          )}
        </Section>
        {reading.byYear.length > 1 ? (
          <Section title="Books read each year">
            <Columns
              caption="Books read each year"
              rows={reading.byYear.map((entry) => ({
                key: String(entry.year),
                short: `'${String(entry.year).slice(2)}`,
                long: String(entry.year),
                count: entry.count,
              }))}
            />
          </Section>
        ) : (
          <Section title="Authors you read most">
            <AuthorsRead reading={reading} />
          </Section>
        )}
      </div>
      {reading.byYear.length > 1 ? (
        <Section title="Authors you read most">
          <AuthorsRead reading={reading} />
        </Section>
      ) : null}
    </div>
  );
}

function AuthorsRead({ reading }: { reading: ReadingStats }) {
  return reading.topAuthors.length ? (
    <Ranked rows={reading.topAuthors.map((entry) => ({ key: entry.name, name: entry.name, count: entry.count }))} />
  ) : (
    <Empty>No author read more than once yet.</Empty>
  );
}

// The way to the year in review, at the top of the page: dark, with the
// year large and the latest covers fanned beside it, so it reads as the
// thing to open. Free accounts get it too, without numbers, and find
// Plus behind it.
function ReviewLink({ year, reading }: { year: number; reading: ReadingStats | null }) {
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

function LendingSection({ lending }: { lending: ShelfStats["lending"] }) {
  const year = new Date().getFullYear();
  return (
    <div className="space-y-4">
      <h2 className={sectionHeading}>Lending</h2>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Tile label={`Lent in ${year}`} value={number(lending.lentThisYear)} />
        <Tile label={`Borrowed in ${year}`} value={number(lending.borrowedThisYear)} />
        <Tile label="Out right now" value={number(lending.outNow)} />
        <Tile
          label="A loan lasts"
          value={lending.averageLoanDays === null ? "—" : plural(lending.averageLoanDays, "day")}
          note={
            lending.onTimeShare === null
              ? undefined
              : `${Math.round(lending.onTimeShare * 100)}% back on time`
          }
        />
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <Section title="Your most-lent books">
          {lending.mostLent.length ? (
            <Ranked
              rows={lending.mostLent.map((book) => ({
                key: book.id,
                name: <Link to={`/books/${book.id}`} className={bookLink}>{book.title}</Link>,
                count: book.count,
              }))}
            />
          ) : (
            <Empty>Nothing lent yet.</Empty>
          )}
        </Section>
        <Section title="Who borrows most">
          {lending.topBorrowers.length ? (
            <Ranked rows={lending.topBorrowers.map((person) => ({ key: person.id, name: person.name, count: person.count }))} />
          ) : (
            <Empty>Nobody has borrowed from you yet.</Empty>
          )}
        </Section>
        <Section title="Who you borrow from">
          {lending.topLenders.length ? (
            <Ranked rows={lending.topLenders.map((person) => ({ key: person.id, name: person.name, count: person.count }))} />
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
        What you read each month and year, your year in review with a card
        to share, books added month by month, the decades they come from, the authors
        and subjects you own most, the books you haven&apos;t marked read, and who borrows from you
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
  const { plus, headline, counts, full } = useLoaderData<typeof loader>();
  return (
    <Layout title="Stats">
      <section className="space-y-8">
        <ShelfTabs counts={counts} />
        <ReviewLink year={full?.reading.year ?? new Date().getUTCFullYear()} reading={full?.reading ?? null} />
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Tile label="Books" value={number(headline.books)} />
          <Tile label="Pages" value={number(headline.pages)} />
          <Tile label="Lent" value={number(headline.lent)} note="Loans, all time" />
          <Tile label="Borrowed" value={number(headline.borrowed)} note="Loans, all time" />
        </div>
        {plus && full ? (
          <>
            <ReadingSection reading={full.reading} />
            <ShelfSection shelf={full.shelf} />
            <LendingSection lending={full.lending} />
          </>
        ) : (
          <PlusInvite />
        )}
      </section>
    </Layout>
  );
}

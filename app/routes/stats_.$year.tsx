import { useMemo } from "react";
import { data, Link, redirect, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";

import BookCover from "~/components/book-cover";
import Layout from "~/components/layout";
import LogReadingHint from "~/components/log-reading-hint";
import { primaryButton, sectionHeading } from "~/components/ui";
import YearCard from "~/components/year-card";
import { getReviewYears, getYearInReview } from "~/models/stats.server";
import type { YearInReview } from "~/models/stats.server";
import { getUserById } from "~/models/user.server";
import { PLUS_PRICES, UPGRADE_PATH } from "~/plan";
import { hasPlus } from "~/plan.server";
import { seo } from "~/seo";
import { requireUserId } from "~/session.server";
import { YEAR_REVIEW_READY } from "~/year-review";

// One year looked back on: what you read, added and lent, and a picture
// of it to post. On Stacks Plus.

export const meta: MetaFunction<typeof loader> = ({ loaderData }) =>
  seo({ title: loaderData ? `${loaderData.year} in books` : "Year in books", noindex: true });

export const handle = {
  breadcrumbs: (data: { year?: number } | undefined) => [
    { label: "Stats", href: "/stats" },
    { label: data?.year ? `${data.year} in books` : "Year in books" },
  ],
};

export const loader = async ({ params, request }: LoaderFunctionArgs) => {
  const userId = await requireUserId(request);
  if (!YEAR_REVIEW_READY) throw redirect("/stats");
  const year = Number(params.year);
  const now = new Date();
  if (!Number.isInteger(year) || year < 1900 || year > now.getUTCFullYear()) {
    throw new Response("Not Found", { status: 404 });
  }
  const [plus, user] = await Promise.all([hasPlus(userId), getUserById(userId)]);
  if (!plus) return data({ year, plus, name: user?.firstname ?? "", years: [], review: null });
  const [years, review] = await Promise.all([getReviewYears(userId, now), getYearInReview(userId, year)]);
  return data({ year, plus, name: user?.firstname ?? "", years, review });
};

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const monthOf = (key: string) => MONTHS[Number(key.slice(5, 7)) - 1];
const number = (value: number) => value.toLocaleString("en-US");
const plural = (count: number, one: string, many = `${one}s`) =>
  `${number(count)} ${count === 1 ? one : many}`;

const card = "rounded-xl border border-stone-200 dark:border-stone-800 p-5";
const muted = "text-sm text-stone-500 dark:text-stone-400";
const bookLink =
  "text-stone-900 dark:text-stone-100 underline-offset-4 decoration-stone-300 dark:decoration-stone-600 hover:underline";

function Figure({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <p className="text-4xl font-semibold tabular-nums text-stone-900 dark:text-stone-50 sm:text-5xl">{value}</p>
      <p className={`mt-1 ${muted}`}>{label}</p>
    </div>
  );
}

type Shown = YearInReview["read"]["all"][number];

function Title({ book }: { book: Shown }) {
  return book.bookId ? (
    <Link to={`/books/${book.bookId}`} className={bookLink}>{book.title}</Link>
  ) : (
    <span>{book.title}</span>
  );
}

function Highlight({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className={card}>
      <dt className={muted}>{label}</dt>
      <dd className="mt-1 font-medium text-stone-900 dark:text-stone-100">{children}</dd>
    </div>
  );
}

function Review({ review, name, years }: { review: YearInReview; name: string; years: number[] }) {
  const { read, lending } = review;
  const thisYear = new Date().getUTCFullYear();
  const longest = read.longest;
  const highlight = longest
    ? { label: "Longest read", value: `${longest.title} (${number(longest.pages)} pages)` }
    : read.topAuthor
      ? { label: "Most read", value: read.topAuthor.name }
      : null;
  const cardData = useMemo(
    () => ({
      year: review.year,
      name,
      books: read.books,
      pages: read.pages,
      lent: lending.lent,
      borrowed: lending.borrowed,
      added: review.added,
      readBooks: read.all.map((book) => ({ title: book.title, cover: book.cover })),
      highlight,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [review, name],
  );

  return (
    <div className="space-y-10">
      <header className="space-y-6">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-serif text-4xl font-semibold tracking-tight text-stone-900 dark:text-stone-50 sm:text-5xl">
            Your {review.year} in books
          </h2>
          {years.length > 1 ? (
            <nav aria-label="Other years" className="flex flex-wrap gap-1">
              {years.map((year) => (
                <Link
                  key={year}
                  to={`/stats/${year}`}
                  aria-current={year === review.year ? "page" : undefined}
                  className={`rounded-full px-3 py-1 text-sm transition-colors ${
                    year === review.year
                      ? "bg-stone-100 text-stone-900 dark:bg-stone-800 dark:text-stone-100"
                      : "text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100"
                  }`}
                >
                  {year}
                </Link>
              ))}
            </nav>
          ) : null}
        </div>
        {review.year === thisYear ? (
          <p className={muted}>So far: the year isn&apos;t over yet.</p>
        ) : null}
        <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
          <Figure value={number(read.books)} label={`${read.books === 1 ? "book" : "books"} read`} />
          <Figure value={number(read.pages)} label={read.pages === 1 ? "page" : "pages"} />
          <Figure value={number(lending.lent)} label={`${lending.lent === 1 ? "book" : "books"} lent`} />
          <Figure value={number(review.added)} label={`${review.added === 1 ? "book" : "books"} added`} />
        </div>
      </header>

      {read.all.length ? (
        <section className="space-y-4">
          <h3 className={sectionHeading}>What you read</h3>
          <LogReadingHint />
          <ol className="grid grid-cols-4 gap-3 sm:grid-cols-6 lg:grid-cols-8">
            {read.all.map((book) => (
              <li key={book.key} title={`${book.title} by ${book.author}`}>
                {book.bookId ? (
                  <Link to={`/books/${book.bookId}`} className="block">
                    <BookCover cover={book.cover} title={book.title} author={book.author} alt={book.title} className="aspect-[2/3] w-full" stands />
                  </Link>
                ) : (
                  <BookCover cover={book.cover} title={book.title} author={book.author} alt={book.title} className="aspect-[2/3] w-full" stands />
                )}
              </li>
            ))}
          </ol>
        </section>
      ) : (
        <div className={`${card} space-y-2`}>
          <p className="text-stone-700 dark:text-stone-300">
            No books marked read in {review.year} yet. Mark books on your shelf
            read, and the date you finished each, and they show here.
          </p>
          <LogReadingHint />
        </div>
      )}

      <section className="space-y-4">
        <h3 className={sectionHeading}>Highlights</h3>
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {read.first ? (
            <Highlight label="First book of the year"><Title book={read.first} /></Highlight>
          ) : null}
          {read.last ? (
            <Highlight label={review.year === thisYear ? "Latest" : "Last book of the year"}><Title book={read.last} /></Highlight>
          ) : null}
          {longest ? (
            <Highlight label="Longest">
              <Title book={longest} />
              <span className={`block ${muted}`}>{plural(longest.pages, "page")}</span>
            </Highlight>
          ) : null}
          {read.busiestMonth ? (
            <Highlight label="Busiest month">
              {monthOf(read.busiestMonth.month)}
              <span className={`block ${muted}`}>{plural(read.busiestMonth.count, "book")} finished</span>
            </Highlight>
          ) : null}
          {read.topAuthor ? (
            <Highlight label="Most-read author">
              {read.topAuthor.name}
              <span className={`block ${muted}`}>{plural(read.topAuthor.count, "book")}</span>
            </Highlight>
          ) : null}
          {read.topSubjects.length ? (
            <Highlight label="What you read about">
              {read.topSubjects.map((subject) => subject.name).join(", ")}
            </Highlight>
          ) : null}
          <Highlight label="Lending">
            {plural(lending.lent, "book")} lent
            {lending.friends ? ` to ${plural(lending.friends, "person", "people")}` : ""}
            <span className={`block ${muted}`}>{plural(lending.borrowed, "book")} borrowed</span>
          </Highlight>
          {lending.mostLent ? (
            <Highlight label="Most-lent book">
              {lending.mostLent.name}
              <span className={`block ${muted}`}>Lent {lending.mostLent.count === 1 ? "once" : `${lending.mostLent.count} times`}</span>
            </Highlight>
          ) : null}
          {lending.topBorrower ? (
            <Highlight label="Borrowed most from you">
              {lending.topBorrower.name}
              <span className={`block ${muted}`}>{plural(lending.topBorrower.count, "book")}</span>
            </Highlight>
          ) : null}
        </dl>
      </section>

      <section className="space-y-4">
        <h3 className={sectionHeading}>Share your year</h3>
        <p className={muted}>
          A picture of your year to post anywhere. It shows your numbers and
          covers, not your friends&apos; names.
        </p>
        <YearCard data={cardData} />
      </section>
    </div>
  );
}

export default function YearInBooks() {
  const { year, plus, name, years, review } = useLoaderData<typeof loader>();
  return (
    <Layout title={`${year} in books`}>
      {plus && review ? (
        <Review review={review} name={name} years={years} />
      ) : (
        <section className="mx-auto max-w-xl space-y-4 py-10 text-center">
          <h2 className="font-serif text-4xl font-semibold tracking-tight text-stone-900 dark:text-stone-50">
            Your {year} in books
          </h2>
          <p className="text-stone-600 dark:text-stone-300">
            Every book you read this year, your longest and your busiest
            month, what you lent and to how many people, and a picture of it
            all to share. It&apos;s part of Stacks Plus, with full stats and no
            book limit, for ${PLUS_PRICES.monthly} a month or $
            {PLUS_PRICES.yearly} a year.
          </p>
          <Link to={UPGRADE_PATH} className={`inline-flex ${primaryButton("md")}`}>
            Get Stacks Plus
          </Link>
        </section>
      )}
    </Layout>
  );
}

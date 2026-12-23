import {
  Form,
  Link,
  useLoaderData,
  useNavigation,
  useSearchParams,
} from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";

import { CATALOG_FILTERS, catalogFilter } from "~/catalog-filters";
import { ISSUE_LABELS, type IssueKey } from "~/catalog-issues";
import BookCover from "~/components/book-cover";
import { DashboardTabs } from "~/components/dashboard-tabs";
import Layout from "~/components/layout";
import { primaryButton } from "~/components/ui";
import { getTabCounts } from "~/models/admin.server";
import { getFixQueue, listCatalog } from "~/models/catalog-admin.server";
import { isUserAdmin } from "~/models/user.server";
import { pageUrl } from "~/page-url";
import { seo } from "~/seo";
import { requireUserId } from "~/session.server";

// The admin's look at the catalog: every book Stacks has come across, on
// a shelf or in Open Library's searches, to find what's wrong and fix it

export const meta: MetaFunction = () =>
  seo({ title: "Catalog · Admin", noindex: true });

export const handle = {
  breadcrumb: () => <span>Admin Dashboard</span>,
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const userId = await requireUserId(request);
  if (!(await isUserAdmin(userId)))
    throw new Response("Forbidden", { status: 403 });
  const params = pageUrl(request).searchParams;
  const page = Math.max(1, Math.floor(Number(params.get("page"))) || 1);
  const fixes = await getFixQueue();
  const [catalog, tabCounts] = await Promise.all([
    listCatalog({
      query: params.get("q") ?? "",
      filter: catalogFilter(params.get("show")),
      page,
      queue: fixes.queue.map((book) => book.key),
    }),
    getTabCounts(),
  ]);
  return {
    ...catalog,
    tabCounts,
    fixes: {
      // The one to start on, and a few after it
      upNext: fixes.queue.slice(0, 7),
      needing: fixes.queue.length,
      healthy: fixes.healthy,
      fixedThisWeek: fixes.fixedThisWeek,
    },
  };
};

const muted = "text-stone-500 dark:text-stone-400";
const chip = (on: boolean) =>
  `whitespace-nowrap rounded-full px-3 py-1 text-sm transition-colors ${
    on
      ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900"
      : "text-stone-600 ring-1 ring-inset ring-stone-200 hover:bg-stone-50 dark:text-stone-300 dark:ring-stone-700 dark:hover:bg-stone-900"
  }`;

const number = (n: number) => n.toLocaleString("en-US");

export default function Catalog() {
  const { books, matching, pages, counts, tabCounts, fixes } =
    useLoaderData<typeof loader>();
  const [params] = useSearchParams();
  const navigation = useNavigation();
  const query = params.get("q") ?? "";
  const filter = catalogFilter(params.get("show"));
  const page = Math.max(1, Number(params.get("page")) || 1);
  const href = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === "") next.delete(key);
      else next.set(key, value);
    }
    const search = next.toString();
    return search ? `?${search}` : "?";
  };

  return (
    <Layout
      title="Catalog"
      header={<DashboardTabs current="catalog" counts={tabCounts} />}
    >
      <section aria-labelledby="catalog-heading">
        <h2
          id="catalog-heading"
          className="text-lg font-semibold text-stone-900 dark:text-stone-100"
        >
          Catalog
        </h2>
        <p className={`mt-1 text-sm ${muted}`}>
          {number(counts.total)} books Stacks has come across ·{" "}
          {number(counts.onShelves)} on shelves · {number(counts.edited)} fixed
          by hand · {number(counts.hidden)} hidden
          {counts.unmatched
            ? ` · ${number(counts.unmatched)} shelf ${counts.unmatched === 1 ? "copy" : "copies"} with no Open Library work`
            : ""}
        </p>

        <FixStrip {...fixes} />

        <Guide />

        <Form method="get" className="mt-4 flex gap-2" role="search">
          {filter !== "all" ? (
            <input type="hidden" name="show" value={filter} />
          ) : null}
          <label htmlFor="catalog-q" className="sr-only">
            Search the catalog
          </label>
          <input
            id="catalog-q"
            type="search"
            name="q"
            defaultValue={query}
            placeholder="Search by title, author or Open Library ID"
            className="min-w-0 flex-1 rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
          />
          <button
            type="submit"
            className="rounded-md px-3 py-1.5 text-sm font-medium ring-1 ring-inset ring-stone-300 text-stone-700 hover:bg-stone-50 dark:ring-stone-700 dark:text-stone-200 dark:hover:bg-stone-900"
          >
            Search
          </button>
        </Form>

        <nav
          aria-label="Show"
          className="mt-3 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]"
        >
          {CATALOG_FILTERS.map(([value, label]) => (
            <Link
              key={value}
              to={href({ show: value === "all" ? null : value, page: null })}
              aria-current={value === filter ? "page" : undefined}
              className={chip(value === filter)}
            >
              {label}
            </Link>
          ))}
        </nav>

        <p className={`mt-4 text-sm ${muted}`} aria-live="polite">
          {navigation.state === "loading"
            ? "Loading…"
            : `${number(matching)} ${matching === 1 ? "book" : "books"}${query ? ` matching “${query}”` : ""}, ${filter === "needs" ? "most worth fixing first" : "most editions first"}`}
        </p>

        {books.length ? (
          // Two columns from md, each row with its stats and flags under its
          // title, so they fit the narrower width
          <ul className="mt-2 grid grid-cols-1 md:grid-cols-2 md:gap-x-8">
            {books.map((book) => (
              <li
                key={book.key}
                className="flex min-w-0 items-start gap-3 border-b border-stone-100 py-3 dark:border-stone-800"
              >
                <BookCover
                  cover={
                    book.coverId
                      ? `https://covers.openlibrary.org/b/id/${book.coverId}-M.jpg`
                      : null
                  }
                  title={book.title}
                  author={book.author}
                  compact
                  className="aspect-[2/3] w-10 shrink-0 rounded-sm"
                />
                <div className="min-w-0 flex-1">
                  <Link
                    to={`/dashboard/catalog/${book.key.replace("/works/", "")}`}
                    className="block truncate font-medium text-stone-900 underline-offset-2 hover:underline dark:text-stone-100"
                  >
                    {book.title}
                  </Link>
                  <p className={`truncate text-sm ${muted}`}>
                    {[
                      book.author ?? "No author",
                      book.year,
                      book.editions
                        ? `${number(book.editions)} ${book.editions === 1 ? "edition" : "editions"}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1 text-xs">
                    {book.copies || book.wants ? (
                      <span className={`mr-1 ${muted}`}>
                        {[
                          book.copies ? `${book.copies} on shelves` : null,
                          book.wants ? `${book.wants} wanted` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    ) : null}
                    {book.issues.map((issue) => (
                      <Flag key={issue}>{ISSUE_LABELS[issue]}</Flag>
                    ))}
                    {book.coverId && !book.coverKept ? (
                      <Flag>Cover not kept</Flag>
                    ) : null}
                    {book.edited ? (
                      <Flag>{book.upstream ? "Fixed upstream" : "Fixed"}</Flag>
                    ) : null}
                    {book.hidden ? <Flag>Hidden</Flag> : null}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className={`mt-6 text-sm ${muted}`}>No books here.</p>
        )}

        {pages > 1 ? (
          <nav
            aria-label="Pages"
            className="mt-6 flex items-center justify-between text-sm"
          >
            {page > 1 ? (
              <Link
                to={href({ page: page === 2 ? null : String(page - 1) })}
                className="font-medium hover:underline"
              >
                ← Previous
              </Link>
            ) : (
              <span />
            )}
            <span className={muted}>
              Page {page} of {number(pages)}
            </span>
            {page < pages ? (
              <Link
                to={href({ page: String(page + 1) })}
                className="font-medium hover:underline"
              >
                Next →
              </Link>
            ) : (
              <span />
            )}
          </nav>
        ) : null}
      </section>
    </Layout>
  );
}

const olid = (key: string) => key.replace("/works/", "");
const coverOf = (coverId: number | null) =>
  coverId ? `https://covers.openlibrary.org/b/id/${coverId}-M.jpg` : null;

// Where things stand and what to fix next: how many books need a look, how
// many were put right this week, how complete the books people see are,
// then the one most worth fixing, big, and the few after it
function FixStrip({
  upNext,
  needing,
  healthy,
  fixedThisWeek,
}: {
  upNext: {
    key: string;
    title: string;
    author: string | null;
    coverId: number | null;
    copies: number;
    wants: number;
    editions: number | null;
    issues: IssueKey[];
  }[];
  needing: number;
  healthy: number;
  fixedThisWeek: number;
}) {
  const [first, ...then] = upNext;
  return (
    <div className="mt-5">
      {/* Where things stand, in a line, and how complete under it */}
      <p className="text-sm text-stone-700 dark:text-stone-300">
        <span className="font-semibold tabular-nums text-stone-900 dark:text-stone-100">
          {number(needing)}
        </span>{" "}
        {needing === 1 ? "needs" : "need"} a look ·{" "}
        <span className="font-semibold tabular-nums text-stone-900 dark:text-stone-100">
          {number(fixedThisWeek)}
        </span>{" "}
        fixed this week ·{" "}
        <span className="font-semibold tabular-nums text-stone-900 dark:text-stone-100">
          {healthy}%
        </span>{" "}
        of the books people see complete
      </p>
      <div
        className="mt-2 h-1 max-w-xs overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800"
        aria-hidden="true"
      >
        <div
          className="h-full rounded-full bg-forest-600 dark:bg-forest-400"
          style={{ width: `${healthy}%` }}
        />
      </div>

      {first ? (
        <section aria-labelledby="next-to-fix" className="mt-8">
          <h3
            id="next-to-fix"
            className="text-base font-semibold text-stone-900 dark:text-stone-100"
          >
            Next to fix
          </h3>
          <div className="mt-3 flex gap-4">
            <Link
              to={`/dashboard/catalog/${olid(first.key)}`}
              className="shrink-0"
            >
              <BookCover
                cover={coverOf(first.coverId)}
                title={first.title}
                author={first.author}
                className="aspect-[2/3] w-20 rounded sm:w-24"
              />
            </Link>
            <div className="min-w-0 flex-1">
              <p className="text-lg font-semibold leading-snug text-stone-900 dark:text-stone-50">
                {first.title}
              </p>
              <p className="text-sm text-stone-700 dark:text-stone-300">
                {first.author ?? "No author"}
              </p>
              <p className={`mt-1 text-sm ${muted}`}>{seenBy(first)}</p>
              <div className="mt-2 flex flex-wrap gap-1 text-xs">
                {first.issues.map((issue) => (
                  <Flag key={issue}>{ISSUE_LABELS[issue]}</Flag>
                ))}
              </div>
              <Link
                to={`/dashboard/catalog/${olid(first.key)}`}
                className={`mt-4 inline-block ${primaryButton("sm")}`}
              >
                Start fixing →
              </Link>
            </div>
          </div>
          {then.length ? (
            <>
              <p className={`mt-6 text-sm ${muted}`}>After that</p>
              <ul className="mt-2 flex gap-3 overflow-x-auto pb-1 [scrollbar-width:none]">
                {then.map((book) => (
                  <li key={book.key} className="w-20 shrink-0 sm:w-24">
                    <Link
                      to={`/dashboard/catalog/${olid(book.key)}`}
                      className="group block"
                      title={`${book.title}: ${book.issues.map((issue) => ISSUE_LABELS[issue]).join(", ")}`}
                    >
                      <BookCover
                        cover={coverOf(book.coverId)}
                        title={book.title}
                        author={book.author}
                        compact
                        className="aspect-[2/3] w-full rounded-sm transition-opacity group-hover:opacity-80"
                        stands
                      />
                      <span className="mt-1 block truncate text-xs text-stone-700 dark:text-stone-300">
                        {book.title}
                      </span>
                      <span className={`block text-xs ${muted}`}>
                        {book.issues.length}{" "}
                        {book.issues.length === 1 ? "thing" : "things"} to fix
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </section>
      ) : (
        <p className="mt-6 text-sm text-stone-700 dark:text-stone-300">
          Nothing needs a look: every book people see has what it needs.
        </p>
      )}
    </div>
  );
}

// Who'd see the fix
function seenBy(book: {
  copies: number;
  wants: number;
  editions: number | null;
}) {
  return [
    book.copies
      ? `On ${book.copies} ${book.copies === 1 ? "shelf" : "shelves"}`
      : null,
    book.wants
      ? `${book.wants} ${book.wants === 1 ? "wants" : "want"} it`
      : null,
    book.editions
      ? `${number(book.editions)} ${book.editions === 1 ? "edition" : "editions"}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

// How to work through the catalog, folded away once it's familiar
function Guide() {
  const step = "mt-3 first:mt-0";
  const name = "font-medium text-stone-900 dark:text-stone-100";
  return (
    <details className="mt-4 rounded-lg px-4 py-3 text-sm ring-1 ring-inset ring-stone-200 dark:ring-stone-800">
      <summary className="cursor-pointer font-medium text-stone-900 dark:text-stone-100">
        How to improve the catalog
      </summary>
      <div className="mt-3 text-stone-700 dark:text-stone-300">
        <p>
          The catalog is what Stacks knows about each book: the title, author,
          cover and subjects that search, suggestions and the instant results
          show. A fix here is seen by everyone from then on, books added from
          search afterwards take it, and with the box ticked so do the copies
          already on shelves.
        </p>
        <ol className="mt-3 list-decimal space-y-0 pl-5">
          <li className={step}>
            <span className={name}>Work through Up next.</span> It lists the
            books people actually see (on shelves, wanted, or widely read) with
            something wrong, the most worth fixing first. On each book, fix
            what&rsquo;s flagged and Save &amp; next; Looks fine as it is takes
            it off the list when the flag is wrong or there&rsquo;s nothing to
            be done; Junk: hide it for what isn&rsquo;t a real book; Skip for
            now to come back to it.
          </li>
          <li className={step}>
            <span className={name}>Wrong title or author.</span> Open the book,
            correct it under Fix the details and Save fix. Common problems:
            &ldquo;[by] Author&rdquo; or a translator stuck to the title, one
            edition&rsquo;s title standing in for the whole book, or a series
            name in place of the author. Use the title as it&rsquo;s printed on
            the usual English edition; leave out subtitles unless they&rsquo;re
            part of how people know it.
          </li>
          <li className={step}>
            <span className={name}>No cover.</span> Under Open Library&rsquo;s
            covers, pick the clearest front cover of an English edition. Skip
            scans of title pages, spines and covers with stickers. If there are
            none, Open Library has nothing yet: leave it, it shows a
            placeholder.
          </li>
          <li className={step}>
            <span className={name}>No subjects.</span> Add a few broad ones,
            separated by commas, the way a bookshop would shelve it:
            &ldquo;Fiction, Science Fiction&rdquo;, &ldquo;Biography,
            History&rdquo;. Three or four is plenty. For copies already on
            shelves, Look up copies&rsquo; missing details tries Open Library
            and Google Books again for their descriptions and subjects.
          </li>
          <li className={step}>
            <span className={name}>Junk.</span> Study guides, summaries, books
            about a book, workbooks and listings that aren&rsquo;t a real book:
            Junk: hide it. Hide only what nobody would want to add; a real book
            that happens to be obscure stays.
          </li>
          <li className={step}>
            <span className={name}>Cover not kept.</span> Nothing to do. Covers
            are saved to Stacks and backed up in the background every hour; the
            Books tab can start a run now.
          </li>
          <li className={step}>
            <span className={name}>Undoing.</span> A fixed book only takes its
            edition count from Open Library from then on. Let Open Library
            update it again hands it back, and the next search refreshes it.
            Fixed by hand and Hidden list everything changed, to check over.
          </li>
        </ol>
      </div>
    </details>
  );
}

function Flag({ children }: { children: React.ReactNode }) {
  return (
    <span className="whitespace-nowrap rounded-full px-2 py-0.5 text-stone-600 ring-1 ring-inset ring-stone-200 dark:text-stone-300 dark:ring-stone-700">
      {children}
    </span>
  );
}

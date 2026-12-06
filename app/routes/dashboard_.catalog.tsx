import { Form, Link, useLoaderData, useNavigation, useSearchParams } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";

import { CATALOG_FILTERS, catalogFilter } from "~/catalog-filters";
import BookCover from "~/components/book-cover";
import { DashboardTabs } from "~/components/dashboard-tabs";
import Layout from "~/components/layout";
import { listCatalog } from "~/models/catalog-admin.server";
import { isUserAdmin } from "~/models/user.server";
import { pageUrl } from "~/page-url";
import { seo } from "~/seo";
import { requireUserId } from "~/session.server";

// The admin's look at the catalog: every book Stacks has come across, on
// a shelf or in Open Library's searches, to find what's wrong and fix it

export const meta: MetaFunction = () => seo({ title: "Catalog · Admin", noindex: true });

export const handle = {
  breadcrumbs: () => [{ label: "Admin Dashboard", href: "/dashboard" }, { label: "Catalog" }],
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const userId = await requireUserId(request);
  if (!(await isUserAdmin(userId))) throw new Response("Forbidden", { status: 403 });
  const params = pageUrl(request).searchParams;
  const page = Math.max(1, Math.floor(Number(params.get("page"))) || 1);
  return listCatalog({ query: params.get("q") ?? "", filter: catalogFilter(params.get("show")), page });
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
  const { books, matching, pages, counts } = useLoaderData<typeof loader>();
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
    <Layout title="Catalog" header={<DashboardTabs current="catalog" />}>
      <section aria-labelledby="catalog-heading">
        <h2 id="catalog-heading" className="text-lg font-semibold text-stone-900 dark:text-stone-100">
          Catalog
        </h2>
        <p className={`mt-1 text-sm ${muted}`}>
          {number(counts.total)} books Stacks has come across · {number(counts.onShelves)} on shelves ·{" "}
          {number(counts.edited)} fixed by hand · {number(counts.hidden)} hidden
          {counts.unmatched
            ? ` · ${number(counts.unmatched)} shelf ${counts.unmatched === 1 ? "copy" : "copies"} with no Open Library work`
            : ""}
        </p>

        <Form method="get" className="mt-4 flex gap-2" role="search">
          {filter !== "all" ? <input type="hidden" name="show" value={filter} /> : null}
          <label htmlFor="catalog-q" className="sr-only">
            Search the catalog
          </label>
          <input
            id="catalog-q"
            type="search"
            name="q"
            defaultValue={query}
            placeholder="Title, author or /works/OL…W"
            className="min-w-0 flex-1 rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
          />
          <button
            type="submit"
            className="rounded-md px-3 py-1.5 text-sm font-medium ring-1 ring-inset ring-stone-300 text-stone-700 hover:bg-stone-50 dark:ring-stone-700 dark:text-stone-200 dark:hover:bg-stone-900"
          >
            Search
          </button>
        </Form>

        <nav aria-label="Show" className="mt-3 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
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
            : `${number(matching)} ${matching === 1 ? "book" : "books"}${query ? ` matching “${query}”` : ""}, most editions first`}
        </p>

        {books.length ? (
          <ul className="mt-2 divide-y divide-stone-100 dark:divide-stone-800">
            {books.map((book) => (
              <li key={book.key} className="flex items-center gap-3 py-2.5">
                <BookCover
                  cover={book.coverId ? `https://covers.openlibrary.org/b/id/${book.coverId}-M.jpg` : null}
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
                    {[book.author ?? "No author", book.year, book.editions ? `${number(book.editions)} editions` : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <div className={`hidden shrink-0 text-right text-sm sm:block ${muted}`}>
                  {book.copies ? `${book.copies} on shelves` : null}
                  {book.copies && book.wants ? " · " : null}
                  {book.wants ? `${book.wants} wanted` : null}
                </div>
                <div className="flex shrink-0 flex-wrap justify-end gap-1 text-xs sm:w-44">
                  {!book.coverId ? <Flag>No cover</Flag> : !book.coverKept ? <Flag>Cover not kept</Flag> : null}
                  {!book.subjects ? <Flag>No subjects</Flag> : null}
                  {book.edited ? <Flag>Fixed</Flag> : null}
                  {book.hidden ? <Flag>Hidden</Flag> : null}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className={`mt-6 text-sm ${muted}`}>No books here.</p>
        )}

        {pages > 1 ? (
          <nav aria-label="Pages" className="mt-6 flex items-center justify-between text-sm">
            {page > 1 ? (
              <Link to={href({ page: page === 2 ? null : String(page - 1) })} className="font-medium hover:underline">
                ← Previous
              </Link>
            ) : (
              <span />
            )}
            <span className={muted}>
              Page {page} of {number(pages)}
            </span>
            {page < pages ? (
              <Link to={href({ page: String(page + 1) })} className="font-medium hover:underline">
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

function Flag({ children }: { children: React.ReactNode }) {
  return (
    <span className="whitespace-nowrap rounded-full px-2 py-0.5 text-stone-600 ring-1 ring-inset ring-stone-200 dark:text-stone-300 dark:ring-stone-700">
      {children}
    </span>
  );
}

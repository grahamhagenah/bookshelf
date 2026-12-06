import { Suspense } from "react";
import {
  Await,
  data,
  Form,
  Link,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
} from "react-router";
import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
  MetaFunction,
} from "react-router";

import { catalogIssues, ISSUE_LABELS, type IssueKey } from "~/catalog-issues";
import BookCover from "~/components/book-cover";
import { DashboardTabs } from "~/components/dashboard-tabs";
import Layout from "~/components/layout";
import { primaryButton } from "~/components/ui";
import { useTimeZone } from "~/components/use-time-zone";
import { importCover } from "~/covers.server";
import { formatDate } from "~/dates";
import { getTabCounts } from "~/models/admin.server";
import {
  fixCatalogBook,
  getCatalogBook,
  applyFixToCopies,
  hideCatalogBook,
  nextInQueue,
  reviewCatalogBook,
  readCoverField,
  type CoverField,
  openLibraryCoverFor,
  pickCatalogCover,
  refillCopies,
  undoCatalogFix,
  workKey,
} from "~/models/catalog-admin.server";
import { findCovers } from "~/models/openlibrary.server";
import {
  removeWorkCover,
  shareWorkCover,
  workCover,
} from "~/models/shared-cover.server";
import { isUserAdmin } from "~/models/user.server";
import { pageUrl } from "~/page-url";
import { seo } from "~/seo";
import { requireUserId } from "~/session.server";

// One book in the catalog: what Stacks knows about it, the copies on
// shelves, and fixing it by hand

export const meta: MetaFunction<typeof loader> = ({ loaderData }) =>
  seo({
    title: `${loaderData?.book.title ?? "Book"} · Catalog · Admin`,
    noindex: true,
  });

export const handle = {
  breadcrumb: () => <span>Admin Dashboard</span>,
};

async function requireAdmin(request: Request) {
  const userId = await requireUserId(request);
  if (!(await isUserAdmin(userId)))
    throw new Response("Forbidden", { status: 403 });
  return userId;
}

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  await requireAdmin(request);
  const key = workKey(params.olid);
  const [found, tabCounts] = await Promise.all([
    key ? getCatalogBook(key) : null,
    getTabCounts(),
  ]);
  if (!found) throw new Response("Not Found", { status: 404 });
  // Open Library's other covers for the work, streamed in: it can be slow
  const covers = findCovers({
    title: found.book.title,
    author: found.book.author ?? "",
    openLibraryKey: found.book.key,
  })
    .then((list) => list.map((cover) => cover.id))
    .catch(() => null);
  const [linkedCover, next] = await Promise.all([
    workCover(found.book.key),
    nextInQueue(found.book.key),
  ]);
  const { book } = found;
  return {
    ...found,
    covers,
    tabCounts,
    linkedCover,
    issues: book.reviewedAt
      ? []
      : catalogIssues({
          title: book.title,
          author: book.author,
          coverId: book.coverId,
          subjects: book.subjects,
          year: book.year,
          edited: Boolean(book.editedAt),
          linkedCover: Boolean(linkedCover),
        }),
    // The next book that needs a look, for Skip and the buttons that move on
    next: next ? olidOf(next) : null,
    // What was just done to the book before this one, when moving on
    done: doneMessage(pageUrl(request).searchParams),
  };
};

const olidOf = (key: string) => key.replace("/works/", "");

// Puts right what's asked and moves on to the next book that needs a look,
// saying what was done; back to the catalog when there's none
async function onToNext(key: string, done: string, copies?: number) {
  const next = await nextInQueue(key);
  const search = new URLSearchParams({
    done,
    ...(copies === undefined ? {} : { copies: String(copies) }),
  });
  return redirect(
    next
      ? `/dashboard/catalog/${olidOf(next)}?${search}`
      : `/dashboard/catalog?${search}`,
  );
}

function doneMessage(params: URLSearchParams) {
  const copies = Number(params.get("copies"));
  const updated = params.has("copies")
    ? `, and ${copies} ${copies === 1 ? "copy" : "copies"} on shelves updated`
    : "";
  switch (params.get("done")) {
    case "saved":
      return `Saved${updated}. Here's the next one.`;
    case "fine":
      return "Marked as looking fine. Here's the next one.";
    case "hidden":
      return "Hidden from search. Here's the next one.";
    default:
      return null;
  }
}

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const userId = await requireAdmin(request);
  const key = workKey(params.olid);
  if (!key) throw new Response("Not Found", { status: 404 });
  const form = await request.formData();
  const intent = form.get("intent");
  if (intent === "fix") {
    // The cover first, as a link has to be fetched and can fail, and then
    // nothing is saved
    const field = String(form.get("cover") ?? "").trim();
    const linked = await workCover(key);
    const cover: CoverField =
      linked && field === linked
        ? { kind: "openLibrary", url: linked }
        : readCoverField(field);
    let linkTo: string | null = null;
    if (cover.kind === "bad") return data({ message: coverHelp, error: true });
    if (cover.kind === "link") {
      // Fetched once and kept here, like a cover pasted on a book's page
      linkTo = await importCover(cover.url);
      if (!linkTo)
        return data({
          message: `That cover couldn't be fetched. ${coverHelp}`,
          error: true,
        });
    }
    if (cover.kind === "openLibrary") linkTo = cover.url;

    const coverId =
      cover.kind === "id" ? cover.id : cover.kind === "none" ? null : undefined;
    const { error } = await fixCatalogBook(key, form, coverId);
    if (error) return data({ message: error, error: true });
    if (linkTo) {
      if (linkTo !== linked) await shareWorkCover(key, linkTo, userId);
    } else {
      // An Open Library cover ID, or none: no linked cover in its way
      await removeWorkCover(key, await openLibraryCoverFor(key));
    }

    const count =
      form.get("copies") === "on" ? await applyFixToCopies(key) : undefined;
    if (form.get("then") === "next") return onToNext(key, "saved", count);
    if (count === undefined)
      return data({
        message: "Saved. Search shows the fix from now on.",
        error: false,
      });
    return data({
      message: `Saved, and ${count} ${count === 1 ? "copy" : "copies"} on shelves updated.`,
      error: false,
    });
  }
  if (intent === "pickCover") {
    const coverId = Number(form.get("coverId"));
    if (Number.isInteger(coverId) && coverId > 0) {
      await pickCatalogCover(key, coverId);
      // Picking one of Open Library's means using it, not a linked one
      await removeWorkCover(key, await openLibraryCoverFor(key));
    }
    return data({ message: "Cover picked.", error: false });
  }
  if (intent === "undo") {
    await undoCatalogFix(key);
    return data({
      message: "Open Library's searches will update this book again.",
      error: false,
    });
  }
  if (intent === "review") {
    await reviewCatalogBook(key);
    return onToNext(key, "fine");
  }
  if (intent === "hide" || intent === "unhide") {
    await hideCatalogBook(key, intent === "hide");
    if (intent === "hide" && form.get("then") === "next")
      return onToNext(key, "hidden");
    return data({
      message: intent === "hide" ? "Hidden from search." : "Back in search.",
      error: false,
    });
  }
  if (intent === "refill") {
    const count = await refillCopies(key);
    return data({
      message: count
        ? `Looking up ${count} ${count === 1 ? "copy" : "copies"} again, in the background. Reload in a minute.`
        : "Every copy already has a description and subjects.",
      error: false,
    });
  }
  return data({ message: "Unknown action.", error: true }, { status: 400 });
};

const coverHelp =
  "For the cover, give an Open Library cover ID, or a link to the image itself (https) from Open Library, Amazon, Goodreads, Google Books, Bookshop.org, Wikipedia or the Internet Archive, under 5 MB. An Open Library edition's page works too.";

const muted = "text-stone-500 dark:text-stone-400";
const heading = "text-sm font-semibold text-stone-500 dark:text-stone-400";
const button =
  "rounded-md px-2.5 py-1 text-sm font-medium ring-1 ring-inset ring-stone-300 dark:ring-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-900 disabled:opacity-50 transition-colors";
const field =
  "mt-1 block w-full rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100";
const coverUrl = (id: number, size: "M" | "L" = "M") =>
  `https://covers.openlibrary.org/b/id/${id}-${size}.jpg`;

function keptLine(
  cover: { size: string; kept: boolean; backedUp: boolean | null }[],
) {
  if (cover.length === 0) return "No cover.";
  return cover
    .map(
      ({ size, kept, backedUp }) =>
        `${size === "M" ? "Medium" : "Large"}: ${kept ? "kept on Stacks" : "not kept yet"}${
          backedUp === null
            ? ""
            : backedUp
              ? ", backed up"
              : ", not backed up yet"
        }`,
    )
    .join(" · ");
}

export default function CatalogBook() {
  const timeZone = useTimeZone();
  const {
    book,
    cover,
    wants,
    copies,
    covers,
    tabCounts,
    linkedCover,
    issues,
    next,
    done,
  } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";
  const olid = book.key.replace("/works/", "");

  return (
    <Layout
      title={book.title}
      header={<DashboardTabs current="catalog" counts={tabCounts} />}
    >
      <Link
        to="/dashboard/catalog"
        className={`text-sm hover:text-stone-900 dark:hover:text-stone-100 ${muted}`}
      >
        ← Catalog
      </Link>

      <div className="mt-4 flex gap-5">
        <BookCover
          cover={
            linkedCover ?? (book.coverId ? coverUrl(book.coverId, "L") : null)
          }
          size="L"
          title={book.title}
          author={book.author}
          className="aspect-[2/3] w-28 shrink-0 rounded sm:w-36"
        />
        <div className="min-w-0">
          <h2 className="text-xl font-semibold text-stone-900 dark:text-stone-50">
            {book.title}
          </h2>
          <p className="mt-0.5 text-stone-700 dark:text-stone-300">
            {book.author ?? "No author"}
          </p>
          <p className={`mt-2 text-sm ${muted}`}>
            {[
              book.year,
              book.pages ? `${book.pages} pages` : null,
              book.editions
                ? `${book.editions.toLocaleString("en-US")} ${book.editions === 1 ? "edition" : "editions"}`
                : null,
              `${copies.length} on shelves`,
              `${wants} wanted`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <p className={`mt-1 text-sm ${muted}`}>
            {linkedCover
              ? "A cover from a link, kept on Stacks."
              : keptLine(cover)}
          </p>
          <p className={`mt-1 text-sm ${muted}`}>
            {book.editedAt
              ? `Fixed by hand ${formatDate(book.editedAt, { month: "short", day: "numeric", year: "numeric" }, timeZone)}: Open Library's searches only update its edition count.`
              : "As Open Library's searches last gave it."}
            {book.hidden ? " Hidden from search." : ""}
          </p>
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <Link
              to={`/works/${olid}`}
              className="underline underline-offset-2"
            >
              Stacks page
            </Link>
            <a
              href={`https://openlibrary.org${book.key}`}
              className="underline underline-offset-2"
              rel="noreferrer"
              target="_blank"
            >
              Open Library
            </a>
          </p>
        </div>
      </div>

      {done && !result ? (
        <p
          role="status"
          className="mt-4 rounded-md px-3 py-2 text-sm text-stone-700 ring-1 ring-inset ring-stone-200 dark:text-stone-200 dark:ring-stone-700"
        >
          {done}
        </p>
      ) : null}

      <NeedsALook
        issues={issues}
        next={next}
        busy={busy}
        hidden={book.hidden}
      />

      {result ? (
        <p
          role="status"
          className={`mt-4 rounded-md px-3 py-2 text-sm ring-1 ring-inset ${
            result.error
              ? "text-danger-700 ring-danger-200 dark:text-danger-400 dark:ring-danger-900"
              : "text-stone-700 ring-stone-200 dark:text-stone-200 dark:ring-stone-700"
          }`}
        >
          {result.message}
        </p>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2">
        {/* Hiding is Junk: hide it, above */}
        {book.hidden ? (
          <Form method="post">
            <input type="hidden" name="intent" value="unhide" />
            <button type="submit" disabled={busy} className={button}>
              Show in search again
            </button>
          </Form>
        ) : null}
        {book.editedAt ? (
          <Form method="post">
            <input type="hidden" name="intent" value="undo" />
            <button type="submit" disabled={busy} className={button}>
              Let Open Library update it again
            </button>
          </Form>
        ) : null}
        {copies.length ? (
          <Form method="post">
            <input type="hidden" name="intent" value="refill" />
            <button type="submit" disabled={busy} className={button}>
              Look up copies&rsquo; missing details
            </button>
          </Form>
        ) : null}
      </div>

      <section aria-labelledby="fix-heading" className="mt-8">
        <h3 id="fix-heading" className={heading}>
          Fix the details
        </h3>
        <p className={`mt-1 text-sm ${muted}`}>
          What search and suggestions show for this book, and what books added
          from search take from now on, and, if you tick the box, the copies
          already on shelves (their owners&rsquo; own covers stay). Use the
          title as printed on the usual English edition, without &ldquo;[by]
          Author&rdquo; or a translator.
        </p>
        <Form
          method="post"
          className="mt-3 grid gap-3 sm:grid-cols-2"
          key={`${book.key}-${String(book.editedAt)}`}
        >
          <input type="hidden" name="intent" value="fix" />
          <label className="text-sm text-stone-700 dark:text-stone-300 sm:col-span-2">
            Title
            <input
              name="title"
              required
              defaultValue={book.title}
              className={field}
            />
          </label>
          <label className="text-sm text-stone-700 dark:text-stone-300">
            Author
            <input
              name="author"
              defaultValue={book.author ?? ""}
              className={field}
            />
          </label>
          <label className="text-sm text-stone-700 dark:text-stone-300">
            Publisher
            <input
              name="publisher"
              defaultValue={book.publisher ?? ""}
              className={field}
            />
          </label>
          <label className="text-sm text-stone-700 dark:text-stone-300">
            First published
            <input
              name="year"
              inputMode="numeric"
              defaultValue={book.year ?? ""}
              className={field}
            />
          </label>
          <label className="text-sm text-stone-700 dark:text-stone-300">
            Pages
            <input
              name="pages"
              inputMode="numeric"
              defaultValue={book.pages ?? ""}
              className={field}
            />
          </label>
          <label className="text-sm text-stone-700 dark:text-stone-300 sm:col-span-2">
            Subjects, separated by commas: a few broad ones, like
            &ldquo;Fiction, Science Fiction&rdquo;
            <input
              name="subjects"
              defaultValue={book.subjects ?? ""}
              className={field}
            />
          </label>
          <label className="text-sm text-stone-700 dark:text-stone-300 sm:col-span-2">
            Cover: an Open Library cover ID, or a link to the cover image
            (right-click it, Copy Image Address) from Open Library, Amazon,
            Goodreads, Google Books, Bookshop.org, Wikipedia or the Internet
            Archive
            <input
              name="cover"
              defaultValue={linkedCover ?? book.coverId ?? ""}
              placeholder="12345678 or https://"
              className={field}
            />
          </label>
          <div className="flex flex-wrap items-end gap-x-4 gap-y-2 sm:col-span-2">
            <label className="flex items-center gap-2 text-sm text-stone-700 dark:text-stone-300">
              <input
                type="checkbox"
                name="copies"
                defaultChecked
                className="accent-forest-600"
              />
              Also update the {copies.length}{" "}
              {copies.length === 1 ? "copy" : "copies"} on shelves
            </label>
            <button type="submit" disabled={busy} className={button}>
              {navigation.formData?.get("intent") === "fix" &&
              !navigation.formData?.get("then")
                ? "Saving…"
                : "Save fix"}
            </button>
            {next ? (
              <button
                type="submit"
                name="then"
                value="next"
                disabled={busy}
                className={primaryButton("sm")}
              >
                {navigation.formData?.get("then") === "next"
                  ? "Saving…"
                  : "Save & next →"}
              </button>
            ) : null}
          </div>
        </Form>
      </section>

      <section aria-labelledby="covers-heading" className="mt-8">
        <h3 id="covers-heading" className={heading}>
          Open Library&rsquo;s covers for it
        </h3>
        <p className={`mt-1 text-sm ${muted}`}>
          Pick the clearest front cover of an English edition, not a title page
          or a spine.
        </p>
        <Suspense
          fallback={
            <p className={`mt-2 text-sm ${muted}`}>Asking Open Library…</p>
          }
        >
          <Await resolve={covers}>
            {(ids) =>
              ids === null ? (
                <p className={`mt-2 text-sm ${muted}`}>
                  Open Library didn&rsquo;t answer. Reload to try again.
                </p>
              ) : ids.length === 0 ? (
                <p className={`mt-2 text-sm ${muted}`}>
                  Open Library has no covers for it.
                </p>
              ) : (
                <ul className="mt-3 grid grid-cols-4 gap-3 sm:grid-cols-6 lg:grid-cols-9">
                  {ids.map((id) => (
                    <li key={id}>
                      <Form method="post">
                        <input type="hidden" name="intent" value="pickCover" />
                        <input type="hidden" name="coverId" value={id} />
                        <button
                          type="submit"
                          disabled={
                            busy || (!linkedCover && id === book.coverId)
                          }
                          aria-label={
                            !linkedCover && id === book.coverId
                              ? `Cover ${id}, the one shown`
                              : `Use cover ${id}`
                          }
                          className={`block w-full overflow-hidden rounded ${
                            !linkedCover && id === book.coverId
                              ? "ring-2 ring-stone-900 dark:ring-stone-100"
                              : "hover:opacity-80"
                          }`}
                        >
                          <BookCover
                            cover={coverUrl(id)}
                            title={book.title}
                            author={book.author}
                            compact
                            className="aspect-[2/3] w-full"
                          />
                        </button>
                      </Form>
                    </li>
                  ))}
                </ul>
              )
            }
          </Await>
        </Suspense>
      </section>

      <section aria-labelledby="copies-heading" className="mt-8">
        <h3 id="copies-heading" className={heading}>
          On shelves
        </h3>
        {copies.length ? (
          <ul className="mt-2 divide-y divide-stone-100 text-sm dark:divide-stone-800">
            {copies.map((copy) => (
              <li key={copy.id} className="flex items-center gap-3 py-2">
                <BookCover
                  cover={copy.cover}
                  title={copy.title}
                  author={copy.author}
                  compact
                  className="aspect-[2/3] w-8 shrink-0 rounded-sm"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-stone-900 dark:text-stone-100">
                    {copy.title}
                    <span className={muted}> · {copy.author}</span>
                  </p>
                  <p className={`truncate ${muted}`}>
                    <Link
                      to={`/dashboard/users/${copy.userId}`}
                      className="underline-offset-2 hover:underline"
                    >
                      {copy.owner}
                    </Link>
                    {copy.demo ? " (demo)" : ""}
                    {copy.isbn ? ` · ISBN ${copy.isbn}` : ""}
                  </p>
                </div>
                <span className={`shrink-0 text-right ${muted}`}>
                  {[
                    !copy.cover && "no cover",
                    !copy.description && "no description",
                    !copy.subjects && "no subjects",
                  ]
                    .filter(Boolean)
                    .join(", ") || "complete"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className={`mt-2 text-sm ${muted}`}>
            Not on anyone&rsquo;s shelf yet.
          </p>
        )}
      </section>
    </Layout>
  );
}

// What looks wrong with the book, and the ways on from it: it's fine as it
// is, it's junk, or come back to it later
function NeedsALook({
  issues,
  next,
  busy,
  hidden,
}: {
  issues: IssueKey[];
  next: string | null;
  busy: boolean;
  hidden: boolean;
}) {
  return (
    <div className="mt-4 rounded-xl p-4 ring-1 ring-inset ring-stone-200 dark:ring-stone-800">
      {issues.length ? (
        <>
          <p className="text-sm font-medium text-stone-900 dark:text-stone-100">
            {issues.length} {issues.length === 1 ? "thing" : "things"} to fix
          </p>
          <ul className="mt-2 flex flex-wrap gap-1.5 text-xs">
            {issues.map((issue) => (
              <li
                key={issue}
                className="rounded-full px-2 py-0.5 text-stone-700 ring-1 ring-inset ring-stone-300 dark:text-stone-200 dark:ring-stone-600"
              >
                {ISSUE_LABELS[issue]}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-sm text-stone-700 dark:text-stone-300">
          Nothing looks wrong with this one.
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {issues.length ? (
          <Form method="post">
            <input type="hidden" name="intent" value="review" />
            <button type="submit" disabled={busy} className={button}>
              Looks fine as it is
            </button>
          </Form>
        ) : null}
        {hidden ? null : (
          <Form method="post">
            <input type="hidden" name="intent" value="hide" />
            <input type="hidden" name="then" value="next" />
            <button type="submit" disabled={busy} className={button}>
              Junk: hide it
            </button>
          </Form>
        )}
        {next ? (
          <Link
            to={`/dashboard/catalog/${next}`}
            className={`ml-auto text-sm hover:text-stone-900 dark:hover:text-stone-100 ${muted}`}
          >
            Skip for now →
          </Link>
        ) : null}
      </div>
    </div>
  );
}

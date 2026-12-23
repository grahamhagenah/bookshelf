import { Fragment, Suspense, useEffect, useRef, useState } from "react";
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
import {
  primaryButton,
  quietButton,
  sectionHeading,
  textField,
} from "~/components/ui";
import { useTimeZone } from "~/components/use-time-zone";
import { importCover } from "~/covers.server";
import { formatDate } from "~/dates";
import { getTabCounts } from "~/models/admin.server";
import {
  fixCatalogBook,
  getCatalogBook,
  applyFixToCopies,
  hideCatalogBook,
  markUpstream,
  nextInQueue,
  reviewCatalogBook,
  readCoverField,
  type CoverField,
  openLibraryCoverFor,
  refillCopies,
  undoCatalogFix,
  workKey,
} from "~/models/catalog-admin.server";
import {
  suggestFix,
  type CatalogSuggestion,
  type DetailField,
} from "~/models/catalog-suggestion.server";
import { findCovers } from "~/models/openlibrary.server";
import {
  removeWorkCover,
  shareWorkCover,
  workCover,
} from "~/models/shared-cover.server";
import { openLibraryVersion } from "~/models/upstream.server";
import { isUserAdmin } from "~/models/user.server";
import { pageUrl } from "~/page-url";
import { seo } from "~/seo";
import { requireUserId } from "~/session.server";
import {
  openLibraryEditUrl,
  openLibraryUrl,
  upstreamDiff,
  type UpstreamChange,
} from "~/upstream";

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
  // What could put it right, streamed in too: other listings of the same
  // book and Google Books, by its copies' ISBNs where they have one
  const isbns = [
    ...new Set(found.copies.map((copy) => copy.isbn).filter((isbn) => isbn !== null)),
  ];
  const suggestion = suggestFix(found.book, isbns).catch(() => null);
  // A hand fix set against Open Library's own version, to make there too
  const upstream = found.book.editedAt
    ? openLibraryVersion(found.book.key)
        .then((theirs) =>
          theirs
            ? {
                changes: upstreamDiff(found.book, theirs),
                hasCover: theirs.coverId !== null,
              }
            : null,
        )
        .catch(() => null)
    : null;
  const [linkedCover, next] = await Promise.all([
    workCover(found.book.key),
    nextInQueue(found.book.key),
  ]);
  const { book } = found;
  return {
    ...found,
    covers,
    suggestion,
    // Goodreads goes straight to the book for an ISBN
    goodreadsUrl: `https://www.goodreads.com/search?${new URLSearchParams({
      q: isbns[0] ?? `${book.title} ${book.author ?? ""}`.replace(/\s+/g, " ").trim(),
    })}`,
    upstream,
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
  if (intent === "upstream" || intent === "notUpstream") {
    await markUpstream(key, intent === "upstream");
    return data({
      message:
        intent === "upstream"
          ? "Marked as fixed on Open Library too. Thank you."
          : "No longer marked as fixed on Open Library.",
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
// The same field labels and hints as a shelf book's Edit
const labelClass =
  "block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1.5";
const hint = "mt-1.5 text-xs text-stone-500 dark:text-stone-400";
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
    suggestion,
    goodreadsUrl,
    upstream,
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
  const mainCover =
    linkedCover ?? (book.coverId ? coverUrl(book.coverId, "L") : null);
  // Open Library's other covers wait for this one: all of them at once
  // held the one that matters up behind a slow, rate-limited server.
  // Three seconds at most, so a stuck cover doesn't hold them for good.
  const [settledFor, setSettledFor] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setSettledFor(book.key), 3000);
    return () => clearTimeout(timer);
  }, [book.key]);
  const othersReady = !mainCover || settledFor === book.key;

  // Laid out as a book's own Edit on a shelf: the cover and facts down the
  // side, the form beside them, and the rarer actions as rows under it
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

      <div className="mt-6 flex flex-col gap-6 md:flex-row md:gap-12 lg:gap-16">
        <aside className="flex-shrink-0 space-y-4 md:w-[200px] md:self-start lg:w-[240px]">
          <BookCover
            key={mainCover ?? "none"}
            cover={mainCover}
            priority
            onSettled={() => setSettledFor(book.key)}
            size="L"
            title={book.title}
            author={book.author}
            shape
            className="w-[120px] shadow-sm md:w-full"
          />
          <div className={`space-y-1 text-sm ${muted}`}>
            <p>
              {[
                book.editions
                  ? `${book.editions.toLocaleString("en-US")} ${book.editions === 1 ? "edition" : "editions"}`
                  : null,
                `${copies.length} on shelves`,
                `${wants} wanted`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <p>
              {linkedCover
                ? "A cover from a link, kept on Stacks."
                : keptLine(cover)}
            </p>
            <p>
              {book.editedAt
                ? `Fixed by hand ${formatDate(book.editedAt, { month: "short", day: "numeric", year: "numeric" }, timeZone)}.`
                : "As Open Library's searches last gave it."}
              {book.hidden ? " Hidden from search." : ""}
            </p>
            <p className="flex flex-wrap gap-x-4 gap-y-1 pt-1">
              <Link
                to={`/works/${olid}`}
                className="underline underline-offset-2 hover:text-stone-800 dark:hover:text-stone-200"
              >
                Stacks page
              </Link>
              <a
                href={`https://openlibrary.org${book.key}`}
                className="underline underline-offset-2 hover:text-stone-800 dark:hover:text-stone-200"
                rel="noreferrer"
                target="_blank"
              >
                Open Library
              </a>
            </p>
          </div>
        </aside>

        <section className="min-w-0 flex-1">
          {done && !result ? <Status>{done}</Status> : null}
          {result ? (
            <Status error={result.error}>{result.message}</Status>
          ) : null}

          <NeedsALook
            issues={issues}
            next={next}
            busy={busy}
            hidden={book.hidden}
          />

          <h2 className="mt-8 text-xl font-semibold text-stone-900 dark:text-stone-100">
            Edit book
          </h2>
          <p className={`mt-1 mb-6 text-sm ${muted}`}>
            What search shows, and what books added from search take from now
            on. Use the title as printed on the usual English edition.
          </p>
          <FixForm
            key={`${book.key}-${String(book.editedAt)}`}
            book={book}
            linkedCover={linkedCover}
            covers={covers}
            suggestion={suggestion}
            goodreadsUrl={goodreadsUrl}
            othersReady={othersReady}
            copies={copies.length}
            next={next}
          />

          {upstream ? (
            <Upstream
              bookKey={book.key}
              upstream={upstream}
              upstreamAt={book.upstreamAt}
              linkedCover={linkedCover}
              busy={busy}
            />
          ) : null}

          {/* Kept outside the edit form: forms can't nest */}
          <div className="mt-10 space-y-5 border-t border-stone-100 pt-6 dark:border-stone-800">
            {book.hidden ? (
              <SettingRow
                title="Hidden from search"
                body="People can't find it, and books added from search don't use it."
                intent="unhide"
                label="Show it again"
                busy={busy}
              />
            ) : null}
            {book.editedAt ? (
              <SettingRow
                title="Fixed by hand"
                body="Open Library's searches only update its edition count until you let them."
                intent="undo"
                label="Let Open Library update it"
                busy={busy}
              />
            ) : null}
            {copies.length ? (
              <SettingRow
                title="Copies on shelves"
                body="Fill in the covers, descriptions and subjects their copies are missing."
                intent="refill"
                label="Look them up"
                busy={busy}
              />
            ) : null}
          </div>

          <section aria-labelledby="copies-heading" className="mt-10">
            <h3 id="copies-heading" className={sectionHeading}>
              On shelves
            </h3>
            {copies.length ? (
              <ul className="mt-2 divide-y divide-stone-100 text-sm dark:divide-stone-800">
                {copies.map((copy) => (
                  <li key={copy.id} className="flex items-center gap-3 py-2">
                    <BookCover
                      // Afresh when a save gives it a cover
                      key={copy.cover}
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
        </section>
      </div>
    </Layout>
  );
}

function Status({
  error = false,
  children,
}: {
  error?: boolean;
  children: React.ReactNode;
}) {
  return (
    <p
      role="status"
      className={`mb-4 rounded-md px-3 py-2 text-sm ring-1 ring-inset ${
        error
          ? "text-danger-700 ring-danger-200 dark:text-danger-400 dark:ring-danger-900"
          : "text-stone-700 ring-stone-200 dark:text-stone-200 dark:ring-stone-700"
      }`}
    >
      {children}
    </p>
  );
}

// One of the rarer things to do with the book, as the rows under a shelf
// book's Edit: what it is on the left, its button on the right
function SettingRow({
  title,
  body,
  intent,
  label,
  busy,
}: {
  title: string;
  body: string;
  intent: string;
  label: string;
  busy: boolean;
}) {
  return (
    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
      <div className="text-sm">
        <p className="font-medium text-stone-800 dark:text-stone-200">
          {title}
        </p>
        <p className={muted}>{body}</p>
      </div>
      <Form method="post" className="flex-shrink-0">
        <input type="hidden" name="intent" value={intent} />
        <button type="submit" disabled={busy} className={quietButton("lg")}>
          {label}
        </button>
      </Form>
    </div>
  );
}

type Data = ReturnType<typeof useLoaderData<typeof loader>>;

// The fields, as on a shelf book's Edit, with Open Library's covers under
// the cover field: picking one fills it in, and Save keeps it
function FixForm({
  book,
  linkedCover,
  covers,
  suggestion,
  goodreadsUrl,
  othersReady,
  copies,
  next,
}: {
  book: Data["book"];
  linkedCover: Data["linkedCover"];
  covers: Data["covers"];
  suggestion: Data["suggestion"];
  goodreadsUrl: string;
  // Whether the page's own cover is in, so these can start
  othersReady: boolean;
  copies: number;
  next: string | null;
}) {
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";
  const saving = navigation.formData?.get("intent") === "fix";
  const [coverField, setCoverField] = useState(
    String(linkedCover ?? book.coverId ?? ""),
  );
  const form = useRef<HTMLFormElement>(null);
  // Puts a suggestion in its field, to look over before saving
  const fill = (field: DetailField, value: string) => {
    const input = form.current?.elements.namedItem(field);
    if (input instanceof HTMLInputElement) input.value = value;
  };
  return (
    <Form method="post" ref={form} className="space-y-5">
      <input type="hidden" name="intent" value="fix" />
      <Suspense
        fallback={
          <SuggestionBox>
            <p className={`text-sm ${muted}`}>Looking for better details…</p>
          </SuggestionBox>
        }
      >
        <Await resolve={suggestion}>
          {(found) => (
            <Suggestions
              suggestion={found}
              book={book}
              coverField={coverField}
              onCover={setCoverField}
              onFill={fill}
            />
          )}
        </Await>
      </Suspense>
      <div>
        <label htmlFor="title" className={labelClass}>
          Title
        </label>
        <input
          id="title"
          name="title"
          required
          defaultValue={book.title}
          className={textField}
        />
      </div>
      <div>
        <label htmlFor="author" className={labelClass}>
          Author
        </label>
        <input
          id="author"
          name="author"
          defaultValue={book.author ?? ""}
          className={textField}
        />
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-[1fr_1fr_2fr]">
        <div>
          <label htmlFor="year" className={labelClass}>
            Year
          </label>
          <input
            id="year"
            name="year"
            inputMode="numeric"
            placeholder="1984"
            defaultValue={book.year ?? ""}
            className={textField}
          />
        </div>
        <div>
          <label htmlFor="pages" className={labelClass}>
            Pages
          </label>
          <input
            id="pages"
            name="pages"
            inputMode="numeric"
            defaultValue={book.pages ?? ""}
            className={textField}
          />
        </div>
        <div className="col-span-2 sm:col-span-1">
          <label htmlFor="publisher" className={labelClass}>
            Publisher
          </label>
          <input
            id="publisher"
            name="publisher"
            defaultValue={book.publisher ?? ""}
            className={textField}
          />
        </div>
      </div>
      <div>
        <label htmlFor="subjects" className={labelClass}>
          Subjects
        </label>
        <input
          id="subjects"
          name="subjects"
          placeholder="Fiction, Science Fiction"
          defaultValue={book.subjects ?? ""}
          className={textField}
        />
        <p className={hint}>Separate with commas. A few broad ones.</p>
      </div>
      <div>
        <label htmlFor="cover" className={labelClass}>
          Cover
        </label>
        <input
          id="cover"
          name="cover"
          value={coverField}
          onChange={(event) => setCoverField(event.target.value)}
          placeholder="12345678 or https://"
          className={textField}
        />
        <p className={hint}>
          An Open Library cover ID, or an image link from Open Library, Amazon,
          Goodreads, Google Books, Bookshop.org, Wikipedia or the Internet
          Archive, under 5 MB.
        </p>
        <p className="mt-2 text-sm">
          <a
            href={goodreadsUrl}
            target="_blank"
            rel="noreferrer"
            className="text-stone-700 underline underline-offset-2 hover:text-stone-900 dark:text-stone-300 dark:hover:text-stone-100"
          >
            Find it on Goodreads
          </a>
          <span className={muted}>
            , then copy the cover&rsquo;s image address and paste it above.
          </span>
        </p>
        <p className="mt-4 text-sm text-stone-700 dark:text-stone-300">
          Or pick one of Open Library&rsquo;s: the clearest front cover of an
          English edition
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
                <ul className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-8">
                  {ids.map((id) => {
                    const picked = coverField === String(id);
                    return (
                      <li key={id}>
                        <button
                          type="button"
                          onClick={() => setCoverField(String(id))}
                          aria-pressed={picked}
                          aria-label={`Cover ${id}`}
                          className={`block w-full overflow-hidden rounded-sm ${
                            picked
                              ? "ring-2 ring-stone-900 ring-offset-2 dark:ring-stone-100 dark:ring-offset-stone-950"
                              : "hover:opacity-80"
                          }`}
                        >
                          <BookCover
                            // Starts afresh once it may load
                            key={othersReady ? "ready" : "waiting"}
                            cover={othersReady ? coverUrl(id) : null}
                            title={book.title}
                            author={book.author}
                            compact
                            className="aspect-[2/3] w-full"
                          />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )
            }
          </Await>
        </Suspense>
      </div>
      <label className="flex items-center gap-2 text-sm text-stone-700 dark:text-stone-300">
        <input
          type="checkbox"
          name="copies"
          defaultChecked
          className="accent-forest-600"
        />
        Also update the {copies} {copies === 1 ? "copy" : "copies"} on shelves
        (their owners&rsquo; own covers stay)
      </label>
      <div className="flex flex-wrap items-center gap-2 pt-2">
        {next ? (
          <button
            type="submit"
            name="then"
            value="next"
            disabled={busy}
            className={primaryButton("lg")}
          >
            {saving && navigation.formData?.get("then") === "next"
              ? "Saving…"
              : "Save & next →"}
          </button>
        ) : null}
        <button
          type="submit"
          disabled={busy}
          className={next ? quietButton("lg") : primaryButton("lg")}
        >
          {saving && !navigation.formData?.get("then")
            ? "Saving…"
            : "Save changes"}
        </button>
      </div>
    </Form>
  );
}

const FIELD_LABELS: Record<DetailField, string> = {
  title: "Title",
  author: "Author",
  year: "Year",
  pages: "Pages",
  publisher: "Publisher",
  subjects: "Subjects",
};

// As tall while it looks as with an answer or two in it, so the fields
// under it hardly move
function SuggestionBox({ children }: { children: React.ReactNode }) {
  return (
    <section
      aria-labelledby="suggestions-heading"
      className="min-h-44 rounded-lg p-4 ring-1 ring-inset ring-stone-200 dark:ring-stone-800"
    >
      <h3
        id="suggestions-heading"
        className="mb-2 text-sm font-medium text-stone-900 dark:text-stone-100"
      >
        Suggested
      </h3>
      {children}
    </section>
  );
}

// What other listings and Google Books have that this one lacks. Using one
// only fills in its field: Save is still what keeps it.
function Suggestions({
  suggestion,
  book,
  coverField,
  onCover,
  onFill,
}: {
  suggestion: CatalogSuggestion | null;
  book: Data["book"];
  coverField: string;
  onCover: (field: string) => void;
  onFill: (field: DetailField, value: string) => void;
}) {
  const [said, setSaid] = useState("");
  const details = Object.entries(suggestion?.details ?? {}) as [
    DetailField,
    string,
  ][];
  // The one it has is no suggestion
  const [had] = useState(coverField);
  const covers = (suggestion?.covers ?? []).filter(({ field }) => field !== had);
  const otherTitle = suggestion?.otherTitle;
  if (!details.length && !covers.length && !otherTitle)
    return (
      <SuggestionBox>
        <p className={`text-sm ${muted}`}>
          Nothing better found on Open Library or Google Books.
        </p>
      </SuggestionBox>
    );
  const fillAll = () => {
    for (const [field, value] of details) onFill(field, value);
    if (!coverField && covers.length) onCover(covers[0].field);
    setSaid("Filled in below. Look it over, then save.");
  };
  return (
    <SuggestionBox>
      {details.length ? (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
          {details.map(([field, value]) => (
            <Fragment key={field}>
              <dt className={muted}>{FIELD_LABELS[field]}</dt>
              <dd className="text-stone-900 dark:text-stone-100">{value}</dd>
            </Fragment>
          ))}
        </dl>
      ) : null}
      {covers.length ? (
        <ul className="mt-3 flex flex-wrap items-end gap-2">
          {covers.map(({ field, thumb }, index) => (
            <li key={field}>
              <button
                type="button"
                onClick={() => {
                  onCover(field);
                  setSaid("Cover filled in below. Save to keep it.");
                }}
                aria-pressed={coverField === field}
                aria-label={`Suggested cover ${index + 1}`}
                className={`block rounded-sm ${
                  coverField === field
                    ? "ring-2 ring-stone-900 ring-offset-2 dark:ring-stone-100 dark:ring-offset-stone-950"
                    : "hover:opacity-80"
                }`}
              >
                <BookCover
                  cover={thumb}
                  title={book.title}
                  author={book.author}
                  compact
                  eager
                  className="aspect-[2/3] w-16"
                />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {otherTitle ? (
        <p className={`mt-3 text-sm ${muted}`}>
          A similar listing is called{" "}
          <span className="text-stone-900 dark:text-stone-100">
            {otherTitle}
          </span>
          .{" "}
          <button
            type="button"
            onClick={() => {
              onFill("title", otherTitle);
              setSaid("Title filled in below. Save to keep it.");
            }}
            className="text-stone-700 underline underline-offset-2 hover:text-stone-900 dark:text-stone-300 dark:hover:text-stone-100"
          >
            Use this title
          </button>
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {details.length || (!coverField && covers.length) || said ? (
          <button type="button" onClick={fillAll} className={quietButton("sm")}>
            Fill these in
          </button>
        ) : null}
        <p role="status" className={`text-sm ${muted}`}>
          {said}
        </p>
      </div>
    </SuggestionBox>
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
    <div className="rounded-xl p-4 ring-1 ring-inset ring-stone-200 dark:ring-stone-800">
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
            <button type="submit" disabled={busy} className={quietButton("sm")}>
              Looks fine as it is
            </button>
          </Form>
        ) : null}
        {hidden ? null : (
          <Form method="post">
            <input type="hidden" name="intent" value="hide" />
            <input type="hidden" name="then" value="next" />
            <button type="submit" disabled={busy} className={quietButton("sm")}>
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

// The hand fix, set against Open Library's version, to make there too with
// one's own Open Library account. Title, author, subjects, first year and
// covers are the work's there; pages and publisher each edition's.
function Upstream({
  bookKey,
  upstream,
  upstreamAt,
  linkedCover,
  busy,
}: {
  bookKey: string;
  upstream: Promise<{ changes: UpstreamChange[]; hasCover: boolean } | null>;
  upstreamAt: Date | string | null;
  linkedCover: string | null;
  busy: boolean;
}) {
  const timeZone = useTimeZone();
  const link =
    "font-medium text-stone-800 underline underline-offset-2 hover:text-stone-950 dark:text-stone-200 dark:hover:text-white";
  return (
    <section
      aria-labelledby="upstream-heading"
      className="mt-10 border-t border-stone-100 pt-6 dark:border-stone-800"
    >
      <h3 id="upstream-heading" className={sectionHeading}>
        Also fix on Open Library
      </h3>
      <p className={`mt-1 text-sm ${muted}`}>
        Where Stacks&rsquo; details come from. Make the change there with your
        own Open Library account, and everyone using it gets the fix.
      </p>
      <Suspense
        fallback={
          <p className={`mt-4 text-sm ${muted}`}>Checking Open Library…</p>
        }
      >
        <Await resolve={upstream}>
          {(found) => {
            if (!found)
              return (
                <p className={`mt-4 text-sm ${muted}`}>
                  Open Library couldn&rsquo;t be reached just now. Reload to try
                  again.
                </p>
              );
            const changes = [...found.changes];
            if (
              linkedCover &&
              !found.hasCover &&
              !changes.some((c) => c.field === "cover")
            )
              changes.push({
                field: "cover",
                label: "Cover",
                level: "work",
                theirs: null,
                ours: linkedCover,
              });
            if (changes.length === 0)
              return (
                <p className="mt-4 text-sm text-stone-700 dark:text-stone-300">
                  Open Library already matches this fix.
                </p>
              );
            const onWork = changes.some((c) => c.level === "work");
            const onEdition = changes.some((c) => c.level === "edition");
            return (
              <>
                <dl className="mt-4 divide-y divide-stone-100 text-sm dark:divide-stone-800">
                  {changes.map((change) => (
                    <div
                      key={change.field}
                      className="grid gap-1 py-2.5 sm:grid-cols-[9rem_1fr_1fr] sm:gap-4"
                    >
                      <dt className="font-medium text-stone-800 dark:text-stone-200">
                        {change.label}
                        <span className={`block text-xs font-normal ${muted}`}>
                          {change.level === "work"
                            ? "On the work"
                            : "On an edition"}
                        </span>
                      </dt>
                      <dd className="min-w-0">
                        <span className={`block text-xs ${muted}`}>
                          Open Library
                        </span>
                        <Value change={change} side="theirs" />
                      </dd>
                      <dd className="min-w-0">
                        <span className={`block text-xs ${muted}`}>Stacks</span>
                        <Value change={change} side="ours" />
                      </dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
                  {onWork ? (
                    <a
                      href={openLibraryEditUrl(bookKey)}
                      className={link}
                      rel="noreferrer"
                      target="_blank"
                    >
                      Edit the work ↗
                    </a>
                  ) : null}
                  {onEdition ? (
                    <a
                      href={openLibraryUrl(bookKey)}
                      className={link}
                      rel="noreferrer"
                      target="_blank"
                    >
                      Pick an edition to edit ↗
                    </a>
                  ) : null}
                </p>
                {onEdition ? (
                  <p className={hint}>
                    Pages and publisher belong to each edition: fix the usual
                    English one.
                  </p>
                ) : null}
              </>
            );
          }}
        </Await>
      </Suspense>
      <div className="mt-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <p className={`text-sm ${muted}`}>
          {upstreamAt
            ? `Marked as fixed on Open Library ${formatDate(upstreamAt, { month: "short", day: "numeric", year: "numeric" }, timeZone)}.`
            : "Not marked as fixed on Open Library yet."}
        </p>
        <Form method="post" className="flex-shrink-0">
          <input
            type="hidden"
            name="intent"
            value={upstreamAt ? "notUpstream" : "upstream"}
          />
          <button type="submit" disabled={busy} className={quietButton("lg")}>
            {upstreamAt ? "Not done after all" : "Mark as fixed there"}
          </button>
        </Form>
      </div>
    </section>
  );
}

function Value({
  change,
  side,
}: {
  change: UpstreamChange;
  side: "theirs" | "ours";
}) {
  const value = change[side];
  if (!value) return <span className={muted}>None</span>;
  if (change.field === "cover") {
    const src = /^\d+$/.test(value) ? coverUrl(Number(value)) : value;
    return (
      <img
        src={src}
        alt={side === "theirs" ? "Open Library's cover" : "Stacks' cover"}
        className="mt-1 aspect-[2/3] w-14 rounded-xs object-cover ring-1 ring-stone-900/5 dark:ring-white/10"
      />
    );
  }
  return (
    <span className="break-words text-stone-900 dark:text-stone-100">
      {value}
    </span>
  );
}

import { Suspense } from "react";
import {
  Await,
  data,
  Form,
  Link,
  useActionData,
  useLoaderData,
  useNavigation,
} from "react-router";
import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
  MetaFunction,
} from "react-router";

import BookCover from "~/components/book-cover";
import { DashboardTabs } from "~/components/dashboard-tabs";
import Layout from "~/components/layout";
import { importCover } from "~/covers.server";
import { getTabCounts } from "~/models/admin.server";
import {
  fixCatalogBook,
  getCatalogBook,
  applyFixToCopies,
  hideCatalogBook,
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
  return {
    ...found,
    covers,
    tabCounts,
    linkedCover: await workCover(found.book.key),
  };
};

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const userId = await requireAdmin(request);
  const key = workKey(params.olid);
  if (!key) throw new Response("Not Found", { status: 404 });
  const form = await request.formData();
  const intent = form.get("intent");
  if (intent === "fix") {
    const { error } = await fixCatalogBook(key, form);
    if (error) return data({ message: error, error: true });
    if (form.get("copies") !== "on")
      return data({
        message: "Saved. Search shows the fix from now on.",
        error: false,
      });
    const count = await applyFixToCopies(key);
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
  if (intent === "linkCover") {
    const url = String(form.get("url") ?? "").trim();
    // Fetched once and kept here, like a cover pasted on a book's page
    const cover = url ? await importCover(url) : null;
    if (!cover)
      return data({
        message:
          "That cover couldn't be fetched. Use a link to the image itself (https) from Amazon, Goodreads, Google Books, Bookshop.org, Wikipedia or the Internet Archive, under 5 MB.",
        error: true,
      });
    await shareWorkCover(key, cover, userId);
    return data({
      message:
        "Cover saved. Search, the book's page and copies without their own cover show it now.",
      error: false,
    });
  }
  if (intent === "unlinkCover") {
    await removeWorkCover(key, await openLibraryCoverFor(key));
    return data({ message: "Back to Open Library's cover.", error: false });
  }
  if (intent === "undo") {
    await undoCatalogFix(key);
    return data({
      message: "Open Library's searches will update this book again.",
      error: false,
    });
  }
  if (intent === "hide" || intent === "unhide") {
    await hideCatalogBook(key, intent === "hide");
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
  const { book, cover, wants, copies, covers, tabCounts, linkedCover } =
    useLoaderData<typeof loader>();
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
                ? `${book.editions.toLocaleString("en-US")} editions`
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
              ? `Fixed by hand ${new Date(book.editedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}: Open Library's searches only update its edition count.`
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

      {result ? (
        <p
          role="status"
          className={`mt-4 rounded-md px-3 py-2 text-sm ring-1 ring-inset ${
            result.error
              ? "text-red-700 ring-red-200 dark:text-red-400 dark:ring-red-900"
              : "text-stone-700 ring-stone-200 dark:text-stone-200 dark:ring-stone-700"
          }`}
        >
          {result.message}
        </p>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2">
        <Form method="post">
          <input
            type="hidden"
            name="intent"
            value={book.hidden ? "unhide" : "hide"}
          />
          <button type="submit" disabled={busy} className={button}>
            {book.hidden ? "Show in search again" : "Hide from search"}
          </button>
        </Form>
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
          <label className="text-sm text-stone-700 dark:text-stone-300">
            Open Library cover ID
            <input
              name="coverId"
              inputMode="numeric"
              defaultValue={book.coverId ?? ""}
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
              {navigation.formData?.get("intent") === "fix"
                ? "Saving…"
                : "Save fix"}
            </button>
          </div>
        </Form>
      </section>

      <section aria-labelledby="link-cover-heading" className="mt-8">
        <h3 id="link-cover-heading" className={heading}>
          Cover from a link
        </h3>
        <p className={`mt-1 text-sm ${muted}`}>
          Paste a link to the image itself (right-click the cover, Copy Image
          Address) from Amazon, Goodreads, Google Books, Bookshop.org, Wikipedia
          or the Internet Archive. It&rsquo;s used everywhere Open
          Library&rsquo;s would be.
        </p>
        <Form method="post" className="mt-2 flex flex-wrap gap-2">
          <input type="hidden" name="intent" value="linkCover" />
          <input
            name="url"
            type="url"
            required
            placeholder="https://"
            aria-label="Cover image link"
            className={`${field} mt-0 min-w-0 flex-1 basis-64`}
          />
          <button type="submit" disabled={busy} className={button}>
            {navigation.formData?.get("intent") === "linkCover"
              ? "Fetching…"
              : "Use this cover"}
          </button>
        </Form>
        {linkedCover ? (
          <Form method="post" className="mt-2">
            <input type="hidden" name="intent" value="unlinkCover" />
            <button
              type="submit"
              disabled={busy}
              className={`text-sm underline ${muted}`}
            >
              Go back to Open Library&rsquo;s cover
            </button>
          </Form>
        ) : null}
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

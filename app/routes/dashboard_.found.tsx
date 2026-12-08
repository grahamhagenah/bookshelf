import { useEffect, useRef, useState } from "react";
import {
  data,
  Form,
  Link,
  redirect,
  useActionData,
  useFetcher,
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
import {
  primaryButton,
  quietButton,
  sectionHeading,
  textField,
} from "~/components/ui";
import { formatDate } from "~/dates";
import { BATCH_MAX, PLACE_MAX, readPicked } from "~/found-copy";
import type { PickedBook } from "~/found-copy";
import { getTabCounts } from "~/models/admin.server";
import {
  createFoundCopies,
  deleteFoundCopy,
  listFoundCopies,
  setLeftAt,
  tidyPlace,
} from "~/models/found-copy.server";
import { isUserAdmin } from "~/models/user.server";
import type { SuggestResponse } from "~/routes/api.search-suggest";
import { seo } from "~/seo";
import { requireUserId } from "~/session.server";
import { timeZoneFromRequest } from "~/time-zone";

// Used books left out in the world with a QR sticker inside: make the
// codes, print the stickers, and see which copies got found and by whom

export const meta: MetaFunction = () =>
  seo({ title: "Found copies · Admin", noindex: true });

export const handle = { breadcrumb: () => <span>Admin Dashboard</span> };

async function requireAdmin(request: Request) {
  const userId = await requireUserId(request);
  if (!(await isUserAdmin(userId)))
    throw new Response("Forbidden", { status: 403 });
  return userId;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await requireAdmin(request);
  const timeZone = timeZoneFromRequest(request);
  const [copies, tabCounts] = await Promise.all([
    listFoundCopies(),
    getTabCounts(),
  ]);
  return {
    tabCounts,
    copies: copies.map((copy) => ({
      ...copy,
      made: formatDate(
        copy.createdAt,
        { month: "short", day: "numeric" },
        timeZone,
      ),
    })),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  await requireAdmin(request);
  const formData = await request.formData();
  const intent = formData.get("intent");
  if (intent === "create") {
    const codes = await createFoundCopies(
      readPicked(formData.get("books")),
      tidyPlace(formData.get("place")),
    );
    if (!codes.length)
      return data({ error: "Pick at least one book." }, { status: 400 });
    return redirect(
      `/dashboard/found/print?${codes.map((code) => `code=${code}`).join("&")}`,
    );
  }
  const id = String(formData.get("id") ?? "");
  if (intent === "leftAt")
    await setLeftAt(id, tidyPlace(formData.get("place")));
  if (intent === "delete") await deleteFoundCopy(id);
  return null;
};

const muted = "text-stone-500 dark:text-stone-400";

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-stone-200 p-4 dark:border-stone-800">
      <p className={`text-sm ${muted}`}>{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-stone-900 dark:text-stone-100">
        {value}
      </p>
    </div>
  );
}

const cover = (id: number | null, size: "M" | "L") =>
  id ? `https://covers.openlibrary.org/b/id/${id}-${size}.jpg` : "";

// Find books as you type, as the search box does, and gather the ones
// to make stickers for; the same book twice is two copies, two stickers
function BookPicker({
  picked,
  setPicked,
}: {
  picked: PickedBook[];
  setPicked: (books: PickedBook[]) => void;
}) {
  const [query, setQuery] = useState("");
  const suggest = useFetcher<SuggestResponse>();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const timer = setTimeout(
      () =>
        suggest.load(
          `/api/search-suggest?q=${encodeURIComponent(q)}&source=openLibrary`,
        ),
      250,
    );
    return () => clearTimeout(timer);
    // suggest.load is stable enough; depending on the fetcher would loop
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);
  const typed = query.trim();
  // Only the answer for what's typed now, not a slower earlier one
  const results =
    typed.length >= 2 && suggest.data?.query === typed
      ? suggest.data.openLibrary
      : [];
  const add = (book: SuggestResponse["openLibrary"][number]) => {
    if (picked.length >= BATCH_MAX) return;
    setPicked([
      ...picked,
      {
        title: book.title,
        author: book.author ?? "",
        key: book.key,
        cover: cover(book.coverId, "L"),
      },
    ]);
    setQuery("");
    input.current?.focus();
  };

  return (
    <div>
      <label
        htmlFor="book-search"
        className="block text-sm font-medium text-stone-700 dark:text-stone-300"
      >
        Books to leave out
      </label>
      <input
        ref={input}
        id="book-search"
        type="search"
        autoComplete="off"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          // Enter takes the top match rather than sending the form
          if (event.key !== "Enter") return;
          event.preventDefault();
          if (results[0]) add(results[0]);
        }}
        placeholder="Search by title, author or ISBN"
        className={`mt-1 ${textField}`}
      />
      {results.length ? (
        <ul className="mt-1 divide-y divide-stone-100 rounded-md border border-stone-200 dark:divide-stone-800 dark:border-stone-700">
          {results.map((book) => (
            <li key={book.key ?? book.title}>
              <button
                type="button"
                onClick={() => add(book)}
                className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-stone-50 dark:hover:bg-stone-900"
              >
                <BookCover
                  cover={cover(book.coverId, "M") || null}
                  title={book.title}
                  author={book.author ?? ""}
                  compact
                  className="aspect-[2/3] w-8 shrink-0 rounded-sm"
                />
                <span className="min-w-0 flex-1 text-sm">
                  <span className="block truncate font-medium text-stone-900 dark:text-stone-100">
                    {book.title}
                  </span>
                  <span className={`block truncate ${muted}`}>
                    {[book.author, book.year].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="shrink-0 text-sm text-stone-600 dark:text-stone-300">
                  Add
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : typed.length >= 2 ? (
        <p className={`mt-2 text-sm ${muted}`}>
          {suggest.state !== "idle" || suggest.data?.query !== typed
            ? "Looking…"
            : "Nothing found. Try the author's name too."}
        </p>
      ) : null}

      <input type="hidden" name="books" value={JSON.stringify(picked)} />
      {picked.length ? (
        <ul
          aria-label="Picked books"
          className="mt-3 divide-y divide-stone-100 dark:divide-stone-800"
        >
          {picked.map((book, index) => (
            <li key={index} className="flex items-center gap-3 py-2">
              <BookCover
                cover={book.cover || null}
                title={book.title}
                author={book.author}
                compact
                className="aspect-[2/3] w-8 shrink-0 rounded-sm"
              />
              <span className="min-w-0 flex-1 text-sm">
                <span className="block truncate font-medium text-stone-900 dark:text-stone-100">
                  {book.title}
                </span>
                <span className={`block truncate ${muted}`}>{book.author}</span>
              </span>
              <button
                type="button"
                onClick={() =>
                  setPicked(picked.filter((_, other) => other !== index))
                }
                aria-label={`Remove ${book.title}`}
                className={quietButton("sm")}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className={`mt-1 text-xs ${muted}`}>
          Pick each book you&rsquo;ll leave out; the same book twice makes two
          stickers. Up to {BATCH_MAX} at a time.
        </p>
      )}
    </div>
  );
}

export default function FoundCopies() {
  const { copies, tabCounts } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const creating = navigation.formData?.get("intent") === "create";
  const [picked, setPicked] = useState<PickedBook[]>([]);
  const sum = (pick: (copy: (typeof copies)[number]) => number) =>
    copies.reduce((total, copy) => total + pick(copy), 0);

  return (
    <Layout
      title="Found copies"
      header={<DashboardTabs current="found" counts={tabCounts} />}
    >
      <section aria-labelledby="found-heading">
        <h2 id="found-heading" className={sectionHeading}>
          Found copies
        </h2>
        <p className={`mt-1 text-sm ${muted}`}>
          Books left out with a QR sticker inside. Scanning it opens the
          copy&rsquo;s page, where the finder can take it onto their shelf and
          later pass it on.
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <Stat label="Copies" value={copies.length} />
          <Stat label="Scans" value={sum((copy) => copy.scans)} />
          <Stat label="Picked up" value={sum((copy) => copy.readers)} />
          <Stat label="Passed on" value={sum((copy) => copy.passes)} />
          <Stat label="New sign-ups" value={sum((copy) => copy.joined)} />
        </div>
      </section>

      <section aria-labelledby="make-heading">
        <h2 id="make-heading" className={sectionHeading}>
          Make stickers
        </h2>
        <Form method="post" className="mt-3 max-w-xl space-y-3">
          <BookPicker picked={picked} setPicked={setPicked} />
          <div>
            <label
              htmlFor="place"
              className="block text-sm font-medium text-stone-700 dark:text-stone-300"
            >
              Where you&rsquo;ll leave them{" "}
              <span className={`font-normal ${muted}`}>(optional)</span>
            </label>
            <input
              id="place"
              name="place"
              maxLength={PLACE_MAX}
              placeholder="Little Free Library, Elm St"
              className={`mt-1 ${textField}`}
            />
          </div>
          {actionData && "error" in actionData ? (
            <p
              role="alert"
              className="text-sm text-stone-900 dark:text-stone-100"
            >
              {actionData.error}
            </p>
          ) : null}
          <button
            type="submit"
            name="intent"
            value="create"
            disabled={creating || !picked.length}
            className={primaryButton("lg")}
          >
            {creating
              ? "Making them…"
              : picked.length > 1
                ? `Make ${picked.length} stickers`
                : "Make a sticker"}
          </button>
        </Form>
      </section>

      <section aria-labelledby="copies-heading">
        <h2 id="copies-heading" className={sectionHeading}>
          Every copy
        </h2>
        {copies.length ? (
          <>
            <ul className="mt-2 divide-y divide-stone-100 dark:divide-stone-800">
              {copies.map((copy) => (
                <li
                  key={copy.id}
                  className="flex flex-wrap items-start gap-3 py-3 sm:flex-nowrap"
                >
                  <input
                    type="checkbox"
                    name="code"
                    form="print-stickers"
                    value={copy.code}
                    aria-label={`Print a sticker for ${copy.title}`}
                    className="mt-1 size-4 accent-stone-700"
                  />
                  <BookCover
                    cover={copy.cover || null}
                    title={copy.title}
                    author={copy.author}
                    compact
                    className="aspect-[2/3] w-9 shrink-0 rounded-sm"
                  />
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="font-medium text-stone-900 dark:text-stone-100">
                      <Link
                        to={`/found/${copy.code}`}
                        className="hover:underline"
                      >
                        {copy.title}
                      </Link>
                    </p>
                    <p className={muted}>
                      <span className="font-mono">{copy.code}</span> · made{" "}
                      {copy.made}
                      {copy.author ? ` · ${copy.author}` : ""}
                    </p>
                    <p className="mt-0.5 text-stone-700 dark:text-stone-300">
                      {copy.holder
                        ? `With ${copy.holder}`
                        : copy.readers
                          ? "Out in the world again"
                          : "Not found yet"}
                      <span className={muted}>
                        {" "}
                        · {copy.scans} {copy.scans === 1 ? "scan" : "scans"} ·{" "}
                        {copy.readers} picked up · {copy.passes} passed on
                        {copy.joined ? ` · ${copy.joined} joined` : ""}
                      </span>
                    </p>
                  </div>
                  <div className="flex w-full items-center gap-2 pl-7 sm:w-auto sm:pl-0">
                    <Form
                      method="post"
                      className="flex min-w-0 flex-1 items-center gap-2"
                      key={copy.leftAt ?? ""}
                    >
                      <input type="hidden" name="id" value={copy.id} />
                      <input
                        name="place"
                        defaultValue={copy.leftAt ?? ""}
                        maxLength={PLACE_MAX}
                        placeholder="Where you left it"
                        aria-label={`Where you left ${copy.title}`}
                        className={`${textField} min-w-0 py-1.5 text-sm sm:w-48`}
                      />
                      <button
                        type="submit"
                        name="intent"
                        value="leftAt"
                        className={quietButton("md")}
                      >
                        Save
                      </button>
                    </Form>
                    <Form
                      method="post"
                      onSubmit={(event) => {
                        if (
                          !confirm(
                            `Delete ${copy.title} and its trail? Its sticker will stop working.`,
                          )
                        ) {
                          event.preventDefault();
                        }
                      }}
                    >
                      <input type="hidden" name="id" value={copy.id} />
                      <button
                        type="submit"
                        name="intent"
                        value="delete"
                        className={quietButton("md")}
                      >
                        Delete
                      </button>
                    </Form>
                  </div>
                </li>
              ))}
            </ul>
            <form
              id="print-stickers"
              method="get"
              action="/dashboard/found/print"
              className="mt-3"
            >
              <button type="submit" className={quietButton("lg")}>
                Print stickers for the ticked copies
              </button>
            </form>
          </>
        ) : (
          <p className={`mt-2 text-sm ${muted}`}>
            None yet. Make some stickers above.
          </p>
        )}
      </section>
    </Layout>
  );
}

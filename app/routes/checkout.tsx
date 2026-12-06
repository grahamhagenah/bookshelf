import { useEffect, useRef, useState } from "react";
import { data, Form, Link, redirect, useActionData, useFetcher, useLoaderData, useLocation, useNavigate, useNavigation } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";

import { CameraView, useBarcodeCamera } from "~/components/barcode-camera";
import BookCover from "~/components/book-cover";
import EmptyList from "~/components/empty-list";
import { CameraIcon, CheckoutIcon } from "~/components/icons";
import Layout from "~/components/layout";
import { dueToneText, primaryButton, quietButton, sectionHeading, textField } from "~/components/ui";
import { useDates } from "~/components/use-time-zone";
import { dueText } from "~/due";
import { isbnForms } from "~/isbn";
import { LOAN_WEEKS, loanWeeks } from "~/models/book.server";
import { checkIn, checkOut, findOnShelf, loansOut, shelfBookCount } from "~/models/checkout.server";
import { addNames, findOrAddName, NAME_LIST_MAX, nameList, readNames, removeName } from "~/models/name-list.server";
import { addBookByIsbn } from "~/models/scan.server";
import { pageUrl } from "~/page-url";
import { seo } from "~/seo";
import { requireUserId } from "~/session.server";
import { CLASSROOM_ASK_COOKIE, classroomAskDismissed, dismissCookie } from "~/share-prompt.server";
import { timeZoneFromRequest } from "~/time-zone";
import type { LoaderData } from "~/utils";

// The check-out desk: a quick way to lend books from your shelf, one after
// another. Scan a book and tap a name to lend it, scan it again when it
// comes back. Made for a classroom, where the borrowers are names on a list
// rather than friends on Stacks. Its loans are the same as any other.

export const meta: MetaFunction = () => seo({ title: "Check-out desk", noindex: true });

export const handle = {
  breadcrumb: () => <span>Check-out desk</span>,
};

// A class's loans run shorter than a friend's
const DESK_WEEKS = 2;

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const userId = await requireUserId(request);
  const query = pageUrl(request).searchParams.get("q")?.trim() ?? "";
  const [names, out, found, bookCount] = await Promise.all([
    nameList(userId),
    loansOut(userId),
    query ? findOnShelf(userId, query) : null,
    shelfBookCount(userId),
  ]);
  return data({
    query,
    names,
    out,
    found,
    bookCount,
    weekChoices: LOAN_WEEKS,
    // Someone using the desk for real, with names on their list, is asked
    // what a classroom needs, until they put the question away
    askClassroom: names.length > 0 && !classroomAskDismissed(request),
  });
};

const plural = (n: number, word: string) => `${n} ${n === 1 ? word : `${word}s`}`;
const fullName = (person: { firstname: string; surname: string }) =>
  `${person.firstname} ${person.surname}`.trim();

export const action = async ({ request }: ActionFunctionArgs) => {
  const userId = await requireUserId(request);
  const form = await request.formData();
  const intent = form.get("intent");
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value : "";
  };
  const weeks = loanWeeks(form.get("weeks"));

  if (intent === "dismissAsk") {
    // Nothing to say: the page reloads without the question
    return data(null, { headers: { "Set-Cookie": dismissCookie(CLASSROOM_ASK_COOKIE) } });
  }

  if (intent === "lend") {
    const bookIds = form.getAll("bookId").filter((id): id is string => typeof id === "string");
    // Someone on the list, or a name typed in, who goes on it
    const personId = text("personId") || (await findOrAddName(userId, text("name")))?.id;
    if (!personId) return data({ error: "Add their name." }, { status: 400 });
    const lent = await checkOut(userId, { bookIds, personId, weeks });
    if (!lent) return data({ error: "That book isn't on your shelf to lend now." }, { status: 400 });
    return data({
      done: `${lent.title} is out to ${fullName(lent.person)}, ${dueText(lent.dueDate ?? new Date(), new Date(), timeZoneFromRequest(request))}.`,
      weeks,
    });
  }

  // A scanned book that isn't on the shelf yet: added, then found again,
  // ready to lend
  if (intent === "add") {
    const isbn = text("isbn");
    const { result } = await addBookByIsbn(userId, isbn);
    if ("added" in result || "alreadyExists" in result) {
      return redirect(`/checkout?q=${encodeURIComponent(isbn)}`);
    }
    return data(
      {
        error:
          "limit" in result
            ? "Your shelf is full on the free plan. Upgrade to add more books."
            : result.error === "Not on Open Library"
              ? "Open Library doesn't know that ISBN. Add the book from Search instead."
              : "Open Library didn't answer. Try again in a moment.",
      },
      { status: 400 },
    );
  }

  if (intent === "return") {
    const back = await checkIn(userId, text("bookId"));
    if (!back) return data({ error: "That book isn't out." }, { status: 400 });
    return data({
      done: `${back.title} is back${back.person ? ` from ${fullName(back.person)}` : ""}.`,
      weeks,
    });
  }

  if (intent === "addNames") {
    const names = readNames(text("names"));
    if (!names.length) return data({ error: "Add a name or two.", about: "names" }, { status: 400 });
    const result = await addNames(userId, names);
    if (result.full) {
      return data({ error: `A list holds up to ${NAME_LIST_MAX} names.`, about: "names" }, { status: 400 });
    }
    return data({
      done: result.added ? `${plural(result.added, "name")} added.` : "They're on the list already.",
      weeks,
      about: "names",
    });
  }

  if (intent === "removeName") {
    const removed = await removeName(userId, text("personId"));
    if (!removed.ok) {
      return data(
        {
          error: `${text("name")} still has ${removed.out.join(" and ")}. Take it back first, then remove them.`,
          about: "names",
        },
        { status: 400 },
      );
    }
    return data({ done: `${text("name")} is off your list, with their loans.`, weeks, about: "names" });
  }

  throw new Response("Unknown intent", { status: 400 });
};

type Copy = LoaderData<typeof loader>["out"][number];
type Person = LoaderData<typeof loader>["names"][number];

const muted = "text-stone-500 dark:text-stone-400";
const chip =
  "rounded-full border border-stone-200 dark:border-stone-700 px-3 py-1.5 text-sm text-stone-800 dark:text-stone-100 hover:border-forest-600 hover:bg-forest-600/[0.06] dark:hover:border-forest-400 dark:hover:bg-forest-400/10 transition-colors";

// Copies of one book together: a class set is one book with many copies
function byBook(copies: Copy[]) {
  const groups = new Map<string, Copy[]>();
  for (const copy of copies) {
    const key = copy.openLibraryKey ?? copy.isbn ?? copy.id;
    groups.set(key, [...(groups.get(key) ?? []), copy]);
  }
  return [...groups.values()];
}

function Late({ dueDate }: { dueDate: string | Date | null }) {
  const { dueText, dueTone } = useDates();
  if (!dueDate) return null;
  const text = dueText(dueDate);
  const tone = dueTone(dueDate);
  return (
    <span className={tone ? `font-medium ${dueToneText[tone]}` : undefined}>
      {text}
    </span>
  );
}

function TakeBack({ copy }: { copy: Copy }) {
  return (
    <Form method="post" action="/checkout" preventScrollReset>
      <input type="hidden" name="intent" value="return" />
      <input type="hidden" name="bookId" value={copy.id} />
      <button type="submit" className={`${quietButton("md")} whitespace-nowrap`}>
        Take it back
      </button>
    </Form>
  );
}

// Past this many names, a box to narrow them down
const FILTER_FROM = 8;

// A book found by the scan: who to lend it to, or who has it
function Found({
  copies,
  names,
  weeks,
  outCounts,
}: {
  copies: Copy[];
  names: Person[];
  weeks: number;
  // How many books each name has out now, so a class's one-book rule is
  // easy to keep
  outCounts: Map<string, number>;
}) {
  const [first] = copies;
  const [filter, setFilter] = useState("");
  // While a loan is saving, the names can't be tapped again: on slow Wi-Fi
  // a second tap would lend a class set's next copy too
  const lending = useNavigation().formData?.get("intent") === "lend";
  const typed = filter.trim().toLowerCase();
  const shown = typed ? names.filter((person) => fullName(person).toLowerCase().includes(typed)) : names;
  const here = copies.filter((copy) => !copy.borrower);
  const out = copies.filter((copy) => copy.borrower);
  return (
    <li className="flex gap-4 py-5">
      <BookCover cover={first.cover} title={first.title} className="w-14 h-21 flex-shrink-0" />
      <div className="min-w-0 flex-1">
        <h3 className="font-semibold text-stone-900 dark:text-stone-100">
          <Link to={`/books/${first.id}`} className="hover:underline underline-offset-2">
            {first.title}
          </Link>
        </h3>
        <p className={`text-sm ${muted}`}>
          {first.author}
          {copies.length > 1 ? ` · ${here.length} of ${copies.length} copies here` : ""}
        </p>

        {/* Who has the copies that are out, first: scanning a book that's
            come back is half the desk's work, and on a phone the names
            below can run long */}
        {out.length ? (
          <ul className="mt-3 space-y-2">
            {out.map((copy) => (
              <li key={copy.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <p className="text-sm text-stone-700 dark:text-stone-300">
                  With <strong className="font-semibold">{copy.borrower ? fullName(copy.borrower) : ""}</strong>,{" "}
                  <Late dueDate={copy.dueDate} />
                </p>
                <TakeBack copy={copy} />
              </li>
            ))}
          </ul>
        ) : null}
        {here.length ? (
          <div className="mt-3">
            <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
              Who&apos;s taking it?{" "}
              <span className={`font-normal ${muted}`}>For {plural(weeks, "week")}</span>
            </p>
            {names.length > FILTER_FROM ? (
              <input
                type="search"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                aria-label="Find a name"
                placeholder="Find a name"
                autoComplete="off"
                className={`${textField} mt-2 max-w-56 py-1.5 text-sm`}
              />
            ) : null}
            {names.length ? (
              <Form method="post" action="/checkout" preventScrollReset className="mt-2 flex flex-wrap gap-2">
                <input type="hidden" name="intent" value="lend" />
                <input type="hidden" name="weeks" value={weeks} />
                {here.map((copy) => (
                  <input key={copy.id} type="hidden" name="bookId" value={copy.id} />
                ))}
                {shown.map((person) => {
                  const has = outCounts.get(person.id) ?? 0;
                  return (
                    <button
                      key={person.id}
                      type="submit"
                      name="personId"
                      value={person.id}
                      disabled={lending}
                      className={`${chip} disabled:cursor-wait disabled:opacity-60`}
                    >
                      {fullName(person)}
                      {has ? (
                        <span className={`ml-1.5 text-xs ${muted}`}>
                          {has} out
                        </span>
                      ) : null}
                    </button>
                  );
                })}
                {shown.length === 0 ? (
                  <p className={`py-1 text-sm ${muted}`}>No name like that. Type it below to add it.</p>
                ) : null}
              </Form>
            ) : null}
            <Form method="post" action="/checkout" preventScrollReset className="mt-3 flex max-w-sm gap-2">
              <input type="hidden" name="intent" value="lend" />
              <input type="hidden" name="weeks" value={weeks} />
              {here.map((copy) => (
                <input key={copy.id} type="hidden" name="bookId" value={copy.id} />
              ))}
              <input
                name="name"
                required
                aria-label="Their name"
                placeholder={names.length ? "Someone else" : "Their name"}
                className={`${textField} py-1.5 text-sm`}
              />
              <button
                type="submit"
                disabled={lending}
                className={`${primaryButton("md")} whitespace-nowrap disabled:cursor-wait disabled:opacity-60`}
              >
                {lending ? "Lending…" : "Lend it"}
              </button>
            </Form>
          </div>
        ) : null}

      </div>
    </li>
  );
}

export default function Checkout() {
  const { query, names, out, found, bookCount, weekChoices, askClassroom } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const navigate = useNavigate();
  const location = useLocation();
  const inputRef = useRef<HTMLInputElement>(null);
  const namesRef = useRef<HTMLFormElement>(null);
  const [camera, setCamera] = useState(false);
  const [weeks, setWeeks] = useState(DESK_WEEKS);
  const busy = navigation.state !== "idle";

  // Ready for the next book: a barcode reader plugged into a computer types
  // into whatever has focus, so the box has it, with what's in it selected
  // for the next scan to replace. Not on a phone, where focus brings up the
  // keyboard over the camera.
  useEffect(() => {
    if (!camera && window.matchMedia("(pointer: fine)").matches) inputRef.current?.select();
  }, [location.key, camera]);

  // Names that went on the list leave the box, so they aren't added twice;
  // after an error they stay, to fix
  const namesAdded = result && "about" in result && "done" in result;
  useEffect(() => {
    if (namesAdded) namesRef.current?.reset();
  }, [location.key, namesAdded]);

  const groups = found ? byBook(found) : [];
  const outByPerson = new Map<string, number>();
  for (const copy of out) {
    if (copy.borrower) outByPerson.set(copy.borrower.id, (outByPerson.get(copy.borrower.id) ?? 0) + 1);
  }

  return (
    <Layout title="Check-out desk">
      <section>
        <h2 className={sectionHeading}>Check-out desk</h2>
        <p className={`mt-1 max-w-xl text-pretty ${muted}`}>
          A quick way to lend books from your shelf, one after another, made for classrooms and
          little libraries. Scan a book and tap a name to lend it; scan it again when it comes
          back. Names need no email and get nothing from Stacks; reminders come to you.
        </p>
        {askClassroom ? <ClassroomAsk /> : null}

        {bookCount === 0 ? (
          // Nothing to scan yet: books first
          <EmptyList
            icon={<CheckoutIcon size={28} />}
            title="Nothing on your shelf to lend yet"
            action={{ to: "/search", label: "Add books", plus: true }}
            className="mt-2"
          >
            Add your books first, or{" "}
            <Link to="/import" className="underline underline-offset-2">
              import a spreadsheet
            </Link>{" "}
            with Title and Author columns. Then scan one here to lend it.
          </EmptyList>
        ) : (
          <>
          {/* On a phone the camera is the way in, so it leads */}
          {camera ? null : (
            <button
              type="button"
              onClick={() => setCamera(true)}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-md bg-stone-900 px-4 py-3 font-medium text-white hover:bg-stone-800 dark:bg-stone-100 dark:text-stone-900 dark:hover:bg-white transition-colors sm:hidden"
            >
              <CameraIcon size={20} />
              Scan with the camera
            </button>
          )}
          {camera ? (
            <div className="mt-4 max-w-md rounded-lg bg-stone-950 p-3">
              <Camera onIsbn={(isbn) => navigate(`/checkout?q=${isbn}`, { replace: true, preventScrollReset: true })} />
            </div>
          ) : null}

          <Form method="get" action="/checkout" className="mt-4 flex max-w-xl flex-wrap gap-2">
            <input
              ref={inputRef}
              key={query}
              name="q"
              defaultValue={query}
              aria-label="ISBN or title"
              placeholder="Scan or type an ISBN or title"
              autoComplete="off"
              className={`${textField} min-w-0 flex-1 basis-56`}
            />
            <button type="submit" className={primaryButton("lg")}>
              Find
            </button>
            <button
              type="button"
              onClick={() => setCamera(!camera)}
              aria-pressed={camera}
              // On phones the big button above turns it on
              className={`${quietButton("lg")} ${camera ? "" : "hidden sm:inline-flex sm:items-center"}`}
            >
              {camera ? "Camera off" : "Use the camera"}
            </button>
          </Form>
          <label className={`mt-3 flex items-center gap-2 text-sm ${muted}`}>
            Lend for
            <select
              value={weeks}
              onChange={(event) => setWeeks(Number(event.target.value))}
              className="rounded-md border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-2 py-1 text-sm text-stone-800 dark:text-stone-100"
            >
              {weekChoices.map((choice) => (
                <option key={choice} value={choice}>
                  {plural(choice, "week")}
                </option>
              ))}
            </select>
          </label>

          {result && "done" in result && result.done && !query && !("about" in result) ? (
            <p role="status" className="mt-4 rounded-lg bg-forest-600/[0.08] dark:bg-forest-400/10 px-4 py-3 text-sm font-medium text-forest-700 dark:text-forest-400">
              {result.done}
            </p>
          ) : null}
          {result && "error" in result && !("about" in result) ? (
            <p role="alert" className="mt-4 text-sm text-danger-700 dark:text-danger-400">
              {result.error}
            </p>
          ) : null}

          {query ? (
            groups.length ? (
              <ul className={`mt-2 divide-y divide-stone-100 dark:divide-stone-800 ${busy ? "opacity-60" : ""}`}>
                {groups.map((copies) => (
                  <Found key={copies[0].id} copies={copies} names={names} weeks={weeks} outCounts={outByPerson} />
                ))}
              </ul>
            ) : isbnForms(query).length ? (
              // A scanned book that isn't on the shelf: added here, without
              // leaving the desk, and then it's ready to lend
              <Form
                method="post"
                action={`/checkout?q=${encodeURIComponent(query)}`}
                preventScrollReset
                className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2"
              >
                <input type="hidden" name="intent" value="add" />
                <input type="hidden" name="isbn" value={query} />
                <p className={`text-sm ${muted}`}>That book isn&apos;t on your shelf yet.</p>
                <button type="submit" disabled={busy} className={`${quietButton("md")} disabled:cursor-wait disabled:opacity-60`}>
                  {busy ? "Adding…" : "Add it to my shelf"}
                </button>
              </Form>
            ) : (
              <p className={`mt-4 text-sm ${muted}`}>
                Nothing on your shelf matches &ldquo;{query}&rdquo;.{" "}
                <Link
                  to={`/search?q=${encodeURIComponent(query)}`}
                  className="font-medium text-forest-700 dark:text-forest-400 underline underline-offset-2"
                >
                  Find it to add
                </Link>
              </p>
            )
          ) : null}
          </>
        )}
      </section>

      {/* Nothing can be out from an empty shelf */}
      {bookCount > 0 || out.length > 0 ? (
        <section>
          <h2 className={sectionHeading}>
            Out now <span className={`font-normal ${muted}`}>{out.length}</span>
          </h2>
          {out.length ? (
            <ul className="mt-3 divide-y divide-stone-100 dark:divide-stone-800">
              {out.map((copy) => (
                <li key={copy.id} className="flex items-center gap-3 py-3">
                  <BookCover cover={copy.cover} title={copy.title} className="w-8 h-12 flex-shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-stone-900 dark:text-stone-100">
                      <Link to={`/books/${copy.id}`} className="hover:underline underline-offset-2">
                        {copy.title}
                      </Link>
                    </p>
                    <p className={`truncate text-sm ${muted}`}>
                      {copy.borrower ? fullName(copy.borrower) : ""} · <Late dueDate={copy.dueDate} />
                    </p>
                  </div>
                  <TakeBack copy={copy} />
                </li>
              ))}
            </ul>
          ) : (
            <p className={`mt-1 text-sm ${muted}`}>Nothing&apos;s out. Books you lend show here until they&apos;re back.</p>
          )}
        </section>
      ) : null}

      <section>
        <h2 className={sectionHeading}>
          Names <span className={`font-normal ${muted}`}>{names.length || ""}</span>
        </h2>
        <p className={`mt-1 max-w-xl text-pretty text-sm ${muted}`}>
          {names.length
            ? "Tap one to lend them a book you've scanned. Removing a name deletes it and its loans from your history."
            : "Put your class on the list, and each one is a tap away when you scan a book. Anyone you lend to by name goes on it too."}
        </p>
        {result && "about" in result ? (
          <p
            role={"error" in result ? "alert" : "status"}
            className={`mt-3 text-sm ${"error" in result ? "text-danger-700 dark:text-danger-400" : "font-medium text-forest-700 dark:text-forest-400"}`}
          >
            {"error" in result ? result.error : result.done}
          </p>
        ) : null}
        {names.length ? (
          <ul className="mt-3 flex flex-wrap gap-2">
            {names.map((person) => (
              <li
                key={person.id}
                className="flex items-center gap-1 rounded-full bg-stone-100 dark:bg-stone-800 py-1 pl-3 pr-1 text-sm text-stone-800 dark:text-stone-100"
              >
                {fullName(person)}
                {outByPerson.get(person.id) ? (
                  <span className={`ml-1 text-xs ${muted}`}>{outByPerson.get(person.id)} out</span>
                ) : null}
                <Form
                  method="post"
                  action="/checkout"
                  preventScrollReset
                  // For good, with their loan history, so it's asked first
                  onSubmit={(event) => {
                    if (!window.confirm(`Remove ${fullName(person)} and their loans from your history?`)) {
                      event.preventDefault();
                    }
                  }}
                >
                  <input type="hidden" name="intent" value="removeName" />
                  <input type="hidden" name="personId" value={person.id} />
                  <input type="hidden" name="name" value={fullName(person)} />
                  <button
                    type="submit"
                    aria-label={`Remove ${fullName(person)}`}
                    className="flex h-6 w-6 items-center justify-center rounded-full text-stone-400 hover:bg-stone-200 hover:text-stone-700 dark:hover:bg-stone-700 dark:hover:text-stone-200 transition-colors"
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                </Form>
              </li>
            ))}
          </ul>
        ) : null}
        <Form ref={namesRef} method="post" action="/checkout" preventScrollReset className="mt-4 max-w-md">
          <input type="hidden" name="intent" value="addNames" />
          <label className="block text-sm font-medium text-stone-700 dark:text-stone-300" htmlFor="names">
            Add names
          </label>
          <textarea
            id="names"
            name="names"
            rows={names.length ? 2 : 5}
            placeholder={
              names.length ? "One a line, or separated by commas" : "One a line, or separated by commas\nSam Rivera\nAva Chen"
            }
            className={`mt-1 ${textField} text-sm`}
          />
          <button type="submit" className={`mt-2 ${quietButton("md")}`}>
            Add to the list
          </button>
        </Form>
      </section>
    </Layout>
  );
}

// A question for the teachers and librarians using the desk: what would
// make it work for them. Put away for good once dismissed.
function ClassroomAsk() {
  const fetcher = useFetcher();
  // Gone the moment it's dismissed, while the page reloads without it
  if (fetcher.state !== "idle") return null;
  return (
    <aside
      aria-label="Tell me what you need"
      className="mt-4 flex max-w-xl items-start gap-3 rounded-lg border border-stone-200 dark:border-stone-800 px-4 py-3 text-sm"
    >
      <p className="min-w-0 flex-1 text-pretty text-stone-600 dark:text-stone-300">
        <strong className="font-semibold text-stone-900 dark:text-stone-100">Using Stacks in a classroom?</strong>{" "}
        I&apos;m building the check-out desk for teachers and librarians. Tell me what would make it work
        better for you.{" "}
        <Link
          to="/feedback?topic=classroom&from=/checkout"
          className="font-medium text-stone-900 dark:text-stone-100 underline decoration-stone-300 dark:decoration-stone-600 underline-offset-2 hover:decoration-current"
        >
          Send a note
        </Link>
      </p>
      <fetcher.Form method="post" action="/checkout">
        <button
          type="submit"
          name="intent"
          value="dismissAsk"
          aria-label="Dismiss"
          title="Dismiss"
          className="-mr-1 flex h-6 w-6 items-center justify-center rounded-md text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 transition-colors"
        >
          <span aria-hidden="true">×</span>
        </button>
      </fetcher.Form>
    </aside>
  );
}

// Mounted only while it's wanted, so the camera's light goes off with it
function Camera({ onIsbn }: { onIsbn: (isbn: string) => void }) {
  const camera = useBarcodeCamera(onIsbn);
  return (
    <div className="text-stone-100">
      <CameraView camera={camera} />
      {camera.torch ? (
        <button
          type="button"
          onClick={camera.toggleTorch}
          aria-pressed={camera.torch.on}
          className="mt-2 rounded-md px-3 py-1.5 text-sm ring-1 ring-inset ring-stone-600 hover:bg-stone-800 transition-colors"
        >
          Light
        </button>
      ) : null}
    </div>
  );
}

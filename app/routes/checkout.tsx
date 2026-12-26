import { useEffect, useRef, useState } from "react";
import { data, Form, Link, redirect, useActionData, useFetcher, useLoaderData, useLocation, useNavigation } from "react-router";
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
import { checkIn, checkOut, checkOutByEmail, deskFriends, findOnShelf, loansOut, pastBorrowers, shelfBookCount } from "~/models/checkout.server";
import { addNames, findOrAddName, NAME_LIST_MAX, nameList, readNames, removeName } from "~/models/name-list.server";
import { addBookByIsbn, NOT_FOUND } from "~/models/scan.server";
import { getUserById } from "~/models/user.server";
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
  const [names, friends, emailed, out, found, bookCount, me] = await Promise.all([
    nameList(userId),
    deskFriends(userId),
    pastBorrowers(userId),
    loansOut(userId),
    query ? findOnShelf(userId, query) : null,
    shelfBookCount(userId),
    getUserById(userId),
  ]);
  return data({
    query,
    names,
    friends,
    emailed,
    out,
    found,
    bookCount,
    // Lending by email sends it from you, so it needs your address
    // confirmed; the demo sends no email at all
    byEmail: me?.demoGroup ? "off" : me?.emailVerifiedAt ? "ok" : "confirm",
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
    const timeZone = timeZoneFromRequest(request);
    const due = (dueDate: Date | null) => dueText(dueDate ?? new Date(), new Date(), timeZone);
    // Someone new with an email address: told, with reminders of their own
    const email = text("email").trim();
    if (!text("personId") && email) {
      const lent = await checkOutByEmail(userId, { bookIds, name: text("name"), email, weeks });
      if (!lent.ok) return data({ error: lent.error }, { status: 400 });
      return data({
        done: `${lent.title} is out to ${fullName(lent.person)}, ${due(lent.dueDate)}. We emailed them.`,
        weeks,
      });
    }
    // A friend or someone on the list, or a name typed in, who goes on it
    const personId = text("personId") || (await findOrAddName(userId, text("name")))?.id;
    if (!personId) return data({ error: "Add their name." }, { status: 400 });
    const lent = await checkOut(userId, { bookIds, personId, weeks });
    if (!lent.ok) return data({ error: lent.error }, { status: 400 });
    return data({
      done: `${lent.title} is out to ${fullName(lent.person)}, ${due(lent.dueDate)}.${lent.told ? " They've been told." : ""}`,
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
            : result.error === NOT_FOUND
              ? "We couldn't find that ISBN. Add the book by its title from Search instead."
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
        Check in
      </button>
    </Form>
  );
}

// The desk's two steps, each in a card: which book, then who's taking it.
// The step that's waiting says what it's waiting for.
function Step({
  number,
  title,
  active,
  children,
}: {
  number: number;
  title: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={`rounded-xl border p-4 sm:p-5 ${
        active
          ? "border-stone-300 bg-white dark:border-stone-700 dark:bg-stone-950"
          : "border-stone-200 dark:border-stone-800"
      }`}
    >
      <h3 className="flex items-center gap-2.5 font-semibold text-stone-900 dark:text-stone-100">
        <span
          className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-xs ${
            active
              ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900"
              : "bg-stone-100 text-stone-500 dark:bg-stone-800 dark:text-stone-400"
          }`}
        >
          {number}
        </span>
        <span className={active ? "" : muted}>{title}</span>
      </h3>
      <div className="mt-3">{children}</div>
    </div>
  );
}

// Where a book is: on the shelf, or with whom
function whereItIs(copies: Copy[]) {
  const here = copies.filter((copy) => !copy.borrower).length;
  if (copies.length > 1) return `${here} of ${copies.length} copies here`;
  const [only] = copies;
  return only.borrower ? `Out with ${fullName(only.borrower)}` : "On the shelf";
}

function BookLine({ copies, size = "md" }: { copies: Copy[]; size?: "sm" | "md" }) {
  const [first] = copies;
  const here = copies.some((copy) => !copy.borrower);
  return (
    <span className="flex min-w-0 flex-1 items-center gap-3 text-left">
      <BookCover
        cover={first.cover}
        title={first.title}
        className={`${size === "sm" ? "h-12 w-8" : "h-15 w-10"} flex-shrink-0`}
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-stone-900 dark:text-stone-100">{first.title}</span>
        <span className={`block truncate text-sm ${muted}`}>{first.author}</span>
      </span>
      <span className={`flex-shrink-0 text-xs ${here ? muted : "font-medium text-stone-700 dark:text-stone-300"}`}>
        {whereItIs(copies)}
      </span>
    </span>
  );
}

// How many names show before typing narrows them down
const NAMES_SHOWN = 12;

// Step two: a name, typed or tapped. Someone new goes on the list of
// borrowers as they're lent to.
function WhoIsTaking({
  copies,
  names,
  friends,
  emailed,
  byEmail,
  weeks,
  setWeeks,
  weekChoices,
  outCounts,
}: {
  copies: Copy[];
  names: Person[];
  friends: Person[];
  // Lent to by email before; waiting if they haven't joined Stacks
  emailed: (Person & { waiting: boolean })[];
  byEmail: "ok" | "confirm" | "off";
  weeks: number;
  setWeeks: (weeks: number) => void;
  weekChoices: readonly number[];
  outCounts: Map<string, number>;
}) {
  const [who, setWho] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  // While a loan is saving, nothing can be tapped again: on slow Wi-Fi a
  // second tap would lend a class set's next copy too
  const lending = useNavigation().formData?.get("intent") === "lend";
  const here = copies.filter((copy) => !copy.borrower);
  const out = copies.filter((copy) => copy.borrower);
  const [email, setEmail] = useState("");
  const typed = who.trim().toLowerCase();
  // Friends first: someone on Stacks gets the loan in their own account.
  // Then whoever was lent to by email, who's emailed again; then names.
  const tags = new Map<string, string>();
  for (const friend of friends) tags.set(friend.id, "on Stacks");
  for (const person of emailed) tags.set(person.id, person.waiting ? "by email" : "on Stacks");
  const people = [...friends, ...emailed, ...names];
  const exact = people.find((person) => fullName(person).toLowerCase() === typed);
  const matches = typed
    ? people
        .filter((person) => fullName(person).toLowerCase().includes(typed))
        // Whoever's typed exactly has the button of their own
        .filter((person) => person !== exact)
    : people;
  const shown = matches.slice(0, NAMES_SHOWN);

  const stepRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const lendRef = useRef<HTMLButtonElement>(null);
  // Enter lends to the name as typed (the suggestions come first in the
  // form, but they're for tapping), and does nothing with no name
  const enterLends = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    if (typed && lendRef.current && !lending) formRef.current?.requestSubmit(lendRef.current);
  };
  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) inputRef.current?.focus();
    // On a phone, this step starts below the screen: brought up to it
    else stepRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  return (
    <div ref={stepRef} className="scroll-mt-40 motion-safe:animate-rise-in">
      {/* The copies that are out, and a way to check each back in */}
      {out.length ? (
        <ul className="mb-4 space-y-2">
          {out.map((copy) => (
            <li key={copy.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <p className="text-sm text-stone-700 dark:text-stone-300">
                {copies.length > 1 ? "A copy is with " : "With "}
                <strong className="font-semibold">{copy.borrower ? fullName(copy.borrower) : ""}</strong>,{" "}
                <Late dueDate={copy.dueDate} />
              </p>
              <TakeBack copy={copy} />
            </li>
          ))}
        </ul>
      ) : null}

      {here.length ? (
        <Form ref={formRef} method="post" action="/checkout" preventScrollReset>
          <input type="hidden" name="intent" value="lend" />
          <input type="hidden" name="weeks" value={weeks} />
          {here.map((copy) => (
            <input key={copy.id} type="hidden" name="bookId" value={copy.id} />
          ))}
          <label htmlFor="who" className="block text-sm font-medium text-stone-700 dark:text-stone-300">
            Their name
          </label>
          <input
            ref={inputRef}
            id="who"
            name="name"
            value={who}
            onChange={(event) => setWho(event.target.value)}
            onKeyDown={enterLends}
            placeholder={names.length ? "Type a name, or tap one below" : "A first name is enough"}
            autoComplete="off"
            className={`${textField} mt-1 max-w-sm`}
          />

          {shown.length ? (
            <div className="mt-3">
              <p className={`text-xs ${muted}`}>
                {typed ? "Did you mean" : "Your friends and people you've lent to"}
              </p>
              <div className="mt-1.5 flex flex-wrap gap-2">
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
                      {tags.has(person.id) ? (
                        <span className={`ml-1.5 text-xs ${muted}`}>{tags.get(person.id)}</span>
                      ) : null}
                      {has ? <span className={`ml-1.5 text-xs ${muted}`}>{has} out</span> : null}
                    </button>
                  );
                })}
              </div>
              {matches.length > shown.length ? (
                <p className={`mt-2 text-xs ${muted}`}>
                  And {matches.length - shown.length} more. Type to find them.
                </p>
              ) : null}
            </div>
          ) : null}

          {/* Someone new: an email address, if they'd like to know when
              it's due */}
          {typed && !exact && byEmail !== "off" ? (
            <div className="mt-3 max-w-sm motion-safe:animate-rise-in">
              <label htmlFor="who-email" className="block text-sm font-medium text-stone-700 dark:text-stone-300">
                Their email <span className={`font-normal ${muted}`}>(optional)</span>
              </label>
              {byEmail === "ok" ? (
                <>
                  <input
                    id="who-email"
                    name="email"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    onKeyDown={enterLends}
                    autoComplete="off"
                    placeholder="So they get reminders"
                    className={`${textField} mt-1`}
                  />
                  <p className={`mt-1 text-xs ${muted}`}>
                    We&apos;ll email them what they borrowed and when it&apos;s due, and remind them
                    before it is. They can join Stacks from it, but don&apos;t have to.
                  </p>
                </>
              ) : (
                <p className={`mt-1 text-xs ${muted}`}>
                  <Link to="/account" className="underline underline-offset-2">
                    Confirm your own email
                  </Link>{" "}
                  first, so they know the email is really from you.
                </p>
              )}
            </div>
          ) : null}

          {/* The name as typed: a friend, someone on the list, or someone
              new, who's kept for next time. Enter lends to them. */}
          {typed ? (
            <button
              ref={lendRef}
              type="submit"
              name={exact ? "personId" : undefined}
              value={exact?.id}
              disabled={lending}
              className={`mt-3 ${primaryButton("lg")} disabled:cursor-wait disabled:opacity-60`}
            >
              {lending ? "Lending…" : `Lend to ${exact ? fullName(exact) : who.trim()}`}
              {exact && tags.has(exact.id) ? (
                <span className="ml-1.5 text-xs font-normal opacity-80">{tags.get(exact.id)}</span>
              ) : null}
            </button>
          ) : null}

          <p className={`mt-4 flex flex-wrap items-center gap-2 text-sm ${muted}`}>
            <label htmlFor="weeks">Due back in</label>
            <select
              id="weeks"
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
          </p>
          <p className={`mt-2 text-xs ${muted}`}>
            {exact && tags.get(exact.id) === "on Stacks"
              ? "They'll see it in their Stacks account, with reminders before it's due."
              : exact && tags.get(exact.id) === "by email"
                ? "We'll email them about it, with reminders before it's due."
              : email.trim()
                ? "They'll get an email now, and reminders before it's due."
                : "Without an email, they get nothing from Stacks. If it's late, you'll hear about it."}
          </p>
        </Form>
      ) : null}
    </div>
  );
}

const copyKey = (copy: Copy) => copy.openLibraryKey ?? copy.isbn ?? copy.id;

export default function Checkout() {
  const { query, names, friends, emailed, byEmail, out, found, bookCount, weekChoices, askClassroom } =
    useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const location = useLocation();
  const search = useFetcher<typeof loader>();
  const inputRef = useRef<HTMLInputElement>(null);
  const namesRef = useRef<HTMLFormElement>(null);
  const [text, setText] = useState(query);
  const [camera, setCamera] = useState(false);
  const [weeks, setWeeks] = useState(DESK_WEEKS);
  // The book picked in step one, as its copies
  const [pickedKey, setPickedKey] = useState<string | null>(() => {
    const groups = found ? byBook(found) : [];
    return groups.length === 1 ? copyKey(groups[0][0]) : null;
  });
  // A scan, or Enter: a single match is picked straight away
  const [pickOne, setPickOne] = useState(false);
  const busy = navigation.state !== "idle";

  const typed = text.trim();
  const searchFor = (value: string) => search.load(`/checkout?q=${encodeURIComponent(value)}`);
  // As you type, a moment after the last key
  useEffect(() => {
    if (!typed) return;
    const timer = setTimeout(() => searchFor(typed), 200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typed]);

  // What's been found for what's typed: the fetcher's answer, or the
  // page's own when it came with a search
  const results =
    search.data?.query === typed ? search.data.found : query === typed ? found : null;
  // While the next answer comes, the last one stays up, dimmed, rather
  // than the list emptying and filling again with each key
  const [lastResults, setLastResults] = useState(results);
  if (results && results !== lastResults) setLastResults(results);
  const shownResults = typed ? (results ?? lastResults) : null;
  const groups = shownResults ? byBook(shownResults) : [];
  const searching = Boolean(typed) && !results;

  useEffect(() => {
    if (pickOne && results && groups.length === 1) {
      setPickedKey(copyKey(groups[0][0]));
      setPickOne(false);
    } else if (pickOne && results) setPickOne(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results, pickOne]);

  // Lent or taken back: on to the next book. A book just added to the
  // shelf from a scan comes back picked.
  useEffect(() => {
    if (result && "done" in result && !("about" in result)) {
      setPickedKey(null);
      setText("");
    } else if (query && found) {
      const added = byBook(found);
      setText(query);
      if (added.length === 1) setPickedKey(copyKey(added[0][0]));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);

  // The picked book's copies as they are now, from what's out and what
  // was found
  const known = new Map<string, Copy>();
  for (const copy of [...(found ?? []), ...(search.data?.found ?? []), ...out]) known.set(copy.id, copy);
  const picked = pickedKey ? byBook([...known.values()]).find((copies) => copyKey(copies[0]) === pickedKey) ?? null : null;

  // Ready for the next book: a barcode reader plugged into a computer types
  // into whatever has focus. Not on a phone, where focus brings up the
  // keyboard over the camera.
  useEffect(() => {
    if (!picked && !camera && window.matchMedia("(pointer: fine)").matches) inputRef.current?.focus();
  }, [picked, camera]);

  // Names that went on the list leave the box, so they aren't added twice;
  // after an error they stay, to fix
  const namesAdded = result && "about" in result && "done" in result;
  useEffect(() => {
    if (namesAdded) namesRef.current?.reset();
  }, [location.key, namesAdded]);

  const outByPerson = new Map<string, number>();
  for (const copy of out) {
    if (copy.borrower) outByPerson.set(copy.borrower.id, (outByPerson.get(copy.borrower.id) ?? 0) + 1);
  }
  const pickedHere = picked?.some((copy) => !copy.borrower);

  return (
    <Layout title="Check-out desk">
      <section>
        <h2 className={sectionHeading}>Check-out desk</h2>
        <p className={`mt-1 max-w-xl text-pretty ${muted}`}>
          Lend books from your shelf to anyone, one after another: pick the book, then say who&apos;s
          taking it. Made for classrooms, little libraries and lending shelves.
        </p>
        {askClassroom ? <ClassroomAsk /> : null}

        {result && "done" in result && result.done && !("about" in result) ? (
          <p
            key={location.key}
            role="status"
            className="mt-4 flex max-w-2xl motion-safe:animate-rise-in items-center gap-2 rounded-lg bg-forest-600/[0.08] dark:bg-forest-400/10 px-4 py-3 text-sm font-medium text-forest-700 dark:text-forest-400">
            <span aria-hidden="true">✓</span>
            {result.done}
          </p>
        ) : null}
        {result && "error" in result && !("about" in result) ? (
          <p role="alert" className="mt-4 text-sm text-danger-700 dark:text-danger-400">
            {result.error}
          </p>
        ) : null}

        {bookCount === 0 ? (
          // Nothing to lend yet: books first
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
            with Title and Author columns. Then come back here to lend them.
          </EmptyList>
        ) : (
          <div className={`mt-5 max-w-2xl space-y-3 ${busy ? "opacity-70" : ""}`}>
            <Step number={1} title={picked ? "The book" : "Which book?"} active={!picked}>
              {picked ? (
                <div className="flex items-center gap-3 motion-safe:animate-rise-in">
                  <BookLine copies={picked} />
                  <button
                    type="button"
                    onClick={() => {
                      setPickedKey(null);
                      setText("");
                    }}
                    className={`${quietButton("md")} flex-shrink-0`}
                  >
                    Change
                  </button>
                </div>
              ) : (
                <>
                  {/* On a phone the camera is the quickest way in */}
                  {camera ? (
                    <div className="mb-3 max-w-md rounded-lg bg-stone-950 p-3">
                      <Camera
                        onIsbn={(isbn) => {
                          setCamera(false);
                          setText(isbn);
                          setPickOne(true);
                          searchFor(isbn);
                        }}
                      />
                    </div>
                  ) : null}
                  <form
                    role="search"
                    onSubmit={(event) => {
                      // A barcode reader types the number and presses Enter
                      event.preventDefault();
                      if (!typed) return;
                      setPickOne(true);
                      searchFor(typed);
                    }}
                    className="flex flex-wrap gap-2"
                  >
                    <input
                      ref={inputRef}
                      type="search"
                      value={text}
                      onChange={(event) => setText(event.target.value)}
                      aria-label="Title, author or ISBN"
                      placeholder="Title, author or ISBN"
                      autoComplete="off"
                      className={`${textField} min-w-0 flex-1 basis-56`}
                    />
                    <button
                      type="button"
                      onClick={() => setCamera(!camera)}
                      aria-pressed={camera}
                      className={`${quietButton("lg")} inline-flex items-center gap-2`}
                    >
                      <CameraIcon size={18} />
                      {camera ? "Stop scanning" : "Scan"}
                    </button>
                  </form>

                  {groups.length ? (
                    <ul
                      className={`mt-3 divide-y divide-stone-100 rounded-lg border border-stone-200 transition-opacity duration-150 dark:divide-stone-800 dark:border-stone-800 ${
                        searching ? "opacity-60" : ""
                      }`}
                    >
                      {groups.map((copies) => (
                        <li key={copies[0].id} className="motion-safe:animate-rise-in">
                          <button
                            type="button"
                            onClick={() => setPickedKey(copyKey(copies[0]))}
                            className="flex w-full items-center gap-3 px-3 py-2.5 hover:bg-stone-50 dark:hover:bg-stone-900 transition-colors"
                          >
                            <BookLine copies={copies} size="sm" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : typed && searching && !lastResults ? (
                    // Only for a slow answer (a barcode looked up on Open
                    // Library): a quick one never shows it
                    <p className={`mt-3 text-sm ${muted} animate-fade-in [animation-delay:400ms] [animation-fill-mode:both]`}>
                      Looking…
                    </p>
                  ) : typed && isbnForms(typed).length ? (
                    // A scanned book that isn't on the shelf: added here,
                    // without leaving the desk, and then it's ready to lend
                    <Form
                      method="post"
                      action={`/checkout?q=${encodeURIComponent(typed)}`}
                      preventScrollReset
                      className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 motion-safe:animate-fade-in"
                    >
                      <input type="hidden" name="intent" value="add" />
                      <input type="hidden" name="isbn" value={typed} />
                      <p className={`text-sm ${muted}`}>That book isn&apos;t on your shelf yet.</p>
                      <button type="submit" disabled={busy} className={`${quietButton("md")} disabled:cursor-wait disabled:opacity-60`}>
                        {busy ? "Adding…" : "Add it to my shelf"}
                      </button>
                    </Form>
                  ) : typed && typed.length > 1 ? (
                    <p className={`mt-3 text-sm ${muted} motion-safe:animate-fade-in`}>
                      Nothing on your shelf matches &ldquo;{typed}&rdquo;.{" "}
                      <Link
                        to={`/search?q=${encodeURIComponent(typed)}`}
                        className="font-medium text-stone-800 dark:text-stone-200 underline underline-offset-2"
                      >
                        Add it to your shelf
                      </Link>
                    </p>
                  ) : null}
                </>
              )}
            </Step>

            <Step
              number={2}
              title={picked && !pickedHere ? "Checking it back in?" : "Who's borrowing it?"}
              active={Boolean(picked)}
            >
              {picked ? (
                <WhoIsTaking
                  key={pickedKey}
                  copies={picked}
                  names={names}
                  friends={friends}
                  emailed={emailed}
                  byEmail={byEmail as "ok" | "confirm" | "off"}
                  weeks={weeks}
                  setWeeks={setWeeks}
                  weekChoices={weekChoices}
                  outCounts={outByPerson}
                />
              ) : (
                <p className={`text-sm ${muted}`}>Pick a book first.</p>
              )}
            </Step>
          </div>
        )}
      </section>

      {/* Nothing can be out from an empty shelf */}
      {bookCount > 0 || out.length > 0 ? (
        <section>
          <h2 className={sectionHeading}>
            Out now <span className={`ml-1 text-sm font-normal ${muted}`}>{out.length}</span>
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
          Borrowers <span className={`ml-1 text-sm font-normal ${muted}`}>{names.length || ""}</span>
        </h2>
        <p className={`mt-1 max-w-xl text-pretty text-sm ${muted}`}>
          {names.length
            ? "Everyone you've lent to here. They're suggested when you type a name, so regulars are one tap away."
            : "No one yet. People you lend to here are kept, so next time they're one tap away."}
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
        {/* For a class or a club: everyone ready before the first loan */}
        <details className="group mt-4 max-w-md" open={result && "about" in result && "error" in result ? true : undefined}>
          <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 py-1 [&::-webkit-details-marker]:hidden text-sm font-medium text-stone-700 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100">
            Add a class or a club at once
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden="true"
              className="text-stone-400 transition-transform group-open:rotate-180"
            >
              <path d="M6 9l6 6 6-6" />
            </svg>
          </summary>
          <Form ref={namesRef} method="post" action="/checkout" preventScrollReset className="mt-2">
            <input type="hidden" name="intent" value="addNames" />
            <label className="sr-only" htmlFor="names">
              Names, one a line
            </label>
            <textarea
              id="names"
              name="names"
              rows={4}
              placeholder={"One a line, or separated by commas\nSam Rivera\nAva Chen"}
              className={`${textField} text-sm`}
            />
            <button type="submit" className={`mt-2 ${quietButton("md")}`}>
              Add them
            </button>
          </Form>
        </details>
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

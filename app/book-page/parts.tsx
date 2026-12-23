import { useEffect, useRef, useState } from "react";
import { Link, useFetcher } from "react-router";

import CoverPlaceholder from "~/components/cover-placeholder";
import { PencilIcon, ReadIcon } from "~/components/icons";
import { quietButton, sectionHeading } from "~/components/ui";
import { useDates } from "~/components/use-time-zone";
import type { CoversResponse } from "~/routes/api.covers";
import { coverSrc } from "~/utils";

import { WaitingLine } from "./lending";
import type { BookData } from "./types";

// "1920–1986" from Open Library's free-form dates
// Grey bars holding the place of text that's still on its way, one per
// line and a line of body text tall, so nothing jumps when it lands
export function Placeholder({
  lines = 1,
  className = "",
}: {
  lines?: number;
  className?: string;
}) {
  return (
    <span aria-hidden="true" className={`block leading-relaxed ${className}`}>
      {Array.from({ length: lines }, (_, index) => (
        <span
          key={index}
          className={`block h-[1lh] py-[0.3em] ${
            index === lines - 1 && lines > 1 ? "w-2/3" : "w-full"
          }`}
        >
          <span className="block h-full rounded bg-stone-200/60 dark:bg-stone-800 motion-safe:animate-pulse" />
        </span>
      ))}
    </span>
  );
}

export function AboutAuthor({
  author,
}: {
  author: {
    key: string;
    name: string;
    bio: string | null;
    birthDate: string | null;
    deathDate: string | null;
    wikipedia: string | null;
  };
}) {
  const linkClass =
    "text-stone-500 dark:text-stone-400 underline underline-offset-2 decoration-stone-300 dark:decoration-stone-600 hover:text-stone-800 dark:hover:text-stone-200";

  const [open, setOpen] = useState(false);
  // Long enough to need cutting short? Guessed from the length first (so the
  // server and first paint agree), then measured once it's on screen
  const [long, setLong] = useState((author.bio?.length ?? 0) > 220);
  const bioRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const bio = bioRef.current;
    if (bio && !open) setLong(bio.scrollHeight > bio.clientHeight + 1);
  }, [open, author.bio]);
  const clipped = long && !open;

  // The first few lines of the bio, fading out, with the rest (and the
  // links) a tap away, under the author's own name. The bio usually opens
  // with the dates, so they don't repeat here.
  return (
    <section className="mt-10">
      <h2 className={`${sectionHeading} mb-2`}>
        {author.name ? `About ${author.name}` : "About the author"}
      </h2>
      {author.bio ? (
        <p
          ref={bioRef}
          id={`bio-${author.key}`}
          className={`summary max-w-150 text-pretty leading-relaxed text-stone-700 dark:text-stone-300 ${
            clipped
              ? "max-h-[4.875em] overflow-hidden [mask-image:linear-gradient(to_bottom,black_45%,transparent)]"
              : ""
          }`}
        >
          {author.bio}
        </p>
      ) : null}
      {long ? (
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls={`bio-${author.key}`}
          className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-stone-700 dark:text-stone-200 hover:text-stone-950 dark:hover:text-white"
        >
          {open ? "Show less" : "Read more"}
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={`text-stone-400 transition-transform ${open ? "rotate-180" : ""}`}
          >
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
      ) : null}
      {!clipped ? (
        <p className="mt-2 flex gap-4 text-sm">
          {author.wikipedia ? (
            <a
              href={author.wikipedia}
              target="_blank"
              rel="noopener noreferrer"
              className={linkClass}
            >
              Wikipedia
            </a>
          ) : null}
          <a
            href={`https://openlibrary.org/authors/${author.key}`}
            target="_blank"
            rel="noopener noreferrer"
            className={linkClass}
          >
            More on Open Library
          </a>
        </p>
      ) : null}
    </section>
  );
}

export function BookCover({
  src,
  title,
  author,
  onAddCover,
  fetching = false,
}: {
  src: string;
  title: string;
  author: string;
  // For the owner: the placeholder offers to fix a missing cover, and a
  // cover that's there opens the editor when clicked
  onAddCover?: () => void;
  // A pasted cover is being fetched and kept by the save that's under way
  fetching?: boolean;
}) {
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(!src);
  const showCover = (img: HTMLImageElement) => {
    // Open Library answers unknown covers with a 1x1 pixel, and a broken
    // image has no width at all
    if (img.naturalWidth <= 1) setError(true);
    else setLoaded(true);
  };
  // A new cover starts over: what the last one did is no guide to it.
  // Without this, a book whose cover had failed never showed the one
  // saved in its place until the page was reloaded.
  useEffect(() => {
    setLoaded(false);
    setError(!src);
  }, [src]);
  // The picture is on its way: being fetched by the save, or loading
  const waiting = fetching || Boolean(src && !loaded && !error);

  return (
    // The cover keeps its own proportions here (some are taller or wider
    // than 2:3); the placeholder holds a 2:3 space until it arrives
    <div
      className={`relative flex-shrink-0 w-[120px] md:w-[200px] lg:w-[240px] overflow-hidden rounded-xs shadow-sm ring-1 ring-stone-900/5 dark:ring-white/10 ${
        loaded && !error ? "" : "aspect-[2/3]"
      }`}
    >
      {!loaded || error ? (
        <CoverPlaceholder
          title={title}
          author={author}
          className={`absolute inset-0 ${waiting ? "animate-pulse" : ""}`}
          roomBelow={fetching || Boolean(error && onAddCover)}
        />
      ) : null}
      {fetching ? (
        <p
          role="status"
          className="absolute inset-x-2 bottom-2 rounded-md bg-white/90 dark:bg-stone-900/90 px-2 py-1.5 text-center text-xs font-medium text-stone-700 dark:text-stone-200 shadow-sm ring-1 ring-stone-900/10 dark:ring-white/10"
        >
          Fetching the cover…
        </p>
      ) : null}
      {error && onAddCover && !fetching ? (
        <button
          type="button"
          onClick={onAddCover}
          className="absolute inset-x-2 bottom-2 rounded-md bg-white/90 dark:bg-stone-900/90 px-2 py-1.5 text-xs font-medium text-stone-800 dark:text-stone-100 shadow-sm ring-1 ring-stone-900/10 dark:ring-white/10 hover:bg-white dark:hover:bg-stone-900 transition-colors"
        >
          Add a cover
        </button>
      ) : null}
      {!error && src ? (
        <img
          src={coverSrc(src)}
          // The title is the heading beside it. An empty alt also means a
          // cover that fails shows nothing at all, where Safari would draw
          // the title and a "?" over the placeholder until the page's
          // script noticed the failure
          alt=""
          // At the top of the page, so there's nothing to wait for; Safari
          // can also miss a lazy image's failure
          loading="eager"
          decoding="async"
          // Visible from the first paint; it fills the 2:3 box until its
          // own size is known, then keeps its proportions
          className={`w-full object-cover ${
            loaded
              ? // No taller than twice the width, however odd the image
                "relative block h-auto max-h-[240px] md:max-h-[400px] lg:max-h-[480px]"
              : "absolute inset-0 h-full"
          }`}
          // A cached cover can finish loading before React hydrates and
          // attaches onLoad, so also check it once it's in the page
          ref={(img) => {
            if (img?.complete) showCover(img);
          }}
          onLoad={(e) => showCover(e.currentTarget)}
          onError={() => setError(true)}
        />
      ) : null}
      {/* The whole cover is the button; its label shows on hover, or when
          reached by keyboard. A touch screen has no hover, so there a
          pencil stays in the corner. */}
      {loaded && !error && onAddCover && !fetching ? (
        <button
          type="button"
          onClick={onAddCover}
          aria-label="Change cover"
          className="group absolute inset-0 flex items-end justify-center p-2 focus-visible:outline-none"
        >
          <span className="inline-flex items-center gap-1.5 rounded-md bg-white/90 dark:bg-stone-900/90 px-2 py-1.5 text-xs font-medium text-stone-800 dark:text-stone-100 shadow-sm ring-1 ring-stone-900/10 dark:ring-white/10 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 pointer-coarse:hidden">
            <PencilIcon size={12} />
            Change cover
          </span>
          <span className="absolute right-1.5 bottom-1.5 hidden h-7 w-7 items-center justify-center rounded-full bg-white/90 dark:bg-stone-900/90 text-stone-700 dark:text-stone-200 shadow-sm ring-1 ring-stone-900/10 dark:ring-white/10 pointer-coarse:flex">
            <PencilIcon size={14} />
          </span>
        </button>
      ) : null}
    </div>
  );
}

// For the owner, when the title came with a listing's clutter: the cleaner
// one to take in a tap, or to turn down for good
export function TitleSuggestion({ title }: { title: string }) {
  const fetcher = useFetcher();
  // Answered: it goes at once
  if (fetcher.state !== "idle") return null;
  return (
    <fetcher.Form
      method="post"
      className="flex max-w-150 flex-wrap items-center gap-x-4 gap-y-3 rounded-md border border-stone-200 px-4 py-3 dark:border-stone-700 md:mt-6"
    >
      <p className="min-w-0 flex-1 basis-56 text-sm text-stone-600 [overflow-wrap:anywhere] dark:text-stone-300">
        Should the title be{" "}
        <span className="font-medium text-stone-900 dark:text-stone-100">
          {title}
        </span>
        ?
      </p>
      <div className="flex gap-2">
        <button type="submit" name="intent" value="fixTitle" className={quietButton("md")}>
          Change it
        </button>
        <button type="submit" name="intent" value="keepTitle" className={quietButton("md")}>
          Keep as is
        </button>
      </div>
    </fetcher.Form>
  );
}

// For someone who came to borrow and has no books of their own here: they
// know how it works by now, and have a friend to lend to
export function AddYours({ name }: { name: string }) {
  const fetcher = useFetcher();
  if (fetcher.state !== "idle") return null;
  return (
    <section
      aria-labelledby="add-yours"
      className="rounded-md border border-stone-200 px-4 py-3.5 text-sm dark:border-stone-700 md:mt-6 max-w-150"
    >
      <h2 id="add-yours" className="font-medium text-stone-900 dark:text-stone-100">
        Have books {name} might like?
      </h2>
      <p className="mt-0.5 text-stone-600 dark:text-stone-300">
        Add a few to your shelf, and {name} can borrow from you too.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {/* Scanning takes a camera to hold up to the shelf */}
        <Link to="/search?scan=1" className={`${quietButton("md")} sm:hidden`}>
          Scan barcodes
        </Link>
        <Link to="/search" className={quietButton("md")}>
          Add books
        </Link>
        <fetcher.Form method="post">
          <input type="hidden" name="intent" value="dismissAddYours" />
          <button
            type="submit"
            className="px-2 py-1.5 text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200"
          >
            Not now
          </button>
        </fetcher.Form>
      </div>
    </section>
  );
}

// A few facts beside the cover: where the book is, when it arrived, how
// often it's been lent
export function BookFacts({ data }: { data: BookData }) {
  const { daysUntil, dueText } = useDates();
  const { book } = data;
  const rows: [string, React.ReactNode][] = [];

  // Where it is shows in the label under the cover for the owner, and
  // "Available" goes without saying beside Ask to borrow
  if (!data.isOwner && !data.isBorrower && book.borrower) {
    // When to expect it back, while that's still ahead: a late one is
    // between its owner and borrower
    const due = book.dueDate && daysUntil(book.dueDate) >= 0 ? dueText(book.dueDate) : null;
    rows.push(["Status", due ? `Out on loan, ${due}` : "Out on loan"]);
  }
  if (rows.length === 0 && data.waiting.length === 0) return null;

  return (
    <>
      {rows.length > 0 ? (
        // Short labels in a narrow column, values right beside them
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-stone-500 dark:text-stone-400">{label}</dt>
              <dd className="text-stone-800 dark:text-stone-200">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {data.waiting.length > 0 ? <WaitingLine data={data} /> : null}
    </>
  );
}

// Covers for this book from Google Books and Open Library, with the one it
// has now first, to tap rather than paste a link to. A row to scroll
// sideways on a phone; wrapping on wider screens.
export function CoverPicker({
  bookId,
  current,
  selected,
  onPick,
}: {
  bookId: string;
  // The cover the book has now, offered first so it can be picked back
  current: string;
  selected: string;
  onPick: (url: string) => void;
}) {
  const fetcher = useFetcher<{ covers: CoversResponse; failed?: boolean }>({
    key: `covers-${bookId}`,
  });
  const { load } = fetcher;
  const loaded = fetcher.data !== undefined;
  // Asked for as soon as the form opens: a cover to tap is what gets used,
  // where a link to fetch them first went unnoticed
  useEffect(() => {
    if (!loaded) load(`/api/covers?bookId=${bookId}`);
  }, [loaded, load, bookId]);
  const loading = fetcher.state !== "idle" || !loaded;
  const failed = fetcher.data?.failed === true;
  // A dozen is plenty to choose from: Google's first, then Open Library's
  const found = (fetcher.data?.covers ?? [])
    .filter((cover) => cover.full !== current)
    .slice(0, 12);
  const options: { id: string; thumb: string; full: string; label: string }[] = [
    ...(current
      ? [{ id: "current", thumb: coverSrc(current, "M"), full: current, label: "Current cover" }]
      : []),
    ...found.map((cover) => ({ ...cover, label: `From ${cover.source}` })),
  ];

  const tile = "h-30 w-20 shrink-0 overflow-hidden rounded-xs";
  return (
    <div>
      <ul
        className="-mx-4 flex gap-3 overflow-x-auto px-4 pt-1 pb-2 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
        aria-label="Covers to choose from"
        aria-busy={loading}
      >
        {options.map((cover) => {
          const picked = selected === cover.full;
          return (
            <li key={cover.id} className="shrink-0">
              <button
                type="button"
                onClick={() => onPick(cover.full)}
                aria-pressed={picked}
                aria-label={cover.label}
                title={cover.label}
                className={`relative block ${tile} bg-stone-100 dark:bg-stone-800 transition-shadow ${
                  picked
                    ? "ring-2 ring-stone-900 ring-offset-2 ring-offset-white dark:ring-stone-100 dark:ring-offset-stone-950"
                    : "ring-1 ring-stone-900/10 dark:ring-white/10 hover:ring-stone-400"
                }`}
              >
                <img
                  src={cover.thumb}
                  alt=""
                  loading="lazy"
                  // Whole, to see what each one is
                  className="h-full w-full object-contain"
                />
                {picked ? (
                  <span className="absolute right-1 bottom-1 flex h-5 w-5 items-center justify-center rounded-full bg-stone-900 text-white shadow-sm dark:bg-stone-100 dark:text-stone-900">
                    <ReadIcon size={12} />
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
        {loading
          ? Array.from({ length: 4 }, (_, index) => (
              <li key={`waiting-${index}`} aria-hidden="true" className="shrink-0">
                <span className={`block ${tile} animate-pulse bg-stone-100 dark:bg-stone-800`} />
              </li>
            ))
          : null}
      </ul>
      <p className="mt-1 text-xs text-stone-500 dark:text-stone-400" role="status">
        {loading
          ? "Looking on Open Library and Google Books…"
          : failed
            ? (
                <>
                  Covers aren&rsquo;t loading right now.{" "}
                  <button
                    type="button"
                    onClick={() => load(`/api/covers?bookId=${bookId}`)}
                    className="text-stone-600 underline underline-offset-2 dark:text-stone-300"
                  >
                    Try again
                  </button>
                </>
              )
            : found.length === 0
              ? "No other covers for this book yet."
              : "Tap one to use it, then save."}
      </p>
    </div>
  );
}

// A bar along the bottom of a phone's screen that stands in for the main
// action once it's scrolled off the top. Tapping it goes back up to the
// real one (opening it, for lending), so there's one form, not two.
export function ActionBar({
  target,
  label,
  className,
  onClick,
  form,
}: {
  target: React.RefObject<HTMLElement | null>;
  label: string;
  className: string;
  onClick?: () => void;
  // The form it submits, when it does the thing rather than scrolling to it
  form?: string;
}) {
  const [away, setAway] = useState(false);
  const [atFooter, setAtFooter] = useState(false);
  useEffect(() => {
    const element = target.current;
    if (!element) return;
    // Away only once it's above the screen (or under the sticky header),
    // not before it's reached
    const observer = new IntersectionObserver(
      ([entry]) =>
        setAway(!entry.isIntersecting && entry.boundingClientRect.top < 0),
      { rootMargin: "-56px 0px 0px 0px" },
    );
    observer.observe(element);
    // And out of the way of the site's footer at the very end, once it's
    // well onto the screen rather than just peeking in at the bottom
    const footer = document.querySelector("footer");
    const footerObserver = new IntersectionObserver(
      ([entry]) => setAtFooter(entry.isIntersecting),
      { rootMargin: "0px 0px -30% 0px" },
    );
    if (footer) footerObserver.observe(footer);
    return () => {
      observer.disconnect();
      footerObserver.disconnect();
    };
  }, [target]);
  const shown = away && !atFooter;

  return (
    <div
      inert={!shown}
      className={`fixed inset-x-0 bottom-[var(--bottom-nav-now,0px)] z-30 border-t border-stone-200 dark:border-stone-800 bg-white/95 dark:bg-stone-950/95 backdrop-blur px-4 pt-3 pb-[max(0.75rem,calc(env(safe-area-inset-bottom)-var(--bottom-nav-now,0px)))] transition-[transform,bottom] duration-200 motion-reduce:transition-none md:hidden ${
        shown ? "translate-y-0" : "translate-y-full"
      }`}
    >
      <button
        type={form ? "submit" : "button"}
        form={form}
        onClick={() => {
          if (form) return;
          onClick?.();
          // After the form opens, so it lands in view whole. A jump, not a
          // glide: the form growing above the screen cut a smooth scroll short
          requestAnimationFrame(() =>
            target.current?.scrollIntoView({ block: "center" }),
          );
        }}
        className={`w-full ${className}`}
      >
        {label}
      </button>
    </div>
  );
}

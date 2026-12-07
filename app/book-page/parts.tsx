import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";

import CoverPlaceholder from "~/components/cover-placeholder";
import { PencilIcon } from "~/components/icons";
import { sectionHeading } from "~/components/ui";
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
          reached by keyboard */}
      {loaded && !error && onAddCover && !fetching ? (
        <button
          type="button"
          onClick={onAddCover}
          aria-label="Change cover"
          className="group absolute inset-0 flex items-end justify-center p-2 focus-visible:outline-none"
        >
          <span className="inline-flex items-center gap-1.5 rounded-md bg-white/90 dark:bg-stone-900/90 px-2 py-1.5 text-xs font-medium text-stone-800 dark:text-stone-100 shadow-sm ring-1 ring-stone-900/10 dark:ring-white/10 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
            <PencilIcon size={12} />
            Change cover
          </span>
        </button>
      ) : null}
    </div>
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

// Covers Open Library has for this book, to choose from instead of
// pasting a URL. Loads only when asked for.
export function CoverPicker({
  bookId,
  selected,
  onPick,
}: {
  bookId: string;
  selected: string;
  onPick: (url: string) => void;
}) {
  const fetcher = useFetcher<{ covers: CoversResponse; failed?: boolean }>({
    key: `covers-${bookId}`,
  });
  const covers = fetcher.data?.covers;
  const failed = fetcher.data?.failed === true;
  const loading = fetcher.state !== "idle";

  if (!covers || failed) {
    return (
      <p className="mt-3 text-sm text-stone-500 dark:text-stone-400">
        {failed && !loading ? "Covers aren't loading right now. " : null}
        <button
          type="button"
          disabled={loading}
          onClick={() => fetcher.load(`/api/covers?bookId=${bookId}`)}
          className="text-stone-700 dark:text-stone-200 underline-offset-2 decoration-stone-300 dark:decoration-stone-600 hover:underline disabled:opacity-60"
        >
          {loading
            ? "Looking for covers, which can take a few seconds…"
            : failed
              ? "Try again"
              : "Or pick another cover for it"}
        </button>
      </p>
    );
  }
  if (covers.length === 0) {
    return (
      <p className="mt-3 text-sm text-stone-500 dark:text-stone-400">
        There are no other covers for this book yet.
      </p>
    );
  }
  return (
    <ul
      className="mt-3 flex flex-wrap gap-2"
      aria-label="Covers on Open Library"
    >
      {covers.map((cover) => {
        const picked = selected === cover.full;
        return (
          <li key={cover.id}>
            <button
              type="button"
              onClick={() => onPick(cover.full)}
              aria-pressed={picked}
              className={`block h-24 w-16 overflow-hidden rounded-xs bg-stone-100 dark:bg-stone-800 transition-shadow ${
                picked
                  ? "ring-2 ring-stone-900 dark:ring-stone-100"
                  : "ring-1 ring-stone-900/10 dark:ring-white/10 hover:ring-stone-400"
              }`}
            >
              <img
                src={cover.thumb}
                alt=""
                loading="lazy"
                className="h-full w-full object-cover"
              />
            </button>
          </li>
        );
      })}
    </ul>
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

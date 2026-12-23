import { useState } from "react";

import { BOOK_SHAPE, coverShape } from "~/cover-shape";
import { coverSrc } from "~/utils";

import CoverPlaceholder from "./cover-placeholder";

// How narrow and how wide a cover may be when its box takes its shape: a
// mass-market paperback at the narrow end, a landscape picture book at the
// wide one
const MOST_NARROW = 0.58;
const MOST_WIDE = 1.35;

// A book's cover in a clipped box, over the title-and-author placeholder.
// The box is the caller's, usually 2:3. A square or wide cover is shown
// whole inside it rather than cut to fit, and the box keeps its room, so
// nothing around it moves.
// The placeholder shows while the picture loads and stays if there is no
// picture, if it fails to load, or if Open Library answers with its 1x1
// "no cover" pixel. It's checked once the image is in the page as well,
// since a cached cover can load or fail before React attaches its
// handlers, which otherwise leaves the browser's broken-image icon.
export default function BookCover({
  cover,
  src,
  srcSet,
  sizes,
  size = "M",
  title,
  author,
  alt = "",
  className = "",
  eager = false,
  compact = false,
  shape = false,
  priority = false,
  tag,
  stands = false,
  frame = "",
  onSettled,
}: {
  // The cover's address as stored, turned into the site's own URL at `size`
  cover?: string | null;
  // Or the exact image sources, when the caller has worked them out
  src?: string;
  srcSet?: string;
  sizes?: string;
  size?: "M" | "L";
  title: string;
  author?: string | null;
  alt?: string;
  className?: string;
  // The first row of a page is usually on screen right away
  eager?: boolean;
  // A tiny tile: the placeholder shows one letter, not the title
  compact?: boolean;
  // The box itself takes the cover's shape, within reason, leaving no room
  // around it. Before it loads, a usual 2:3.
  shape?: boolean;
  // The one picture the page is about: fetched first, ahead of the rest
  priority?: boolean;
  // A tag over the cover's top corner (Lent out); the placeholder's title
  // starts below it
  tag?: React.ReactNode;
  // In a grid, a cover shorter than its box stands at the foot of it, as on
  // a shelf, so the titles below stay right under it. Beside text, it's
  // centered.
  stands?: boolean;
  // Classes for the cover itself, not its box: a shadow, a ring
  frame?: string;
  // Once it has loaded or failed, or there's nothing to load
  onSettled?: () => void;
}) {
  const source = src ?? (cover ? coverSrc(cover, size) : null);
  // Given how wide it shows (sizes), an Open Library cover also offers its
  // large scan, so a sharp screen fetches that instead of stretching the
  // medium one
  const sharp =
    !src && !srcSet && sizes && source && /-[ML]\.jpg$/.test(source)
      ? `${source.replace(/-[ML]\.jpg$/, "-M.jpg")} 180w, ${source.replace(/-[ML]\.jpg$/, "-L.jpg")} 400w`
      : undefined;
  const sources = srcSet ?? sharp;
  const [state, setState] = useState<"loading" | "shown" | "failed">(
    source ? "loading" : "failed",
  );
  const [ratio, setRatio] = useState(BOOK_SHAPE);
  const check = (img: HTMLImageElement) => {
    const failed = img.naturalWidth <= 1;
    setState(failed ? "failed" : "shown");
    onSettled?.();
    if (failed || img.naturalHeight === 0) return;
    setRatio(
      shape
        ? Math.min(
            MOST_WIDE,
            Math.max(MOST_NARROW, img.naturalWidth / img.naturalHeight),
          )
        : coverShape(img.naturalWidth, img.naturalHeight),
    );
  };
  // Wider than its box: whole, as wide as the box and as tall as that makes it
  const whole = !shape && state === "shown" && ratio > BOOK_SHAPE;

  // Small corners: scans often carry a thin border, and tight corners keep
  // it reading as part of the cover rather than a clipped edge
  return (
    // The name is on a layer over the picture, not the picture: a picture with alt text that
    // fails shows that text and a "?" until the failure is noticed, where
    // one with an empty alt shows nothing over the placeholder
    <span
      className={`relative block rounded-xs ${className}`}
      style={shape ? { aspectRatio: ratio } : undefined}
    >
      <span
        className={`absolute block overflow-hidden rounded-[inherit] ring-1 ring-stone-900/5 dark:ring-white/10 ${frame} ${
          whole
            ? stands
              ? "inset-x-0 bottom-0"
              : "inset-x-0 top-1/2 -translate-y-1/2"
            : "inset-0"
        }`}
        style={whole ? { aspectRatio: ratio } : undefined}
      >
        {state !== "shown" ? (
          <CoverPlaceholder
            title={title}
            author={author}
            compact={compact}
            roomAbove={Boolean(tag)}
            className="absolute inset-0"
          />
        ) : null}
        {source && state !== "failed" ? (
          <img
            src={source}
            srcSet={sources}
            sizes={sources ? sizes : undefined}
            alt=""
            loading={eager || priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : undefined}
            decoding="async"
            // Visible from the first paint, over the placeholder
            className="relative h-full w-full object-cover"
            ref={(img) => {
              if (img?.complete) check(img);
            }}
            onLoad={(e) => check(e.currentTarget)}
            onError={() => {
              setState("failed");
              onSettled?.();
            }}
          />
        ) : null}
        {/* Beside the tag, not around it: what's inside an image isn't read */}
        {alt ? <span role="img" aria-label={alt} className="absolute inset-0" /> : null}
        {tag}
      </span>
    </span>
  );
}

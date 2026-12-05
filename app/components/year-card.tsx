import { useEffect, useRef, useState } from "react";

import { coverSrc } from "~/utils";

import { primaryButton, quietButton } from "./ui";

// The year in review as one picture to post: 1080 by 1350, the shape
// Instagram and most phones show whole. Drawn in the browser, so it has the
// site's own fonts, from covers served by Stacks itself (a canvas can't
// export pictures from other sites).

const WIDTH = 1080;
const HEIGHT = 1350;
const PAD = 84;

// stone and forest, as the site uses them
const INK = "#1c1917";
const MUTED = "#78716c";
const RULE = "#e7e5e4";
const PAPER = "#fafaf9";
const TILE = "#e7e5e4";
const FOREST = "#1f6b4e";

const SANS = '"Source Sans 3", system-ui, sans-serif';
const SERIF = '"Source Serif 4", Georgia, serif';

export interface CardData {
  year: number;
  name: string;
  books: number;
  pages: number;
  lent: number;
  borrowed: number;
  added: number;
  covers: string[];
  highlight: { label: string; value: string } | null;
}

const format = (value: number) => value.toLocaleString("en-US");
const plural = (count: number, one: string) => `${count === 1 ? one : `${one}s`}`;

// Covers that can go on the canvas: the site's own copies only
const drawable = (covers: string[]) =>
  covers.map((cover) => coverSrc(cover, "M")).filter((src) => src.startsWith("/"));

// A cover, or nothing if it's missing or slow: the card doesn't wait long
function loadImage(src: string) {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image();
    const timer = setTimeout(() => resolve(null), 6000);
    image.onload = () => {
      clearTimeout(timer);
      resolve(image.naturalWidth > 1 ? image : null);
    };
    image.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    image.src = src;
  });
}

// Text cut to fit, with an ellipsis
function fit(context: CanvasRenderingContext2D, text: string, width: number) {
  if (context.measureText(text).width <= width) return text;
  let cut = text;
  while (cut.length > 1 && context.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

async function draw(canvas: HTMLCanvasElement, data: CardData) {
  await Promise.all([
    document.fonts.load(`600 64px ${SERIF}`),
    document.fonts.load(`400 32px ${SANS}`),
    document.fonts.load(`600 32px ${SANS}`),
  ]).catch(() => undefined);
  const context = canvas.getContext("2d");
  if (!context) return;
  context.fillStyle = PAPER;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.textBaseline = "alphabetic";

  // The wordmark, small, and the year, large
  context.fillStyle = INK;
  context.font = `600 40px ${SERIF}`;
  context.fillText("Stacks", PAD, PAD + 30);
  const s = context.measureText("S").width;
  context.fillStyle = FOREST;
  context.fillRect(PAD + 1, PAD + 30 + 2, s * 0.5, 4);

  context.fillStyle = INK;
  context.font = `600 168px ${SERIF}`;
  context.fillText(String(data.year), PAD - 6, PAD + 230);
  context.fillStyle = MUTED;
  context.font = `400 44px ${SANS}`;
  context.fillText(fit(context, `${data.name}'s year in books`, WIDTH - PAD * 2), PAD, PAD + 296);

  // The two numbers that matter most, side by side
  const figures = [
    { value: format(data.books), label: `${plural(data.books, "book")} read` },
    { value: format(data.pages), label: plural(data.pages, "page") },
  ];
  figures.forEach((figure, index) => {
    const x = PAD + index * ((WIDTH - PAD * 2) / 2);
    context.fillStyle = INK;
    context.font = `600 112px ${SANS}`;
    context.fillText(figure.value, x - 4, PAD + 460);
    context.fillStyle = MUTED;
    context.font = `400 36px ${SANS}`;
    context.fillText(figure.label, x, PAD + 512);
  });

  // The rest in a row under a rule
  context.fillStyle = RULE;
  context.fillRect(PAD, PAD + 560, WIDTH - PAD * 2, 2);
  const row = [
    { value: format(data.lent), label: "lent" },
    { value: format(data.borrowed), label: "borrowed" },
    { value: format(data.added), label: "added" },
  ];
  row.forEach((item, index) => {
    const x = PAD + index * ((WIDTH - PAD * 2) / 3);
    context.fillStyle = INK;
    context.font = `600 56px ${SANS}`;
    context.fillText(item.value, x - 2, PAD + 652);
    context.fillStyle = MUTED;
    context.font = `400 32px ${SANS}`;
    context.fillText(`${plural(Number(item.value.replace(/,/g, "")), "book")} ${item.label}`, x, PAD + 696);
  });

  // A row or two of covers from the year, most recent first; books
  // without one are left out rather than shown as blanks
  const sources = drawable(data.covers).slice(-24).reverse();
  const images = (await Promise.all(sources.map(loadImage))).filter(
    (image): image is HTMLImageElement => image !== null,
  );
  // The covers fill the band between the numbers and the footer: two rows
  // of eight when there are sixteen, else one row of up to six, centred
  const top = PAD + 750;
  const band = 320;
  const gap = 16;
  const two = images.length >= 16;
  const columns = two ? 8 : 6;
  const coverWidth = (WIDTH - PAD * 2 - gap * (columns - 1)) / columns;
  const coverHeight = coverWidth * 1.5;
  const shown = images.slice(0, two ? 16 : 6);
  const rows = two ? 2 : 1;
  const coverTop = top + (band - (coverHeight * rows + gap * (rows - 1))) / 2;
  const inRow = Math.min(shown.length, columns);
  const left = PAD + ((columns - inRow) * (coverWidth + gap)) / 2;
  shown.forEach((image, index) => {
    const x = left + (index % columns) * (coverWidth + gap);
    const y = coverTop + Math.floor(index / columns) * (coverHeight + gap);
    context.save();
    context.beginPath();
    context.roundRect(x, y, coverWidth, coverHeight, 6);
    context.clip();
    context.fillStyle = TILE;
    context.fill();
    // Fill the tile, cropping whatever doesn't fit
    const scale = Math.max(coverWidth / image.naturalWidth, coverHeight / image.naturalHeight);
    const w = image.naturalWidth * scale;
    const h = image.naturalHeight * scale;
    context.drawImage(image, x + (coverWidth - w) / 2, y + (coverHeight - h) / 2, w, h);
    context.restore();
  });

  // One line on what stood out, and where it's from
  const foot = HEIGHT - PAD + 8;
  if (data.highlight) {
    context.fillStyle = MUTED;
    context.font = `400 32px ${SANS}`;
    const label = `${data.highlight.label}: `;
    context.fillText(label, PAD, foot - 64);
    const labelWidth = context.measureText(label).width;
    context.fillStyle = INK;
    context.font = `600 32px ${SANS}`;
    context.fillText(fit(context, data.highlight.value, WIDTH - PAD * 2 - labelWidth), PAD + labelWidth, foot - 64);
  }
  context.fillStyle = MUTED;
  context.font = `400 28px ${SANS}`;
  context.fillText("bookstacks.app", PAD, foot);
}

export default function YearCard({ data }: { data: CardData }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const file = `stacks-${data.year}-in-books.png`;

  useEffect(() => {
    let current = true;
    setReady(false);
    if (canvas.current) {
      void draw(canvas.current, data).then(() => {
        if (current) setReady(true);
      });
    }
    // Phones can hand the picture straight to an app; most computers can't
    const probe = new File([""], file, { type: "image/png" });
    setCanShare(typeof navigator.canShare === "function" && navigator.canShare({ files: [probe] }));
    return () => {
      current = false;
    };
  }, [data, file]);

  const blob = () =>
    new Promise<Blob | null>((resolve) => {
      if (canvas.current) canvas.current.toBlob(resolve, "image/png");
      else resolve(null);
    });

  const download = async () => {
    const png = await blob();
    if (!png) return;
    const url = URL.createObjectURL(png);
    const link = document.createElement("a");
    link.href = url;
    link.download = file;
    // In the page while it's clicked, as some browsers need
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const share = async () => {
    const png = await blob();
    if (!png) return;
    try {
      await navigator.share({
        files: [new File([png], file, { type: "image/png" })],
        title: `My ${data.year} in books`,
      });
    } catch {
      // Closed without sharing
    }
  };

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-end">
      <canvas
        ref={canvas}
        width={WIDTH}
        height={HEIGHT}
        role="img"
        aria-label={`${data.year} in books: ${data.books} read, ${data.pages} pages, ${data.lent} lent, ${data.borrowed} borrowed, ${data.added} added`}
        className="w-64 rounded-lg border border-stone-200 shadow-sm dark:border-stone-800"
      />
      <div className="flex w-64 flex-col gap-2 sm:w-auto">
        {canShare ? (
          <button type="button" onClick={share} disabled={!ready} className={primaryButton("md")}>
            Share
          </button>
        ) : null}
        <button
          type="button"
          onClick={download}
          disabled={!ready}
          className={canShare ? quietButton("md") : primaryButton("md")}
        >
          Download the picture
        </button>
      </div>
    </div>
  );
}

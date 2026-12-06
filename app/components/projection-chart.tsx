import { useEffect, useRef, useState } from "react";

// One number over time and where it's heading: the past as a solid line,
// the recent weekly pace carried on as a dashed one, and a soft band out
// to where it lands if growth keeps compounding. One hue, so nothing rests
// on telling colors apart: solid, dashed and band say which is which.

const HEIGHT = 180;
const MARGIN = { top: 12, right: 52, bottom: 24, left: 44 };

export const formatCount = (value: number) => {
  const rounded = Math.round(value);
  if (rounded >= 100000) return `${Math.round(rounded / 1000)}k`;
  if (rounded >= 10000) return `${(rounded / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return rounded.toLocaleString("en-US");
};

// Dates in UTC, so the server's page and the browser's agree
export const monthYear = (time: number) =>
  new Date(time).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
const dayDate = (time: number) =>
  new Date(time).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

// A round top for the axis: 1, 2, 2.5 or 5 times a power of ten
function niceMax(value: number) {
  if (value <= 4) return 4;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((n) => n * power >= value) ?? 10;
  return step * power;
}

// The chart's width as laid out, so text stays its real size on a phone
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(560);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(260, Math.round(entry.contentRect.width))));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

export default function ProjectionChart({
  label,
  noun,
  times,
  future,
  history,
  steady,
  compounding,
}: {
  label: string;
  // What one of it is called, for the readout: ["person", "people"]
  noun: [string, string];
  times: number[];
  future: number[];
  history: number[];
  steady: number[];
  compounding: number[];
}) {
  const [ref, width] = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const now = times.at(-1) ?? 0;
  const last = history.at(-1) ?? 0;
  const all = [...times, ...future];
  const start = all[0] ?? now;
  const end = all.at(-1) ?? now;
  // Scaled to the past and the steady pace: compounding can run a hundred
  // times higher in a year, which would flatten everything else. The band
  // is cut off at the top, and its end value is written there.
  const top = niceMax(Math.max(1, ...history, ...steady) * 1.25);
  const clipped = Math.max(...compounding, 0) > top;
  const plotWidth = width - MARGIN.left - MARGIN.right;
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const x = (time: number) => MARGIN.left + (end === start ? 0 : ((time - start) / (end - start)) * plotWidth);
  const y = (value: number) => MARGIN.top + plotHeight - (Math.min(value, top) / top) * plotHeight;
  const line = (points: [number, number][]) =>
    points.map(([time, value], index) => `${index ? "L" : "M"}${x(time).toFixed(1)},${y(value).toFixed(1)}`).join("");

  const past = line(times.map((time, index) => [time, history[index]]));
  const pace = line([[now, last], ...future.map((time, index): [number, number] => [time, steady[index]])]);
  const upper = future.map((time, index): [number, number] => [time, Math.max(steady[index], compounding[index])]);
  const lower = future.map((time, index): [number, number] => [time, Math.min(steady[index], compounding[index])]);
  const band = future.length ? `${line([[now, last], ...upper])}${line([...lower].reverse()).replace(/^M/, "L")}Z` : "";

  const isPast = (index: number) => index < times.length;
  const readout = (index: number) => {
    const count = (value: number) => `${formatCount(value)} ${Math.round(value) === 1 ? noun[0] : noun[1]}`;
    if (isPast(index)) return { time: times[index], lines: [[count(history[index]), index === times.length - 1 ? "today" : ""]] };
    const at = index - times.length;
    return {
      time: future[at],
      lines: [
        [count(steady[at]), "at the steady pace"],
        [count(compounding[at]), "if growth compounds"],
      ],
    };
  };
  const pick = (clientX: number, box: DOMRect) => {
    const time = start + ((clientX - box.left - MARGIN.left) / plotWidth) * (end - start);
    let best = 0;
    all.forEach((candidate, index) => {
      if (Math.abs(candidate - time) < Math.abs(all[best] - time)) best = index;
    });
    setActive(best);
  };
  const shown = active === null ? null : readout(active);
  const activeX = active === null ? 0 : x(all[active]);
  const steadyEnd = steady.at(-1);
  const compoundingEnd = compounding.at(-1);
  // The two end labels, apart enough to read
  const endLabels =
    steadyEnd === undefined || compoundingEnd === undefined
      ? []
      : Math.abs(y(steadyEnd) - y(compoundingEnd)) < 14
        ? [{ value: steadyEnd, at: y(steadyEnd) }]
        : [
            { value: steadyEnd, at: y(steadyEnd) },
            { value: compoundingEnd, at: y(compoundingEnd) },
          ];

  return (
    <div ref={ref} className="relative mt-3">
      <svg
        width={width}
        height={HEIGHT}
        role="img"
        aria-label={`${label}: ${formatCount(last)} now, ${formatCount(steadyEnd ?? last)} by ${monthYear(end)} at the steady pace, ${formatCount(compoundingEnd ?? last)} if growth compounds`}
        tabIndex={0}
        className="block touch-none select-none outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
        onPointerMove={(event) => pick(event.clientX, event.currentTarget.getBoundingClientRect())}
        onPointerDown={(event) => pick(event.clientX, event.currentTarget.getBoundingClientRect())}
        onPointerLeave={() => setActive(null)}
        onFocus={() => setActive(times.length - 1)}
        onBlur={() => setActive(null)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          setActive((index) =>
            Math.max(0, Math.min(all.length - 1, (index ?? times.length - 1) + (event.key === "ArrowRight" ? 1 : -1))),
          );
        }}
      >
        {/* Gridlines, quiet, with the scale on the left */}
        {[0, top / 2, top].map((value) => (
          <g key={value}>
            <line
              x1={MARGIN.left}
              x2={width - MARGIN.right}
              y1={y(value)}
              y2={y(value)}
              className="stroke-stone-200 dark:stroke-stone-800"
              strokeWidth={1}
            />
            <text
              x={MARGIN.left - 8}
              y={y(value)}
              dy="0.32em"
              textAnchor="end"
              className="fill-stone-500 text-[11px] tabular-nums dark:fill-stone-400"
            >
              {formatCount(value)}
            </text>
          </g>
        ))}
        {/* Today, where the past ends and the projection starts */}
        <line
          x1={x(now)}
          x2={x(now)}
          y1={MARGIN.top}
          y2={MARGIN.top + plotHeight}
          className="stroke-stone-300 dark:stroke-stone-700"
          strokeWidth={1}
        />
        <defs>
          <clipPath id={`plot-${label.replace(/\W+/g, "-")}`}>
            <rect x={MARGIN.left} y={MARGIN.top} width={plotWidth} height={plotHeight} />
          </clipPath>
        </defs>
        <g className="text-forest-600 dark:text-forest-400" clipPath={`url(#plot-${label.replace(/\W+/g, "-")})`}>
          {band ? <path d={band} fill="currentColor" fillOpacity={0.14} stroke="none" /> : null}
          <path d={past} fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {future.length ? (
            <path
              d={pace}
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeDasharray="5 4"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ) : null}
        </g>
        {endLabels.map(({ value, at }) => (
          <text
            key={at}
            x={width - MARGIN.right + 6}
            y={at}
            dy="0.32em"
            className="fill-stone-600 text-[11px] tabular-nums dark:fill-stone-300"
          >
            {clipped && value === compoundingEnd ? `↑ ${formatCount(value)}` : formatCount(value)}
          </text>
        ))}
        {[
          { time: start, anchor: "start" as const, text: monthYear(start) },
          { time: now, anchor: "middle" as const, text: "Today" },
          { time: end, anchor: "end" as const, text: monthYear(end) },
        ]
          // Today is labelled only where it doesn't crowd an end's date
          .filter((tick) => tick.time !== now || (x(now) - x(start) > 60 && x(end) - x(now) > 60))
          .map((tick) => (
            <text
              key={tick.text + tick.anchor}
              x={x(tick.time)}
              y={HEIGHT - 6}
              textAnchor={tick.anchor}
              className="fill-stone-500 text-[11px] dark:fill-stone-400"
            >
              {tick.text}
            </text>
          ))}
        {active !== null ? (
          <g pointerEvents="none">
            <line
              x1={activeX}
              x2={activeX}
              y1={MARGIN.top}
              y2={MARGIN.top + plotHeight}
              className="stroke-stone-400 dark:stroke-stone-500"
              strokeWidth={1}
            />
            {(isPast(active) ? [history[active]] : [steady[active - times.length], compounding[active - times.length]]).map(
              (value, index) => (
                <circle
                  key={index}
                  cx={activeX}
                  cy={y(value)}
                  r={4}
                  className="fill-forest-600 stroke-white dark:fill-forest-400 dark:stroke-stone-950"
                  strokeWidth={2}
                />
              ),
            )}
          </g>
        ) : null}
      </svg>
      {shown ? (
        <div
          className="pointer-events-none absolute top-0 z-10 rounded-md bg-stone-900 px-2.5 py-1.5 text-xs text-white shadow-sm dark:bg-stone-100 dark:text-stone-900"
          style={{
            left: Math.min(Math.max(activeX, 70), width - 70),
            transform: "translate(-50%, -100%)",
          }}
        >
          <p className="whitespace-nowrap text-stone-300 dark:text-stone-600">{dayDate(shown.time)}</p>
          {shown.lines.map(([value, note]) => (
            <p key={note} className="whitespace-nowrap">
              <span className="font-semibold tabular-nums">{value}</span>
              {note ? <span className="text-stone-300 dark:text-stone-600"> {note}</span> : null}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

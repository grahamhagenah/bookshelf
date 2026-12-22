import { useState } from "react";
import { useFetcher } from "react-router";

import { quietButton } from "./ui";

export interface TitleFix {
  id: string;
  title: string;
  better: string;
}

// Above your shelf, when titles came with a listing's clutter: one quiet
// line, opening to each title and its cleaner version. Not marks on the
// covers themselves, which would have the shelf pointing out its flaws.
export default function TitleSuggestions({ fixes }: { fixes: TitleFix[] }) {
  const [open, setOpen] = useState(false);
  const all = useFetcher();
  if (fixes.length === 0 || all.state !== "idle") return null;
  const count = `${fixes.length} ${fixes.length === 1 ? "title" : "titles"}`;

  return (
    <section
      aria-label="Title suggestions"
      className="mb-6 rounded-md border border-stone-200 text-sm dark:border-stone-700"
    >
      <div className="flex items-center justify-between gap-3 px-4 py-2.5">
        <p className="min-w-0 text-stone-600 dark:text-stone-300">
          {count} could be tidied up
        </p>
        <div className="flex shrink-0 gap-2">
          {open && fixes.length > 1 ? (
            <all.Form method="post" action="/books">
              {fixes.map(({ id }) => (
                <input key={id} type="hidden" name="bookId" value={id} />
              ))}
              <button type="submit" name="intent" value="fixTitle" className={quietButton("sm")}>
                Change all
              </button>
            </all.Form>
          ) : null}
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className={quietButton("sm")}
          >
            {open ? "Close" : "Review"}
          </button>
        </div>
      </div>
      {open ? (
        <ul className="max-h-96 divide-y divide-stone-100 overflow-y-auto border-t border-stone-100 dark:divide-stone-800 dark:border-stone-800">
          {fixes.map((fix) => (
            <Fix key={fix.id} fix={fix} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function Fix({ fix }: { fix: TitleFix }) {
  const fetcher = useFetcher();
  // Answered: it goes at once
  if (fetcher.state !== "idle") return null;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3">
      <p className="min-w-0 flex-1 basis-56 [overflow-wrap:anywhere]">
        <span className="block text-xs text-stone-500 dark:text-stone-400">
          <span className="sr-only">Now: </span>
          {fix.title}
        </span>
        <span className="mt-0.5 block font-medium text-stone-900 dark:text-stone-100">
          <span className="sr-only">Suggested: </span>
          {fix.better}
        </span>
      </p>
      <fetcher.Form method="post" action="/books" className="flex gap-2">
        <input type="hidden" name="bookId" value={fix.id} />
        <button type="submit" name="intent" value="fixTitle" className={quietButton("sm")}>
          Change it
        </button>
        <button type="submit" name="intent" value="keepTitle" className={quietButton("sm")}>
          Keep as is
        </button>
      </fetcher.Form>
    </li>
  );
}

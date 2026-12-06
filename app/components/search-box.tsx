import { useEffect, useId, useRef, useState } from "react";
import { useFetcher, useNavigate, useSearchParams } from "react-router";

import { UPGRADE_PATH } from "~/plan";
import type { SuggestResponse } from "~/routes/api.search-suggest";

import { SearchIcon } from "./icons";

type Option =
  | {
      kind: "friend";
      id: string;
      title: string;
      author: string;
      owner: string;
      available: boolean;
      notLending: boolean;
    }
  | ({ kind: "openLibrary" } & SuggestResponse["openLibrary"][number])
  | { kind: "search"; text: string };

const DEBOUNCE_MS = 200;

// "+ Add" on an Open Library suggestion: adds the book without leaving the
// page, using the search page's add action. Beside it, "Want" puts it on
// your Want to read list instead, for a book you don't own. From that list
// it's only "+ Want to read".
function AddFromSuggestion({
  book,
  want = false,
}: {
  book: SuggestResponse["openLibrary"][number];
  want?: boolean;
}) {
  const fetcher = useFetcher<{
    success?: boolean;
    wanted?: boolean;
    alreadyExists?: boolean;
    limit?: string;
  }>();
  const added = fetcher.data?.success === true;
  const owned = book.inLibrary || fetcher.data?.alreadyExists === true;
  // Which of the two was pressed, while it's saving
  const pending = fetcher.formData
    ? (fetcher.formData.get("intent") ?? "add")
    : null;
  // Every state sits in the same fixed box, so the row doesn't shift when
  // "+ Add" turns into "Adding…" and then "Added ✓"
  const slot = `inline-flex h-6 flex-shrink-0 items-center justify-end gap-1.5 ${
    want ? "w-[7.5rem]" : "w-[8.5rem]"
  }`;
  const button =
    "inline-flex h-6 items-center whitespace-nowrap rounded-md border border-stone-200 dark:border-stone-700 px-2 text-xs font-medium text-stone-700 dark:text-stone-200 hover:border-stone-400 dark:hover:border-stone-500 disabled:opacity-60 transition-colors";

  // The free plan's shelf is full
  if (fetcher.data?.limit) {
    return (
      <span className={slot}>
        <a
          href={UPGRADE_PATH}
          title={fetcher.data.limit}
          onClick={(event) => event.stopPropagation()}
          className="text-xs font-medium text-forest-700 dark:text-forest-400 underline underline-offset-2"
        >
          Shelf full
        </a>
      </span>
    );
  }

  if (owned || added) {
    return (
      <span
        className={`${slot} whitespace-nowrap text-xs text-stone-400 dark:text-stone-500`}
      >
        {added
          ? fetcher.data?.wanted
            ? "On your list ✓"
            : "Added ✓"
          : "On your shelf"}
      </span>
    );
  }

  const submit = (event: React.MouseEvent, intent?: "want") => {
    // Don't also run the row's search
    event.stopPropagation();
    fetcher.submit(
      {
        title: book.title,
        author: book.author ?? "",
        cover: book.coverId?.toString() ?? "",
        datePublished: book.year?.toString() ?? "",
        pageCount: book.pages?.toString() ?? "",
        subjects: book.subjects ?? "",
        publisher: book.publisher ?? "",
        openLibraryKey: book.key ?? "",
        ...(intent ? { intent } : {}),
      },
      { method: "post", action: "/search" },
    );
  };

  const listed = (
    <span className="whitespace-nowrap text-xs text-stone-400 dark:text-stone-500">
      On your list
    </span>
  );

  if (want) {
    // On the list the moment it's pressed, rather than a "Saving…" that
    // flashes past
    if (book.wanted || pending === "want")
      return <span className={slot}>{listed}</span>;
    return (
      <span className={slot}>
        <button
          type="button"
          disabled={pending !== null}
          onClick={(event) => submit(event, "want")}
          className={button}
        >
          + Want to read
        </button>
      </span>
    );
  }

  return (
    <span className={slot}>
      {pending === "want" ? (
        listed
      ) : pending ? (
        <span className="whitespace-nowrap text-xs text-stone-400 dark:text-stone-500">
          Adding…
        </span>
      ) : (
        <>
          {/* Already on the list: said so, and + Add for when a copy turns up */}
          {book.wanted ? (
            listed
          ) : (
            <button
              type="button"
              title="Add to your Want to read list"
              onClick={(event) => submit(event, "want")}
              className={button}
            >
              Want
            </button>
          )}
          <button
            type="button"
            title="Add to your shelf"
            onClick={(event) => submit(event)}
            className={button}
          >
            + Add
          </button>
        </>
      )}
    </span>
  );
}

// The search field with suggestions as you type. Picking a friend's book
// opens it; picking an Open Library title searches for it. The "header"
// variant is compact, starts a fresh search and clears itself after a pick.
export default function SearchBox({
  defaultValue = "",
  variant = "page",
}: {
  defaultValue?: string;
  variant?: "page" | "header";
}) {
  const inHeader = variant === "header";
  // On the search page, arriving from the want-to-read list
  const [searchParams] = useSearchParams();
  const forWant = !inHeader && searchParams.get("for") === "want";
  const friendsFetcher = useFetcher<SuggestResponse>();
  const openLibraryFetcher = useFetcher<SuggestResponse>();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [value, setValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  // Keep the box in step with back/forward navigation
  useEffect(() => setValue(defaultValue), [defaultValue]);

  const query = value.trim();
  useEffect(() => {
    if (!open || query.length < 2) return;
    const timer = setTimeout(() => {
      const q = encodeURIComponent(query);
      friendsFetcher.load(`/api/search-suggest?q=${q}`);
      openLibraryFetcher.load(`/api/search-suggest?q=${q}&source=openLibrary`);
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
    // fetcher.load is stable enough here; re-running on the fetchers would loop
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, open]);

  // Only show suggestions that belong to what's in the box now
  const friends =
    friendsFetcher.data?.query === query ? friendsFetcher.data.friends : null;
  // Open Library's answer once it's in; until then, the books Stacks has
  // already come across, which lead its answer too, so the list only grows
  const fromOpenLibrary =
    openLibraryFetcher.data?.query === query
      ? openLibraryFetcher.data.openLibrary
      : null;
  const openLibrary =
    fromOpenLibrary ??
    (friendsFetcher.data?.query === query
      ? friendsFetcher.data.openLibrary
      : null);
  const options: Option[] = [
    ...(friends ?? []).map((book) => ({
      kind: "friend" as const,
      ...book,
    })),
    ...(openLibrary ?? []).map((book) => ({
      kind: "openLibrary" as const,
      ...book,
    })),
    ...(query.length >= 2 ? [{ kind: "search" as const, text: query }] : []),
  ];
  const showList = open && query.length >= 2;

  const runSearch = (text: string) => {
    setOpen(false);
    // On the search page, keep the Open Library filters; elsewhere start fresh
    const params = new URLSearchParams(inHeader ? "" : window.location.search);
    params.set("q", text);
    params.delete("page");
    navigate(`/search?${params.toString()}`);
  };

  const choose = (option: Option) => {
    if (option.kind === "friend") {
      setOpen(false);
      navigate(`/books/${option.id}`);
    } else if (option.kind === "openLibrary") {
      setValue(option.title);
      runSearch(option.title);
    } else {
      runSearch(option.text);
    }
    if (inHeader) setValue("");
    inputRef.current?.blur();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showList) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => (index + 1) % options.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => (index <= 0 ? options.length - 1 : index - 1));
    } else if (event.key === "Enter" && active >= 0 && options[active]) {
      event.preventDefault();
      choose(options[active]);
    } else if (event.key === "Escape") {
      setOpen(false);
      if (inHeader) inputRef.current?.blur();
    }
  };

  const optionId = (index: number) => `${listId}-option-${index}`;
  const firstOpenLibrary = options.findIndex((o) => o.kind === "openLibrary");
  // Open Library is the slow one; say so while it's still on its way
  const isLoading = !fromOpenLibrary && openLibraryFetcher.state === "loading";

  return (
    // In the header on a phone, the suggestions hang from the header itself
    // (sticky, so they're placed against it), the screen's width less its
    // margins; elsewhere, from the box
    <div className={inHeader ? "flex-1 md:relative" : "relative flex-1"}>
      <div className="relative">
        <div
          className={`pointer-events-none absolute top-1/2 -translate-y-1/2 ${
            inHeader
              ? "left-3 md:left-2.5 text-stone-400/80 dark:text-stone-500"
              : "left-3 text-stone-400"
          }`}
        >
          <SearchIcon size={inHeader ? 15 : 18} />
        </div>
        {/* The header's placeholder, shorter on a phone: an input's own
          can't change with the screen. Gone once there's something typed */}
        {inHeader && !value ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-9 right-3 flex items-center truncate text-base text-stone-400 md:left-8 md:text-sm dark:text-stone-500"
          >
            <span className="truncate md:hidden">Search books</span>
            <span className="hidden truncate md:inline">
              Search or add books
            </span>
          </span>
        ) : null}
        <input
          ref={inputRef}
          type="text"
          name="q"
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          placeholder={inHeader ? undefined : "Search by title or author"}
          aria-label={
            inHeader ? "Search or add books" : "Search by title or author"
          }
          // Arriving on an empty search page (e.g. from Add books), start typing
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus={!inHeader && !defaultValue ? true : undefined}
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? optionId(active) : undefined}
          autoComplete="off"
          // Phone keyboards label their Enter key "Search"
          enterKeyHint="search"
          className={`w-full rounded-md border focus:outline-none focus:border-stone-400 dark:focus:border-stone-500 focus:ring-2 focus:ring-stone-900/10 dark:focus:ring-white/10 transition-colors ${
            inHeader
              ? // Quiet until used: no border, a faint fill, outlined on focus.
                // 16px on phones, or iPhones zoom the page in when it's tapped
                "h-10 pl-9 text-base md:h-8 md:pl-8 md:text-sm pr-3 border-stone-200 hover:border-stone-300 bg-stone-50 hover:bg-stone-100 focus:bg-white dark:border-stone-700 dark:hover:border-stone-600 dark:bg-stone-900 dark:hover:bg-stone-800 dark:focus:bg-stone-900 placeholder:text-stone-400 dark:placeholder:text-stone-500"
              : "pl-10 pr-4 py-2.5 text-base border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 placeholder:text-stone-400"
          }`}
        />
      </div>

      {showList ? (
        <ul
          id={listId}
          role="listbox"
          aria-label="Suggestions"
          // In the header the box is narrow, so the list can be wider than
          // it; on a phone, the screen's width under the header
          className={`absolute top-full z-30 mt-1 overflow-hidden ${
            inHeader
              ? "inset-x-4 md:inset-x-auto md:left-0 md:min-w-full md:w-[min(26rem,calc(100vw-2rem))]"
              : "left-0 right-0"
          } rounded-lg border border-stone-200/80 dark:border-stone-800 bg-white dark:bg-stone-900 py-1 shadow-soft text-left`}
          // Keep focus in the input so a click registers before blur closes it
          onMouseDown={(event) => event.preventDefault()}
        >
          {options.map((option, index) => {
            const heading =
              index === 0 && option.kind === "friend"
                ? "On your friends' shelves"
                : index === firstOpenLibrary
                  ? "From Open Library"
                  : null;
            return (
              <li key={optionId(index)} role="presentation">
                {heading ? (
                  <p
                    className={`px-3 pb-1 text-xs font-semibold text-stone-400 dark:text-stone-500 ${index > 0 ? "pt-2" : "pt-1"}`}
                  >
                    {heading}
                  </p>
                ) : null}
                <div
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === active}
                  tabIndex={-1}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => choose(option)}
                  onKeyDown={() => undefined}
                  className={`flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-sm ${
                    index === active ? "bg-stone-100 dark:bg-stone-800" : ""
                  } ${option.kind === "search" ? "border-t border-stone-100 dark:border-stone-800 mt-1" : ""}`}
                >
                  {option.kind === "search" ? (
                    <span className="flex items-center gap-2 text-stone-600 dark:text-stone-300">
                      <SearchIcon size={14} className="text-stone-400" />
                      Search for &ldquo;{option.text}&rdquo;
                    </span>
                  ) : (
                    <>
                      <span className="min-w-0 line-clamp-2 sm:line-clamp-none sm:truncate">
                        <span className="text-stone-900 dark:text-stone-100">
                          {option.title}
                        </span>
                        {option.author ? (
                          <span className="text-stone-400 dark:text-stone-500">
                            {" "}
                            · {option.author}
                          </span>
                        ) : null}
                      </span>
                      {option.kind === "openLibrary" ? (
                        <AddFromSuggestion book={option} want={forWant} />
                      ) : null}
                      {option.kind === "friend" ? (
                        <span className="flex-shrink-0 text-xs text-stone-400 dark:text-stone-500">
                          {option.owner}
                          {option.available
                            ? ""
                            : option.notLending
                              ? " · not lending"
                              : " · lent out"}
                        </span>
                      ) : null}
                    </>
                  )}
                </div>
              </li>
            );
          })}
          {isLoading ? (
            <li
              role="presentation"
              className="px-3 py-2 text-xs text-stone-400 dark:text-stone-500"
            >
              Looking on Open Library…
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}

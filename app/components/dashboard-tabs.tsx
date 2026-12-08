import { Link } from "react-router";

import { useCurrentTabInView } from "./use-current-tab-in-view";

// The admin dashboard's tabs. Catalog, Trends and Found are pages of their own; the rest are
// sections of /dashboard.
export const TABS = [
  ["overview", "Overview"],
  ["people", "People"],
  ["books", "Books"],
  ["groups", "Groups"],
  ["catalog", "Catalog"],
  ["plus", "Plus"],
  ["trends", "Trends"],
  ["found", "Found"],
  ["messages", "Messages"],
] as const;
export type Tab = (typeof TABS)[number][0];

// As My shelf's tabs, along the top
export function DashboardTabs({
  current,
  counts,
}: {
  current: Tab;
  // From getTabCounts, on every admin page
  counts?: { people: number; groups: number; plus: number; messages: number };
}) {
  const count = (value: Tab) =>
    !counts
      ? null
      : value === "people"
        ? counts.people
        : value === "groups"
          ? counts.groups
          : value === "plus"
            ? counts.plus
            : value === "messages" && counts.messages
              ? counts.messages
              : null;
  const row = useCurrentTabInView<HTMLElement>(current);
  return (
    <div className="mb-6 -mt-2 border-b border-stone-200 dark:border-stone-800">
      <nav
        ref={row}
        aria-label="Dashboard"
        // Down over the rule, so the current tab's underline covers it, and
        // sideways only: nothing sticks out below to scroll to
        className="-mb-px flex gap-5 overflow-x-auto overflow-y-hidden [scrollbar-width:none] sm:gap-6"
      >
        {TABS.map(([value, label]) => {
          const on = value === current;
          const n = count(value);
          return (
            <Link
              key={value}
              to={
                value === "catalog" || value === "trends" || value === "found"
                  ? `/dashboard/${value}`
                  : value === "overview"
                    ? "/dashboard"
                    : `/dashboard?tab=${value}`
              }
              preventScrollReset
              aria-current={on ? "page" : undefined}
              className={`flex items-center gap-1.5 whitespace-nowrap border-b-2 px-1 pb-2.5 font-medium transition-colors ${
                on
                  ? "border-stone-900 dark:border-stone-100 text-stone-900 dark:text-stone-100"
                  : "border-transparent text-stone-500 dark:text-stone-400 hover:border-stone-300 dark:hover:border-stone-600 hover:text-stone-800 dark:hover:text-stone-200"
              }`}
            >
              {label}
              {n !== null ? (
                <span
                  className={
                    value === "messages"
                      ? "rounded-full bg-forest-600 px-1.5 text-xs font-medium text-white dark:bg-forest-400 dark:text-stone-950"
                      : "font-normal text-stone-400 dark:text-stone-500"
                  }
                >
                  {n}
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

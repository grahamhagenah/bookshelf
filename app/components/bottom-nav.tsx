import { Link, useLocation } from "react-router";

import { BookIcon, BorrowIcon, GroupIcon, HomeIcon } from "./icons";
import { sectionOf, type Section } from "./nav-sections";

const TABS: { section: Section; to: string; label: string; icon: (here: boolean) => React.ReactNode }[] = [
  { section: "home", to: "/", label: "Home", icon: (here) => <HomeIcon size={24} filled={here} /> },
  { section: "shelf", to: "/books", label: "My shelf", icon: () => <BookIcon size={24} /> },
  { section: "borrow", to: "/friends/books", label: "Borrow", icon: (here) => <BorrowIcon size={24} filled={here} /> },
  { section: "friends", to: "/friends", label: "Friends", icon: () => <GroupIcon size={24} /> },
];

// On phones, the main places along the bottom of the screen, within reach
// of a thumb and named under their icons. Four, so each has room: the
// feed is a step from Home, whose Friend activity opens it. Search and
// alerts stay in the header, the tools you want from anywhere. The one you're in gets the green
// bar the header gives it on wider screens, along its top edge here, and
// its icon and name in the usual dark. Opaque, like the header, so Safari
// tints its bottom bar to match. The page leaves room for it (see
// --bottom-nav in tailwind.css), and so does anything else fixed to the
// bottom.
export default function BottomNav() {
  // The feed is part of Home here, so Home stays lit on it
  const section = sectionOf(useLocation().pathname);
  const here = section === "feed" ? "home" : section;
  return (
    <nav
      id="bottom-nav"
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white pb-[env(safe-area-inset-bottom)] dark:border-stone-800 dark:bg-stone-950 md:hidden"
    >
      <ul className="mx-auto flex h-14 max-w-md">
        {TABS.map(({ section, to, label, icon }) => {
          const on = here === section;
          return (
            <li key={section} className="flex-1">
              <Link
                to={to}
                aria-current={on ? "page" : undefined}
                className={`relative flex h-full flex-col items-center justify-center gap-0.5 text-xs font-medium leading-none transition-colors [&_svg]:[stroke-width:1.75] ${
                  on
                    ? "text-stone-900 dark:text-stone-100 after:absolute after:inset-x-4 after:-top-px after:h-0.5 after:rounded-full after:bg-forest-600 dark:after:bg-forest-400"
                    : "text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100"
                }`}
              >
                {icon(on)}
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

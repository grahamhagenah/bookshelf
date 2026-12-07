import { useEffect, useState } from "react";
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
// feed is Friends' Activity tab, and Home's Friend activity opens it. Search and
// alerts stay in the header, the tools you want from anywhere. The one you're in gets the green
// bar the header gives it on wider screens, along its top edge here, and
// its icon and name in the usual dark. Opaque, like the header, so Safari
// tints its bottom bar to match. The page leaves room for it (see
// --bottom-nav in tailwind.css), and anything else fixed to the bottom sits
// on it.
//
// It slips away while you scroll down a page, leaving the screen to what
// you're reading, and comes back as soon as you scroll up, reach the top
// or the end, move to another page, or tab to it. What's fixed above it
// follows it down (--bottom-nav-now in tailwind.css).
export default function BottomNav() {
  const { pathname } = useLocation();
  const here = sectionOf(pathname);
  const hidden = useHiddenWhileScrollingDown(pathname);
  return (
    <nav
      id="bottom-nav"
      aria-label="Main"
      data-hidden={hidden ? "" : undefined}
      onFocusCapture={() => hidden && window.dispatchEvent(new Event(SHOW))}
      className={`fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white pb-[env(safe-area-inset-bottom)] transition-transform duration-200 ease-out motion-reduce:transition-none dark:border-stone-800 dark:bg-stone-950 md:hidden ${
        hidden ? "translate-y-full" : "translate-y-0"
      }`}
    >
      <ul className="mx-auto flex h-16 max-w-md">
        {TABS.map(({ section, to, label, icon }) => {
          const on = here === section;
          return (
            <li key={section} className="flex-1">
              <Link
                to={to}
                aria-current={on ? "page" : undefined}
                className={`relative flex h-full flex-col items-center justify-center gap-1.5 text-xs font-medium leading-none transition-colors [&_svg]:[stroke-width:1.75] ${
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

const SHOW = "bottom-nav:show";
// How far a scroll has to go one way before the bar moves, so a finger's
// wobble or a page settling doesn't flicker it
const STEADY_PX = 12;
// Near the top the bar always shows
const TOP_PX = 64;

function useHiddenWhileScrollingDown(pathname: string) {
  const [hidden, setHidden] = useState(false);

  // A new page starts with it in view
  useEffect(() => setHidden(false), [pathname]);

  useEffect(() => {
    let last = window.scrollY;
    // Where the current run of scrolling one way began
    let from = last;
    let frame = 0;
    const check = () => {
      frame = 0;
      const y = window.scrollY;
      const atEnd =
        window.innerHeight + y >=
        document.documentElement.scrollHeight - 2;
      if (y <= TOP_PX || atEnd) {
        setHidden(false);
      } else {
        // Turned around: count from here
        if (Math.sign(y - last) !== Math.sign(last - from)) from = last;
        if (y - from > STEADY_PX) setHidden(true);
        else if (from - y > STEADY_PX) setHidden(false);
      }
      last = y;
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(check);
    };
    const show = () => setHidden(false);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener(SHOW, show);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener(SHOW, show);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return hidden;
}

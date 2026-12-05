import { Link, NavLink, useLocation, useMatches } from "react-router";

import { BookIcon, BorrowIcon, FeedIcon, GroupIcon, HomeIcon } from "./icons";
import PositionedMenu from "./menu";
import Notifications from "./notifications";
import Search from "./search";
import { hereIcon, phoneTab, phoneTabIcon, phoneTabLabel, primaryButton } from "./ui";
import Wordmark from "./wordmark";

interface RootLoaderData {
  user: {
    id: string;
  } | null;
}

// A nav link's name: small under its icon on a tablet, as on a phone, and
// beside it once the header has room
const label =
  "text-[10px] leading-none font-medium tracking-tight lg:text-[15px] lg:leading-normal lg:font-normal lg:tracking-normal";

const navClass = ({ isActive }: { isActive: boolean }) =>
  `inline-flex h-11 lg:h-9 flex-col lg:flex-row items-center justify-end lg:justify-center gap-0.5 lg:gap-1.5 pb-1 lg:pb-0 whitespace-nowrap rounded-md px-1.5 lg:px-2.5 text-[15px] transition-colors ${
    isActive
      ? hereIcon
      : "text-stone-700 dark:text-stone-200 hover:text-stone-900 dark:hover:text-white"
  }`;

export default function Header() {
  const matches = useMatches();
  const { pathname } = useLocation();
  const rootData = matches.find((m) => m.id === "root")?.loaderData as
    | RootLoaderData
    | undefined;
  const user = rootData?.user;
  // The signed-out front page, where a word on what Stacks is helps
  const landing = !user && pathname === "/";

  return (
    // Stays at the top while the page scrolls under it. See-through in
    // light mode only: Safari 26 tints the strip behind the status bar
    // from a sticky element at the top edge, and falls back to white for
    // a translucent, blurred one, which in dark mode put a white bar
    // across the top of the phone. Dark mode keeps it solid.
    <header className="sticky top-0 z-40 w-full border-b border-stone-200 dark:border-stone-800 bg-white/90 backdrop-blur dark:bg-stone-950 dark:backdrop-blur-none">
      <div className="mx-auto max-w-[var(--page-max,64rem)] flex items-center justify-between px-4 md:px-8 py-1.5">
        <div className="flex flex-1 items-center gap-2 md:gap-5 lg:gap-6 min-w-0">
          <Link
            to="/"
            className="flex items-center gap-1.5 sm:gap-2 font-semibold flex-shrink-0"
          >
            <Wordmark className="text-2xl sm:text-[1.75rem] leading-none text-stone-900 dark:text-stone-100" />
          </Link>
          {landing ? (
            <p className="hidden md:block ml-1 border-l border-stone-200 dark:border-stone-800 pl-3 text-sm text-stone-400 dark:text-stone-500">
              Lend and borrow books with friends
            </p>
          ) : null}
          {/* The way to find and add books, so first after the wordmark */}
          {user ? <Search as="box" /> : null}
        </div>
        <div className="ml-2 md:ml-4 flex items-center md:gap-2 flex-shrink-0">
          {/* Your shelf, and what your friends are up to, are what you come
              back for, so on wider screens they get links of their own,
              named under the icon on a tablet and beside it from lg */}
          {user ? (
            // Names under the icons until there's room for them beside
            <nav
              aria-label="Main"
              className="hidden md:flex items-center gap-1"
            >
              {/* Your want-to-read list and history are tabs of your library */}
              <NavLink
                title="My shelf"
                to="/books"
                end
                className={({ isActive }) =>
                  navClass({
                    isActive:
                      isActive ||
                      ["/want-to-read", "/read-elsewhere", "/history"].includes(
                        pathname,
                      ),
                  })
                }
              >
                <BookIcon size={18} />
                <span className={label}>My shelf</span>
              </NavLink>
              {/* Every friend's book as one shelf: what you could borrow */}
              <NavLink title="Borrow" to="/friends/books" className={navClass}>
                <BorrowIcon size={18} />
                <span className={label}>Borrow</span>
              </NavLink>
              <NavLink title="Feed" to="/feed" className={navClass}>
                <FeedIcon size={18} strokeWidth={1.5} />
                <span className={label}>Feed</span>
              </NavLink>
              {/* Friends and your groups, and a friend's own page; their
                  books are Borrow */}
              <NavLink
                title="Friends"
                to="/friends"
                // Only /friends itself is "the page" to screen readers; the
                // look covers the rest of its section, less Borrow
                end
                className={() =>
                  navClass({
                    isActive:
                      (pathname.startsWith("/friends") &&
                        !pathname.startsWith("/friends/books")) ||
                      pathname.startsWith("/friend/") ||
                      pathname.startsWith("/groups"),
                  })
                }
              >
                <GroupIcon size={18} />
                <span className={label}>Friends</span>
              </NavLink>
            </nav>
          ) : null}
          {/* Phones get Home as a tab too: tapping the wordmark to go
              home is a desktop habit */}
          {user ? (
            <Link
              to="/"
              aria-label="Home"
              title="Home"
              aria-current={pathname === "/" ? "page" : undefined}
              className={`md:hidden ${phoneTab} ${
                pathname === "/"
                  ? hereIcon
                  : "text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white"
              }`}
            >
              <HomeIcon size={24} className={phoneTabIcon} filled={pathname === "/"} />
              <span aria-hidden="true" className={phoneTabLabel}>Home</span>
            </Link>
          ) : null}
          {user ? <Search as="icon" /> : null}
          {user ? (
            <Link
              to="/friends/books"
              aria-label="Borrow"
              title="Borrow"
              aria-current={pathname === "/friends/books" ? "page" : undefined}
              className={`md:hidden ${phoneTab} ${
                pathname === "/friends/books"
                  ? hereIcon
                  : "text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white"
              }`}
            >
              <BorrowIcon size={24} className={phoneTabIcon} filled={pathname === "/friends/books"} />
              <span aria-hidden="true" className={phoneTabLabel}>Borrow</span>
            </Link>
          ) : null}
          {user ? <Notifications /> : null}
          {user ? (
            <PositionedMenu />
          ) : (
            // Signed out: the two ways in, rather than an empty menu
            <>
              <Link
                to="/login"
                className="rounded-md px-3 py-1.5 text-[15px] text-stone-700 dark:text-stone-200 hover:text-stone-900 dark:hover:text-white transition-colors"
              >
                Sign in
              </Link>
              <Link to="/join" className={primaryButton("md")}>
                Create account
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

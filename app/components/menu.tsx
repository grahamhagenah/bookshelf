import { useState, useRef, useEffect } from "react";
import { Form, Link, useLocation, useMatches } from "react-router";

import { shelfPath } from "~/profile";

import Avatar from "./avatar";
import {
  BookIcon,
  UserIcon,
  SettingsIcon,
  CheckoutIcon,
  GroupIcon,
  BorrowIcon,
  FeedIcon,
  LogoutIcon,
  DashboardIcon,
} from "./icons";
import { phoneTabLabel } from "./ui";

interface RootLoaderData {
  user: {
    id: string;
    firstname: string;
    surname: string;
    email: string;
    demoGroup?: string | null;
    isAdmin?: boolean;
    profileEmoji?: string | null;
    handle?: string | null;
    shareToken?: string | null;
  } | null;
}

function PencilIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 20h4L19 9l-4-4L4 16z" />
      <path d="M13.5 6.5l4 4" />
    </svg>
  );
}

// Roomier rows on phones, where they're tapped
const item =
  "flex items-center gap-3.5 px-4 py-3 md:gap-3 md:px-3 md:py-2 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors";

export default function PositionedMenu() {
  const matches = useMatches();
  const rootData = matches.find((m) => m.id === "root")?.loaderData as
    | RootLoaderData
    | undefined;
  const user = rootData?.user;

  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // Your shelf as others see it, while sharing is on
  const publicShelf = user ? shelfPath(user) : null;

  // Closes on a click outside, on Escape (back to the avatar) and when
  // focus tabs out of it
  useEffect(() => {
    if (!open) return;
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    }
    function handleFocus(event: FocusEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKey);
    document.addEventListener("focusin", handleFocus);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKey);
      document.removeEventListener("focusin", handleFocus);
    };
  }, [open]);

  // Flex, not inline: on a text line the button left room under an icon
  // for descenders, and the header grew a pixel and a half
  return (
    <div className="relative flex" ref={menuRef}>
      <button
        ref={buttonRef}
        onClick={() => setOpen(!open)}
        aria-label={user ? "Account menu" : "Log in"}
        aria-expanded={open}
        title={user ? `${user.firstname} ${user.surname}` : "Log in"}
        // Signed in, the avatar gets a ring in its own color; a full circle behind it jumped out
        className={`group inline-flex flex-col lg:flex-row items-center justify-center md:justify-end lg:justify-center gap-0.5 md:pb-1 lg:pb-0 w-12 h-12 md:w-11 md:h-11 lg:w-9 lg:h-9 rounded-full text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white transition-colors duration-200 ${
          user ? "" : "hover:bg-stone-100 dark:hover:bg-stone-800"
        }`}
      >
        {user ? (
          <Avatar
            firstname={user.firstname}
            surname={user.surname}
            icon={user.profileEmoji}
            // 32px on phones, where it stands alone; a step smaller on
            // tablets, to leave room for its name under it
            size="rail"
            className="max-md:h-8 max-md:w-8 max-md:text-xs lg:h-8 lg:w-8 lg:text-xs ring-2 ring-transparent group-hover:ring-current/25 group-focus-visible:ring-current/40"
          />
        ) : (
          <UserIcon size={20} />
        )}
        {user ? (
          <span aria-hidden="true" className={phoneTabLabel}>
            You
          </span>
        ) : null}
      </button>

      {open ? (
        // On phones: wider, with larger text and icons
        <div className="absolute right-0 top-full mt-2 w-72 md:w-52 bg-white dark:bg-stone-950 rounded-xl md:rounded-lg shadow-soft border border-stone-200/80 dark:border-stone-800 py-1.5 md:py-1 z-50 text-base md:text-sm [&_svg]:size-[22px] md:[&_svg]:size-[18px] [&_svg]:text-stone-600 dark:[&_svg]:text-stone-300 [&_svg]:[stroke-width:1.75]">
          {user ? (
            <div className="mb-1 border-b dark:border-stone-800 pb-1">
              {publicShelf ? (
                // Your name opens your shelf as friends and visitors see it
                <Link
                  to={publicShelf}
                  onClick={() => setOpen(false)}
                  className="block px-4 py-2 md:px-3 md:py-1.5 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                >
                  <span className="block truncate font-medium text-stone-900 dark:text-stone-100">
                    {user.firstname} {user.surname}
                  </span>
                  <span className="block truncate text-sm md:text-xs text-stone-500 dark:text-stone-400">
                    View your public shelf
                  </span>
                </Link>
              ) : (
                <div className="px-4 pt-2 pb-2 md:px-3 md:pt-1.5 md:pb-1">
                  <p className="truncate font-medium text-stone-900 dark:text-stone-100">
                    {user.firstname} {user.surname}
                  </p>
                  <p className="truncate text-sm md:text-xs text-stone-500 dark:text-stone-400">
                    {user.demoGroup ? "Demo account" : user.email}
                  </p>
                </div>
              )}
            </div>
          ) : null}
          {/* The header has its own link on wider screens */}
          <Link
            to="/books"
            onClick={() => setOpen(false)}
            className={`md:hidden ${item}`}
          >
            <BookIcon size={18} />
            <span>My shelf</span>
          </Link>
          <Link
            to="/friends/books"
            onClick={() => setOpen(false)}
            className={`md:hidden ${item}`}
          >
            <BorrowIcon size={18} />
            <span>Borrow</span>
          </Link>
          {/* On phones the header keeps its room for search, Borrow and
              alerts; the feed is in here */}
          <Link
            to="/feed"
            onClick={() => setOpen(false)}
            className={`md:hidden ${item}`}
          >
            <FeedIcon size={18} strokeWidth={1.5} />
            <span>Feed</span>
          </Link>
          <Link
            to="/friends"
            onClick={() => setOpen(false)}
            className={`md:hidden ${item}`}
          >
            <GroupIcon size={18} />
            <span>Friends</span>
          </Link>
          <Link to="/checkout" onClick={() => setOpen(false)} className={item}>
            <CheckoutIcon size={18} />
            <span>Check-out desk</span>
          </Link>
          <Link to="/account" onClick={() => setOpen(false)} className={item}>
            <SettingsIcon size={18} />
            <span>Settings</span>
          </Link>
          {user?.isAdmin ? (
            <Link
              to="/dashboard"
              onClick={() => setOpen(false)}
              className={item}
            >
              <DashboardIcon size={18} />
              <span>Admin</span>
            </Link>
          ) : null}
          <Link
            to={`/feedback?from=${encodeURIComponent(pathname)}`}
            onClick={() => setOpen(false)}
            className={item}
          >
            <PencilIcon />
            <span>Send feedback</span>
          </Link>
          <div className="border-t dark:border-stone-800 my-1" />
          <Form action="/logout" method="post">
            <button type="submit" className={`w-full text-left ${item}`}>
              <LogoutIcon size={18} />
              <span>Sign out</span>
            </button>
          </Form>
        </div>
      ) : null}
    </div>
  );
}

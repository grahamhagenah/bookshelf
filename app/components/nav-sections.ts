// Which of the main sections a page belongs to, so the header (on wider
// screens) and the bottom bar (on phones) always agree on where you are
export type Section = "home" | "shelf" | "borrow" | "friends";

// Your want-to-read list, history and the rest are tabs of your library
const SHELF_TABS = ["/books", "/want-to-read", "/read-elsewhere", "/history", "/stats"];

export function sectionOf(pathname: string): Section | null {
  if (pathname === "/") return "home";
  if (SHELF_TABS.includes(pathname)) return "shelf";
  if (pathname === "/friends/books" || pathname.startsWith("/friends/books/")) return "borrow";
  // Friends, your groups, their activity (the feed) and a friend's own
  // page; their books are Borrow
  if (
    pathname === "/feed" ||
    pathname.startsWith("/feed/") ||
    pathname === "/friends" ||
    pathname.startsWith("/friends/") ||
    pathname.startsWith("/friend/") ||
    pathname.startsWith("/groups")
  ) {
    return "friends";
  }
  return null;
}

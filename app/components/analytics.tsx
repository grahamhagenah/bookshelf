import { useEffect } from "react";
import { useLocation } from "react-router";

// Visits counted with GoatCounter: no cookies and nothing that identifies
// anyone, just which pages are seen and where people came from. On the
// live site only.
const ENDPOINT = "https://hagenah.goatcounter.com/count";

// Links that carry a secret (an invite, a shared shelf, a loan to
// claim) say so in place of it
const TOKEN_ROUTES = new Set(["share", "lent", "invite", "g", "household"]);

// The page as GoatCounter sees it: no query string (reset and
// unsubscribe links carry their keys there), and no ids or tokens, so
// every book's page counts as one page and no secret leaves Stacks
export function countPath(pathname: string) {
  const parts = pathname.split("?")[0].split("/");
  const tokens = TOKEN_ROUTES.has(parts[1] ?? "");
  return parts
    .map((part, index) => {
      if (index < 2 || !part) return part;
      if (tokens && part !== "join" && part !== "preview.png") return ":token";
      // A cuid or anything long and random: an id, not a word
      return /^(?=.*\d)[A-Za-z0-9_-]{16,}$/.test(part) ? ":id" : part;
    })
    .join("/");
}

declare global {
  interface Window {
    goatcounter?: { count?: (vars: { path: string }) => void };
  }
}

export default function Analytics() {
  const { pathname } = useLocation();

  // A visit for each page: the first, and each one the app moves to
  // without a reload. The script loads after the page, so the first may
  // wait a moment for it.
  useEffect(() => {
    if (pathname.startsWith("/dashboard")) return;
    const path = countPath(pathname);
    let tries = 0;
    const send = () => {
      if (window.goatcounter?.count) window.goatcounter.count({ path });
      else if (++tries < 20) timer = window.setTimeout(send, 250);
    };
    let timer = window.setTimeout(send, 0);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  return (
    <script
      data-goatcounter={ENDPOINT}
      // Counting is done above, per page, rather than once on load
      data-goatcounter-settings='{"no_onload": true}'
      async
      src="https://gc.zgo.at/count.js"
    />
  );
}

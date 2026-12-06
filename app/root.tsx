import { useEffect } from "react";
import { data, Links, Meta, Outlet, redirect, Scripts, ScrollRestoration, useLoaderData, useLocation, useMatches } from "react-router";
import type { LinksFunction, LoaderFunctionArgs, MetaFunction } from "react-router";

import sansFont from "~/fonts/source-sans-3-latin-normal.woff2?url";
import serifFont from "~/fonts/source-serif-4-latin-600-normal.woff2?url";
import { hasBooks } from "~/models/book.server";
import { markDemoExplored } from "~/models/demo.server";
import { saveTimeZone } from "~/models/user.server";
import { pageUrl } from "~/page-url";
import { OLD_HOSTS, SITE_URL, seo } from "~/seo";
import { getUser, renewedSessionCookie } from "~/session.server";
import { sharePromptDismissed } from "~/share-prompt.server";
import stylesheet from "~/styles/tailwind.css?url";
import { timeZoneCookie, timeZoneFromRequest } from "~/time-zone";
import { themeOf } from "~/utils";

import Analytics from "./components/analytics";
import BottomNav from "./components/bottom-nav";
import Breadcrumbs from "./components/breadcrumbs";
import DemoBanner from "./components/demo-banner";
import ErrorPage from "./components/error-page";
import Footer from "./components/footer";
import Header from "./components/header";
import LoadingBar from "./components/loading-bar";
import SharePrompt from "./components/share-prompt";
import { useKeepTimeZone } from "./components/use-time-zone";
import VerifyEmailBanner from "./components/verify-email-banner";

// Fallback for any page without its own meta; those are signed-in pages
export const meta: MetaFunction = () => seo({ noindex: true });

// Bump when the favicon or app icons change
const ICON_VERSION = 3;

export const links: LinksFunction = () => [
  // Start the body font straight away instead of after the stylesheet
  {
    rel: "preload",
    href: sansFont,
    as: "font",
    type: "font/woff2",
    crossOrigin: "anonymous",
  },
  // And the wordmark's, which is on every page
  {
    rel: "preload",
    href: serifFont,
    as: "font",
    type: "font/woff2",
    crossOrigin: "anonymous",
  },
  { rel: "stylesheet", href: stylesheet },
  // The ?v= changes with the icons: browsers keep a favicon long after it's
  // replaced, and only a new address makes them fetch it again
  { rel: "icon", href: `/favicon.ico?v=${ICON_VERSION}`, sizes: "32x32" },
  {
    rel: "icon",
    type: "image/svg+xml",
    href: `/favicon.svg?v=${ICON_VERSION}`,
  },
  { rel: "apple-touch-icon", href: `/apple-touch-icon.png?v=${ICON_VERSION}` },
  { rel: "manifest", href: `/site.webmanifest?v=${ICON_VERSION}` },
];

export const loader = async ({ request }: LoaderFunctionArgs) => {
  // The site moved to bookstacks.app; old addresses (and www) go there for
  // good, path and all, so shared and invite links keep working
  const host = request.headers.get("host")?.split(":")[0];
  if (host && OLD_HOSTS.includes(host)) {
    const url = pageUrl(request);
    throw redirect(`${SITE_URL}${url.pathname}${url.search}`, 301);
  }
  const user = await getUser(request);
  // A demo's visitor opening anything past the page they landed on is a
  // person looking around, not a bot that pressed the button
  if (user?.demoGroup && !user.demoExploredAt && pageUrl(request).pathname !== "/") {
    await markDemoExplored(user.id);
  }
  // Their emails go by the time zone their browser last said
  const zone = timeZoneCookie(request.headers.get("cookie"));
  if (user && zone && zone !== user.timeZone) await saveTimeZone(user.id, zone);
  // Someone who keeps using Stacks stays logged in
  const renewed = user ? await renewedSessionCookie(request) : null;
  return data({
    user,
    // Invite people without a public link yet, until they say no thanks,
    // once there's something on the shelf to show
    // The person's own time zone, once their browser has said it, so
    // dates on the page fall on their day (see ~/time-zone)
    timeZone: timeZoneFromRequest(request),
    sharePrompt: Boolean(
      user &&
        !user.shareToken &&
        !sharePromptDismissed(request) &&
        (await hasBooks(user.id)),
    ),
  }, renewed ? { headers: { "Set-Cookie": renewed } } : undefined);
};

// For "match my device": goes dark before the first paint, so a dark
// device never sees a flash of white. The effect below keeps it in step
// after that.
const FOLLOW_DEVICE = `if (matchMedia("(prefers-color-scheme: dark)").matches) document.documentElement.classList.add("dark")`;

export default function App() {
  const { user, sharePrompt, timeZone } = useLoaderData<typeof loader>();
  useKeepTimeZone(timeZone);
  const { pathname } = useLocation();
  const theme = themeOf(user);
  // A page that stands on its own (a public shelf) leaves out the app's
  // header, banners and breadcrumbs, and keeps the footer
  const matches = useMatches();
  const standalone = matches.some(
    (match) =>
      (match.handle as { standalone?: boolean } | undefined)?.standalone,
  );
  // One page width for the content and the header, banners and footer
  // around it: wider for someone signed in, on every page, so the header
  // never moves; the signed-out pages keep the width they were laid out for
  const wide = Boolean(user);

  useEffect(() => {
    // Light and Dark are set outright: following the device may have left
    // "dark" on the page, and Auto and Light render the same class, so
    // nothing else would take it off until a reload
    if (theme !== "system") {
      document.documentElement.classList.toggle("dark", theme === "dark");
      return;
    }
    const media = matchMedia("(prefers-color-scheme: dark)");
    const follow = () =>
      document.documentElement.classList.toggle("dark", media.matches);
    follow();
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, [theme]);
  // Not on the account page, which has its own sharing section, or on
  // home, where a new account's welcome steps include sharing
  const showSharePrompt =
    sharePrompt && pathname !== "/account" && pathname !== "/";

  return (
    // The class can differ from the server's when following the device
    // The background goes on <html> too: Safari paints the strip behind its
    // status bar and the overscroll above the page from it, not from <body>
    <html
      lang="en"
      className={`h-full bg-white dark:bg-stone-950 ${theme === "dark" ? "dark" : ""}`}
      suppressHydrationWarning
    >
      <head>
        <meta charSet="utf-8" />
        {theme === "system" ? (
          <script dangerouslySetInnerHTML={{ __html: FOLLOW_DEVICE }} />
        ) : null}
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        {/* Tells the browser which way to paint its own canvas before the
            stylesheet arrives, so a dark page doesn't start out white */}
        <meta
          name="color-scheme"
          content={theme === "system" ? "light dark" : theme}
        />
        {/* Other sites' images and links don't learn which page was open */}
        <meta name="referrer" content="same-origin" />
        {theme === "system" ? (
          <>
            <meta
              name="theme-color"
              media="(prefers-color-scheme: dark)"
              content="#0c0a09"
            />
            <meta
              name="theme-color"
              media="(prefers-color-scheme: light)"
              content="#ffffff"
            />
          </>
        ) : (
          <meta
            name="theme-color"
            content={theme === "dark" ? "#0c0a09" : "#ffffff"}
          />
        )}
        <Meta />
        <Links />
      </head>
      {/* No color transition here: Safari can resolve styles once before
          the stylesheet loads and then animate the page from white to dark */}
      <body
        className="min-h-full flex flex-col bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
        style={
          { "--page-max": wide ? "72rem" : "64rem" } as React.CSSProperties
        }
      >
        <LoadingBar />
        {standalone ? null : (
          <>
            <Header />
            {user?.demoGroup ? <DemoBanner /> : null}
            {user && !user.demoGroup && !user.emailVerifiedAt ? (
              <VerifyEmailBanner email={user.email} />
            ) : null}
            {user ? <SharePrompt show={showSharePrompt} /> : null}
          </>
        )}
        {/* One shared page width; the header and banner backgrounds stay full-bleed */}
        <div className="mx-auto w-full max-w-[var(--page-max,64rem)] flex-1">
          {standalone ? null : <Breadcrumbs />}
          <Outlet />
        </div>
        <Footer />
        {/* On phones, the main places along the bottom */}
        {user && !standalone ? <BottomNav /> : null}
        <ScrollRestoration />
        <Scripts />
        {/* Visits, on the live site only */}
        {import.meta.env.PROD ? <Analytics /> : null}
      </body>
    </html>
  );
}

// A page the app itself couldn't serve (an address that goes nowhere, a
// loader that threw): the same header and footer, around the error page.
// Nothing is known about the viewer here, so the look follows the device.
export function ErrorBoundary() {
  return (
    <html
      lang="en"
      className="h-full bg-white dark:bg-stone-950"
      suppressHydrationWarning
    >
      <head>
        <meta charSet="utf-8" />
        <script dangerouslySetInnerHTML={{ __html: FOLLOW_DEVICE }} />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <meta name="color-scheme" content="light dark" />
        <Meta />
        <Links />
      </head>
      <body className="min-h-full flex flex-col bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100">
        <Header />
        <div className="mx-auto w-full max-w-[var(--page-max,64rem)] flex-1">
          <ErrorPage />
        </div>
        <Footer />
        <Scripts />
      </body>
    </html>
  );
}

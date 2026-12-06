import { Link, useLocation, useMatches } from "react-router";

import { BellIcon } from "./icons";
import { hereIcon } from "./ui";

interface RootLoaderData {
  user: {
    notificationsReceived?: { id: string }[];
  } | null;
}

export default function Notifications() {
  const matches = useMatches();
  const rootData = matches.find((m) => m.id === "root")?.loaderData as
    | RootLoaderData
    | undefined;
  const notificationCount = rootData?.user?.notificationsReceived?.length ?? 0;
  const here = useLocation().pathname === "/notifications";

  return (
    <Link
      to="/notifications"
      aria-label={
        notificationCount > 0 ? `Alerts (${notificationCount} new)` : "Alerts"
      }
      title="Alerts"
      aria-current={here ? "page" : undefined}
      // Named like the page links once the header has room for their names
      className={`inline-flex items-center justify-center lg:gap-1.5 w-[42px] h-[42px] min-[360px]:w-12 min-[360px]:h-12 md:w-11 md:h-11 lg:w-auto lg:h-9 lg:px-3 rounded-full whitespace-nowrap text-[15px] transition-colors ${
        here
          ? hereIcon
          : "text-stone-600 dark:text-stone-300 md:text-stone-700 md:dark:text-stone-200 hover:text-stone-900 dark:hover:text-white"
      }`}
    >
      {/* A dot on the bell's corner while there's something new; how
          many is read out, not shown */}
      <span className="relative inline-flex">
        {/* A size up on phones, where it's a thumb target, in the phone
            icons' line weight. On wider screens, drawn like the page links
            beside it: 18px, at their 1.5 */}
        <BellIcon
          size={24}
          className={`[stroke-width:1.75] md:size-[18px] md:[stroke-width:1.5] ${here ? "md:hidden" : ""}`}
          filled={here}
        />
        {/* Solid only on phones, as the other phone tabs; the wider
            screens' links stay as lines */}
        {here ? (
          <BellIcon size={18} className="hidden md:block [stroke-width:1.5]" />
        ) : null}
        {notificationCount > 0 ? (
          <span
            aria-hidden="true"
            className="absolute top-0 right-0 size-2 md:size-[7px] rounded-full bg-forest-600 dark:bg-forest-400 ring-2 ring-white dark:ring-stone-950"
          />
        ) : null}
      </span>
      <span className="sr-only lg:not-sr-only">Alerts</span>
    </Link>
  );
}

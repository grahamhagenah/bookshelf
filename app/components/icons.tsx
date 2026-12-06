// Lightweight SVG icons to replace MUI icons
// Each icon is ~200 bytes vs MUI's ~20KB per icon

import { useId } from "react";

interface IconProps {
  className?: string;
  size?: number;
}

// The capital S of the wordmark, from Source Serif 4, as an outline
const S_PATH =
  "M256 16Q191 16 133.50 1Q76-14 41-34L44-186L118-186L148-33L80-46L80-101Q107-83 133.50-70.50Q160-58 189-51Q218-44 253-44Q301-44 332-57.50Q363-71 378-95.50Q393-120 393-150Q393-179 381.50-199Q370-219 345.50-234.50Q321-250 281-265L246-280Q189-303 145-330.50Q101-358 76-396.50Q51-435 51-492Q51-552 83-594Q115-636 170-658Q225-680 295-680Q356-680 404-666Q452-652 481-633L477-490L405-490L375-638L444-622L444-567Q409-593 375-607Q341-621 297-621Q259-621 232-608.50Q205-596 190-574Q175-552 175-523Q175-495 187-475Q199-455 223.50-439.50Q248-424 285-409L322-394Q384-369 428-341Q472-313 495-275Q518-237 518-182Q518-121 485.50-76.50Q453-32 394.50-8Q336 16 256 16";

// The small mark, for where the name itself doesn't fit: the wordmark's S
// standing on its green book. `book` styles the book, for dark plates.
export function StacksLogo({
  className = "",
  size = 24,
  book = "fill-forest-600 dark:fill-forest-400",
}: IconProps & { book?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d={S_PATH} fill="currentColor" transform="translate(6.4 17) scale(0.02)" />
      <rect className={book} x="7" y="18.8" width="10" height="2.4" rx="0.3" />
    </svg>
  );
}

// `filled`, here and on Home, Borrow and the bell, is the solid version a
// phone tab shows for the page you're on. Line weights inside the solid
// ones are set on their parts, so a class's stroke-width can't thin them
export function SearchIcon({ className = "", size = 24, filled = false }: IconProps & { filled?: boolean }) {
  if (filled) {
    return (
      <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="11" cy="11" r="7.25" strokeWidth="3"/>
        <path d="m21 21-4.6-4.6" strokeWidth="3"/>
      </svg>
    );
  }
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="8"/>
      <path d="m21 21-4.35-4.35"/>
    </svg>
  );
}

export function UserIcon({ className = "", size = 24 }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="8" r="4"/>
      <path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"/>
    </svg>
  );
}

export function BellIcon({ className = "", size = 24, filled = false }: IconProps & { filled?: boolean }) {
  if (filled) {
    return (
      <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" fill="currentColor" strokeWidth="1.75"/>
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" strokeWidth="2"/>
      </svg>
    );
  }
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/>
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>
    </svg>
  );
}

export function SettingsIcon({ className = "", size = 24 }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12.22 2h-.44a2 2 0 00-2 2v.18a2 2 0 01-1 1.73l-.43.25a2 2 0 01-2 0l-.15-.08a2 2 0 00-2.73.73l-.22.38a2 2 0 00.73 2.73l.15.1a2 2 0 011 1.72v.51a2 2 0 01-1 1.74l-.15.09a2 2 0 00-.73 2.73l.22.38a2 2 0 002.73.73l.15-.08a2 2 0 012 0l.43.25a2 2 0 011 1.73V20a2 2 0 002 2h.44a2 2 0 002-2v-.18a2 2 0 011-1.73l.43-.25a2 2 0 012 0l.15.08a2 2 0 002.73-.73l.22-.39a2 2 0 00-.73-2.73l-.15-.08a2 2 0 01-1-1.74v-.5a2 2 0 011-1.74l.15-.09a2 2 0 00.73-2.73l-.22-.38a2 2 0 00-2.73-.73l-.15.08a2 2 0 01-2 0l-.43-.25a2 2 0 01-1-1.73V4a2 2 0 00-2-2z"/>
      <circle cx="12" cy="12" r="3"/>
    </svg>
  );
}

// A pulse line, for what friends have been up to
export function GroupIcon({ className = "", size = 24 }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="9" cy="8" r="3.5"/>
      <path d="M2.5 20c0-3.6 2.9-6.5 6.5-6.5s6.5 2.9 6.5 6.5"/>
      <path d="M16 4.6a3.5 3.5 0 010 6.8M18.5 14c1.8 1 3 3 3 6"/>
    </svg>
  );
}

// Three people side by side, the middle one in front: a group, as
// against the two of Friends
export function GroupsIcon({ className = "", size = 24 }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="8" r="3"/>
      <path d="M6.5 20c0-3 2.5-5.5 5.5-5.5s5.5 2.5 5.5 5.5"/>
      <circle cx="5" cy="9.5" r="2"/>
      <path d="M1.5 18c0-2.2 1.5-4 3.5-4 .7 0 1.3.2 1.9.5"/>
      <circle cx="19" cy="9.5" r="2"/>
      <path d="M22.5 18c0-2.2-1.5-4-3.5-4-.7 0-1.3.2-1.9.5"/>
    </svg>
  );
}

// Two overlapping circles: what two people have in common
export function CommonIcon({ className = "", size = 24 }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="9" cy="12" r="6"/>
      <circle cx="15" cy="12" r="6"/>
    </svg>
  );
}

// A folded newspaper: the feed, what friends have been reading and saying.
// Not a speech bubble, which sat beside the bell looking like another
// kind of notification. 2px beside search and notifications; 1.5px beside
// the book icon in the desktop links.
export function FeedIcon({ className = "", size = 24, strokeWidth = 2 }: IconProps & { strokeWidth?: number }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/>
      <path d="M18 14h-8M15 18h-5M10 6h8v4h-8z"/>
    </svg>
  );
}

// A small "i" in a circle: more about this, on request
export function InfoIcon({ className = "", size = 24 }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9"/>
      <path d="M12 11v5"/>
      <path d="M12 7.5h.01" strokeWidth="2"/>
    </svg>
  );
}

export function LogoutIcon({ className = "", size = 24 }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/>
      <path d="M16 17l5-5-5-5M21 12H9"/>
    </svg>
  );
}

// A house: home, on the phone header's tab bar. Lucide's house
export function HomeIcon({ className = "", size = 24, filled = false }: IconProps & { filled?: boolean }) {
  if (filled) {
    // One shape, with the outline's arched door left open
    return (
      <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2h-4.5v-5.5a2.5 2.5 0 0 0-5 0V21H5a2 2 0 0 1-2-2z"/>
      </svg>
    );
  }
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {/* One unbroken line round the house and in through its arched door:
          the filled icon's outline, so every corner joins cleanly and the
          two match exactly */}
      <path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2h-4.5v-5.5a2.5 2.5 0 0 0-5 0V21H5a2 2 0 0 1-2-2z"/>
    </svg>
  );
}

// A book with a person on its cover: someone else's books, for Borrow,
// which is every friend's books in one place. An arrow into a book read as
// "download". Lucide's book-user, like Feed's newspaper and the others here
export function BorrowIcon({ className = "", size = 24, filled = false }: IconProps & { filled?: boolean }) {
  const mask = useId();
  if (filled) {
    // The outline's book as one solid shape, so its edge runs unbroken
    // round the spine and the curl of pages, with the page strip and the
    // person cut out of it (see-through, so it works on any background)
    return (
      <svg className={className} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <mask id={mask}>
          <rect width="24" height="24" fill="white"/>
          <g fill="none" stroke="black">
            <path d="M15 13a3 3 0 1 0-6 0" strokeWidth="2" strokeLinecap="round"/>
            <circle cx="12" cy="8" r="2" strokeWidth="2"/>
            <path d="M6.5 19.5H19.125" strokeWidth="3.25"/>
          </g>
          <circle cx="6.5" cy="19.5" r="1.625" fill="black"/>
        </mask>
        <path mask={`url(#${mask})`} fill="currentColor" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" d="M6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/>
      </svg>
    );
  }
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 13a3 3 0 1 0-6 0"/>
      <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"/>
      <circle cx="12" cy="8" r="2"/>
    </svg>
  );
}

export function BookIcon({ className = "", size = 24 }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 19.5V5a2 2 0 012-2h13v15H6a2 2 0 00-2 2v.5A1.5 1.5 0 005.5 22H19"/>
      <path d="M8 3v8l2.5-1.5L13 11V3"/>
    </svg>
  );
}

export function LinkIcon({ className = "", size = 24 }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 13.5a4 4 0 005.7.3l3-3a4 4 0 00-5.7-5.6l-1.6 1.6"/>
      <path d="M14 10.5a4 4 0 00-5.7-.3l-3 3a4 4 0 005.7 5.6l1.6-1.6"/>
    </svg>
  );
}

export function PencilIcon({ className = "", size = 24 }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M16.5 3.5l4 4L8 20H4v-4zM14 6l4 4"/>
    </svg>
  );
}

export function CheckCircleIcon({ className = "", size = 24 }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/>
    </svg>
  );
}

export function HistoryIcon({ className = "", size = 24 }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
      <path d="M13 3c-4.97 0-9 4.03-9 9H1l3.89 3.89.07.14L9 12H6c0-3.87 3.13-7 7-7s7 3.13 7 7-3.13 7-7 7c-1.93 0-3.68-.79-4.94-2.06l-1.42 1.42C8.27 19.99 10.51 21 13 21c4.97 0 9-4.03 9-9s-4.03-9-9-9zm-1 5v5l4.28 2.54.72-1.21-3.5-2.08V8H12z"/>
    </svg>
  );
}

export function DashboardIcon({ className = "", size = 24 }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3.5" y="3.5" width="7" height="9" rx="1.5"/>
      <rect x="13.5" y="3.5" width="7" height="5" rx="1.5"/>
      <rect x="13.5" y="11.5" width="7" height="9" rx="1.5"/>
      <rect x="3.5" y="15.5" width="7" height="5" rx="1.5"/>
    </svg>
  );
}

export function ClockIcon({ className = "", size = 24 }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
      <path d="M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67z"/>
    </svg>
  );
}

export function HeartIcon({
  className = "",
  size = 24,
  filled = false,
}: IconProps & { filled?: boolean }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0016.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 002 8.5c0 2.3 1.5 4.05 3 5.5l7 7z"/>
    </svg>
  );
}

// Arrow heading out, for a book that's lent out
// A plain check: the owner has read this one
export function ReadIcon({ className = "", size = 24 }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

// Arrow into a tray: bringing books in from elsewhere
export function ImportIcon({ className = "", size = 24 }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v11M7.5 9.5L12 14l4.5-4.5" />
      <path d="M4 15v3.5A1.5 1.5 0 005.5 20h13a1.5 1.5 0 001.5-1.5V15" />
    </svg>
  );
}

// Arrow out of a tray: taking your books with you
export function ExportIcon({ className = "", size = 24 }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 14V3M7.5 7.5L12 3l4.5 4.5" />
      <path d="M4 15v3.5A1.5 1.5 0 005.5 20h13a1.5 1.5 0 001.5-1.5V15" />
    </svg>
  );
}

export function CameraIcon({ className = "", size = 24 }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 8.5A1.5 1.5 0 015.5 7h2l1.2-2h6.6L16.5 7h2A1.5 1.5 0 0120 8.5v9a1.5 1.5 0 01-1.5 1.5h-13A1.5 1.5 0 014 17.5z" />
      <circle cx="12" cy="13" r="3.25" />
    </svg>
  );
}

// A push pin: pinned to the top of a public page
// A map pin: where someone is
export function LocationIcon({ className = "", size = 24 }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" />
      <circle cx="12" cy="10" r="2.3" />
    </svg>
  );
}

export function PinIcon({ className = "", size = 24, filled = false }: IconProps & { filled?: boolean }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 3.5h6l-1 6 3.5 3.5v1.5h-11V13L10 9.5z" />
      <path d="M12 14.5V21" />
    </svg>
  );
}

// An eye struck through: kept out of sight
export function HiddenIcon({ className = "", size = 24 }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12s3.5-6.5 9-6.5S21 12 21 12s-3.5 6.5-9 6.5S3 12 3 12z" />
      <circle cx="12" cy="12" r="2.5" />
      <path d="M4 20L20 4" />
    </svg>
  );
}

export function BookmarkIcon({ className = "", size = 24, filled = false }: IconProps & { filled?: boolean }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6.5 3.5h11v17l-5.5-4-5.5 4z" />
    </svg>
  );
}

export function LentIcon({ className = "", size = 24 }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 17L17 7M8 7h9v9"/>
    </svg>
  );
}

// Arrow coming in, for a book borrowed from a friend
export function BorrowedIcon({ className = "", size = 24 }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M17 7L7 17M16 17H7V8"/>
    </svg>
  );
}

// A barcode in a scanner's corners, for the check-out desk
export function CheckoutIcon({ className = "", size = 24 }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3M7 8v8M10.5 8v8M13 8v8M17 8v8" />
    </svg>
  );
}

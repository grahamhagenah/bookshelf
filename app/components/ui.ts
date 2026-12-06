// The shared looks: a green button for the one main thing on a page, a
// quiet outlined one for everything beside it, both in three sizes; the
// text field every form uses; and a section's heading

const sizes = {
  sm: "px-2.5 py-1",
  md: "px-3 py-1.5",
  lg: "px-4 py-2",
} as const;
export type ButtonSize = keyof typeof sizes;

export const primaryButton = (size: ButtonSize = "lg") =>
  `rounded-md bg-forest-600 ${sizes[size]} text-sm font-medium text-white hover:bg-forest-700 transition-colors disabled:opacity-50`;

export const quietButton = (size: ButtonSize = "lg") =>
  `rounded-md border border-stone-200 dark:border-stone-700 ${sizes[size]} text-sm text-stone-700 dark:text-stone-200 hover:border-stone-400 dark:hover:border-stone-500 hover:text-stone-900 dark:hover:text-white transition-colors disabled:opacity-50`;

export const textField =
  "w-full rounded-md border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 py-2 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none focus:border-stone-400 dark:focus:border-stone-500 focus:ring-2 focus:ring-stone-900/10 dark:focus:ring-white/10 transition-colors";

// A due date's text in its status color (see dueTone in ~/due)
export const dueToneText = {
  late: "text-danger-700 dark:text-danger-400",
  soon: "text-warn-700 dark:text-warn-400",
} as const;

export const sectionHeading = "text-lg font-semibold text-stone-900 dark:text-stone-100";

// The page you're on, in the header: a green bar under it on the
// header's bottom edge, as tabs mark theirs, with its icon (and its name,
// from lg) in the usual dark. On phones the icon for the page you're on
// also turns solid (each icon's `filled`)
export const hereIcon =
  "relative text-stone-900 dark:text-stone-100 after:absolute after:inset-x-2.5 after:-bottom-[7px] after:h-0.5 after:rounded-full after:bg-forest-600 dark:after:bg-forest-400";

// The header's icons on phones and tablets: icons alone, centred in a
// circle (48px on phones, 42px on the smallest, under 360px; 44px on
// tablets), named for screen readers and in a tooltip. From lg, their
// names sit beside them
export const phoneTab =
  "inline-flex items-center justify-center w-[42px] h-[42px] min-[360px]:w-12 min-[360px]:h-12 md:w-11 md:h-11 rounded-full transition-colors";
// And one line weight for all of their icons, a little heavier than the
// wider screens' 1.5, for their size
export const phoneTabIcon = "[stroke-width:1.75]";

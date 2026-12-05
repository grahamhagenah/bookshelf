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

export const sectionHeading = "text-lg font-semibold text-stone-900 dark:text-stone-100";

// The page you're on, in the header: a green bar under it on the
// header's bottom edge, as tabs mark theirs, with its icon and words in the
// usual dark. Phones show icons only and no bar, so there the icon goes
// green instead
export const hereIcon =
  "relative text-stone-900 dark:text-stone-100 [&_svg]:text-forest-600 dark:[&_svg]:text-forest-400 md:[&_svg]:text-current dark:md:[&_svg]:text-current md:after:absolute md:after:inset-x-2.5 md:after:-bottom-[7px] md:after:h-0.5 md:after:rounded-full md:after:bg-forest-600 dark:md:after:bg-forest-400";

// On phones and tablets the header's icons carry their names in small type
// under them, in the same 48px square (44px on tablets, where they're
// clicked rather than tapped), so nobody has to guess what one is.
// The names sit on one line along the foot, whatever the picture above.
// From lg the names sit beside the icons instead
export const phoneTab =
  "inline-flex flex-col items-center justify-end gap-0.5 pb-1 w-12 h-12 md:w-11 md:h-11 rounded-full transition-colors";
export const phoneTabLabel = "text-[11px] md:text-[10px] leading-none font-medium tracking-tight lg:hidden";
// And one line weight for all of their icons, a little heavier than the
// wider screens' 1.5, for their size
export const phoneTabIcon = "[stroke-width:1.75]";

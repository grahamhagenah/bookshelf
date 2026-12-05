import { Link } from "react-router";

import { ReadIcon } from "./icons";

// Where reading counts are shown: a reminder that books you don't own
// count too, and the two ways to add them

const link =
  "font-medium text-stone-700 dark:text-stone-200 underline underline-offset-2 decoration-stone-300 dark:decoration-stone-600 hover:decoration-stone-500";

export default function LogReadingHint({ className = "" }: { className?: string }) {
  return (
    <p className={`flex items-start gap-2 text-sm text-stone-500 dark:text-stone-400 ${className}`}>
      <ReadIcon size={16} className="mt-0.5 flex-shrink-0 text-stone-400 dark:text-stone-500" />
      <span>
        Library books and others you don&apos;t own count too.{" "}
        <Link to="/search" className={link}>
          Search for one
        </Link>{" "}
        and choose <span className="font-medium text-stone-700 dark:text-stone-200">I read it</span>, or{" "}
        <Link to="/import" className={link}>
          bring in your history
        </Link>{" "}
        from Goodreads or StoryGraph.
      </span>
    </p>
  );
}

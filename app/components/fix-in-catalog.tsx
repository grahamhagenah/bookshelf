import { Link } from "react-router";

import { useOptionalUser } from "~/utils";

// For the admin only: straight from a book, wherever it turns up, to
// putting its details right in the dashboard's catalog
export default function FixInCatalog({
  workKey,
  className = "",
}: {
  workKey: string | null | undefined;
  className?: string;
}) {
  const user = useOptionalUser();
  const olid = workKey?.match(/^\/works\/(OL\d+W)$/)?.[1];
  if (!user?.isAdmin || !olid) return null;
  return (
    <Link
      to={`/dashboard/catalog/${olid}`}
      className={`text-stone-500 underline underline-offset-2 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100 ${className}`}
    >
      Fix in catalog
    </Link>
  );
}

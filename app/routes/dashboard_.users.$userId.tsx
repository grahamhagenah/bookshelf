import { data, Form, Link, useLoaderData, useNavigation } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import invariant from "tiny-invariant";

import Library from "~/components/library";
import { useTimeZone } from "~/components/use-time-zone";
import { formatDate } from "~/dates";
import { prisma } from "~/db.server";
import { getBookListItems } from "~/models/book.server";
import { shelfIds } from "~/models/household.server";
import { getLoveCounts } from "~/models/note.server";
import { getUserById, isUserAdmin } from "~/models/user.server";
import { seo } from "~/seo";
import { requireUserId } from "~/session.server";

// The admin's look at someone's shelf, from the dashboard's People, to
// help with a problem or check how their books came out of Open Library.
// What a friend would see: the books and what's out, not their notes,
// read marks or the books' own pages.

export const meta: MetaFunction = () => seo({ title: "Shelf · Admin", noindex: true });

export const handle = {
  breadcrumbs: (data: { name?: string } | undefined) => [
    { label: "Admin Dashboard", href: "/dashboard?tab=people" },
    { label: data?.name ?? "Shelf" },
  ],
};

export const loader = async ({ params, request }: LoaderFunctionArgs) => {
  const adminId = await requireUserId(request);
  if (!(await isUserAdmin(adminId))) throw new Response("Forbidden", { status: 403 });
  invariant(params.userId, "userId not found");

  const user = await getUserById(params.userId);
  if (!user) throw new Response("Not Found", { status: 404 });

  // Their shelf includes their household's books, as their friends see it
  const ids = await shelfIds(user.id);
  const books = await getBookListItems(ids);
  const loveCounts = await getLoveCounts(books.map((book) => book.id));
  return data({
    name: `${user.firstname} ${user.surname}`,
    email: user.email,
    joined: user.createdAt,
    isAdmin: user.isAdmin,
    testAccount: (await prisma.user.findUnique({ where: { id: user.id }, select: { testAccount: true } }))?.testAccount ?? false,
    shared: ids.length > 1,
    bookListItems: books.map((book) => ({ ...book, loveCount: loveCounts.get(book.id) ?? 0 })),
  });
};

// Marked as a test account, or not: test accounts (and admins') are left
// out of Trends, so trying things out doesn't read as growth
export const action = async ({ params, request }: ActionFunctionArgs) => {
  const adminId = await requireUserId(request);
  if (!(await isUserAdmin(adminId))) throw new Response("Forbidden", { status: 403 });
  invariant(params.userId, "userId not found");
  const form = await request.formData();
  if (form.get("intent") !== "testAccount") throw new Response("Unknown intent", { status: 400 });
  await prisma.user.update({
    where: { id: params.userId },
    data: { testAccount: form.get("on") === "true" },
  });
  return data({ ok: true });
};

export default function AdminShelf() {
  const timeZone = useTimeZone();
  const { name, email, joined, isAdmin, testAccount, shared, bookListItems } = useLoaderData<typeof loader>();
  const saving = useNavigation().formData?.get("intent") === "testAccount";
  const header = (
        <div className="mb-6">
          <Link
            to="/dashboard?tab=people"
            className="text-sm text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100"
          >
            ← People
          </Link>
          <h1 className="mt-2 text-xl font-semibold text-stone-900 dark:text-stone-50">{name}&rsquo;s shelf</h1>
          <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
            {email} · joined{" "}
            {formatDate(joined, { month: "short", day: "numeric", year: "numeric" }, timeZone)} ·{" "}
            {bookListItems.length} {bookListItems.length === 1 ? "book" : "books"}
            {shared ? " · a shared shelf" : ""}
          </p>
          <p className="mt-3 rounded-lg border border-dashed border-stone-300 dark:border-stone-700 px-3 py-2 text-sm text-stone-600 dark:text-stone-300">
            Admin view: what their friends see. Their notes, read marks and the books&rsquo; own pages
            stay private.
          </p>
          {isAdmin ? (
            <p className="mt-3 text-sm text-stone-500 dark:text-stone-400">
              An admin: their account, books and loans are left out of Trends.
            </p>
          ) : (
            <Form method="post" className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <input type="hidden" name="intent" value="testAccount" />
              <input type="hidden" name="on" value={testAccount ? "false" : "true"} />
              <span className="text-stone-600 dark:text-stone-300">
                {testAccount
                  ? "A test account: its sign-up, books and loans are left out of Trends."
                  : "Counted in Trends."}
              </span>
              <button
                type="submit"
                disabled={saving}
                className="text-stone-700 dark:text-stone-200 underline underline-offset-2 decoration-stone-300 dark:decoration-stone-600 hover:decoration-stone-500 disabled:opacity-60"
              >
                {testAccount ? "Count it again" : "Mark as a test account"}
              </button>
            </Form>
          )}
        </div>
  );
  // With no books, the shelf's own empty page would leave the header out:
  // a test account is often just that, so it's shown here
  if (bookListItems.length === 0) {
    return (
      <main className="mx-auto mt-8 w-full max-w-5xl px-4 pb-8 md:mt-10 md:px-8">
        {header}
        <p className="text-sm text-stone-500 dark:text-stone-400">No books on their shelf yet.</p>
      </main>
    );
  }
  return (
    <Library
      bookListItems={bookListItems}
      ownerName={name}
      linkBooks={false}
      header={header}
    />
  );
}

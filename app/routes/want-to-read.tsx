
import { data, Form, Link, redirect, useActionData, useFetcher, useLoaderData, useLocation } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";

import {
  BookRow,
  bookRowGrid,
  RowLine,
  RowMenu,
  RowMenuDivider,
  rowMenuHint,
  rowMenuItem,
  rowMenuList,
  RowSub,
  rowEmphasis,
  rowPrimary,
  rowSecondary,
} from "~/components/book-row";
import EmptyList from "~/components/empty-list";
import { BookmarkIcon } from "~/components/icons";
import Layout from "~/components/layout";
import { useListFilter } from "~/components/list-filter";
import PersonLink from "~/components/person-link";
import ShelfTabs from "~/components/shelf-tabs";
import { useLocalToday } from "~/components/use-local-today";
import { circleOf } from "~/models/circle.server";
import { getShelfCounts } from "~/models/history.server";
import {
  finishWish,
  getWantToRead,
  moveToShelf,
  removeWantToRead,
} from "~/models/wish.server";
import { LIMIT_MESSAGES, UPGRADE_PATH } from "~/plan";
import { roomForBooks } from "~/plan.server";
import { seo } from "~/seo";
import { requireUserId } from "~/session.server";
import { badReadDate, parseReadDate, workPath } from "~/utils";

export const meta: MetaFunction = () =>
  seo({ title: "Want to read", noindex: true });

export const handle = {
  breadcrumb: () => <span>Want to read</span>,
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const userId = await requireUserId(request);
  const [items, counts] = await Promise.all([
    getWantToRead(userId),
    getShelfCounts(userId),
  ]);
  return data({
    items,
    // Whose names open their shelf: friends and group-mates
    friendIds: (await circleOf(userId)).ids,
    counts,
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const userId = await requireUserId(request);
  const form = await request.formData();
  const id = form.get("id");
  if (typeof id !== "string")
    return data({ error: "No book given" }, { status: 400 });

  if (form.get("intent") === "finished") {
    if (badReadDate(form.get("readAt")))
      return data({ error: "That isn't a date you could have read it" }, { status: 400 });
    await finishWish(id, userId, parseReadDate(form.get("readAt")));
    return data({ ok: true, finished: true });
  }
  if (form.get("intent") === "remove") {
    await removeWantToRead(id, userId);
    return data({ ok: true });
  }
  if (form.get("intent") === "gotIt") {
    if ((await roomForBooks(userId)) < 1) {
      return data(
        { error: LIMIT_MESSAGES.books, limit: true },
        { status: 403 },
      );
    }
    const book = await moveToShelf(id, userId);
    return book ? redirect(`/books/${book.id}`) : data({ ok: true });
  }
  return data({ error: "Unknown action" }, { status: 400 });
};

type Item = Awaited<ReturnType<typeof getWantToRead>>[number];

function WantRow({
  item,
  friendIds,
}: {
  item: Item;
  friendIds: string[];
}) {
  const remove = useFetcher({ key: `remove-${item.id}` });
  const finish = useFetcher({ key: `finish-${item.id}` });
  const today = useLocalToday();
  // Arriving from a cover on the home page with copies to pick from: the
  // page scrolls here, and the book is lightly tinted
  const picked = useLocation().hash === `#wish-${item.id}`;
  if (remove.state !== "idle" || finish.state !== "idle") return null;
  const page = workPath(item.openLibraryKey) ?? `/want-to-read/${item.id}`;

  // Available copies first, so the one you can ask for leads
  const copies = [...item.copies].sort(
    (a, b) => Number(b.available) - Number(a.available),
  );
  // A copy a friend could lend you now: the one to ask for
  const borrowable = copies.find((copy) => copy.available);
  // Everyone with a copy, once each
  const owners = copies
    .map((copy) => copy.owner)
    .filter((owner, index, all) => all.findIndex((other) => other.id === owner.id) === index);
  return (
    <BookRow
      id={`wish-${item.id}`}
      to={page}
      book={item}
      // The tint reaches past the row's edges with a shadow, so nothing moves
      className={`scroll-mt-24 transition-colors ${
        picked
          ? "bg-forest-600/[0.06] shadow-[0_0_0_10px_rgb(31_107_78/0.06)] dark:bg-forest-400/10 dark:shadow-[0_0_0_10px_rgb(58_154_116/0.1)]"
          : ""
      }`}
      line={
        // Who has it, then, quieter, how the copy you could get soonest
        // stands, as History says who had a book and then when
        <RowLine>
          {owners.length === 0 ? (
            "None of your friends have it yet"
          ) : (
            <>
              {owners.slice(0, 2).map((owner, index) => (
                <span key={owner.id}>
                  {index > 0 ? (owners.length > 2 ? ", " : " and ") : null}
                  <span className={rowEmphasis}>
                    <PersonLink id={owner.id} name={owner.firstname} friendIds={friendIds} />
                  </span>
                </span>
              ))}
              {owners.length > 2
                ? ` and ${owners.length - 2} ${owners.length === 3 ? "other" : "others"} have it`
                : owners.length === 2
                  ? " have it"
                  : " has it"}
              {/* Why there's no asking yet; one free to borrow has its
                  button below instead */}
              {borrowable ? null : (
                <RowSub>
                  <Link
                    to={`/books/${copies[0].bookId}`}
                    className="underline-offset-2 hover:underline hover:text-stone-600 dark:hover:text-stone-300"
                  >
                    {copies[0].notLending ? "Not lending right now" : "Lent out right now"}
                  </Link>
                </RowSub>
              )}
            </>
          )}
        </RowLine>
      }
      // Taking it off the list: last and quietest, in the corner's menu
      corner={
        <RowMenu label={`More for ${item.title}`}>
          <Link to={page} role="menuitem" className={rowMenuItem}>
            Open book page
          </Link>
          {/* With a friend's copy to ask for, this waits in here, so what's
              below the title keeps to one line */}
          {borrowable ? (
            <Form method="post">
              <input type="hidden" name="intent" value="gotIt" />
              <input type="hidden" name="id" value={item.id} />
              <button type="submit" role="menuitem" className={rowMenuItem}>
                Got a copy
                <span className={rowMenuHint}>Moves it to your shelf</span>
              </button>
            </Form>
          ) : null}
          <RowMenuDivider />
          <remove.Form method="post">
            <input type="hidden" name="intent" value="remove" />
            <input type="hidden" name="id" value={item.id} />
            <button type="submit" role="menuitem" className={rowMenuItem}>
              Remove from <span className={rowMenuList}>Want to read</span>
            </button>
          </remove.Form>
        </RowMenu>
      }
      // Asking a friend leads when one has it free, then getting your own copy
      actions={
        <>
          {borrowable ? (
            <Link to={`/books/${borrowable.bookId}`} className={rowPrimary}>
              Ask to borrow
            </Link>
          ) : (
            <Form method="post">
              <input type="hidden" name="intent" value="gotIt" />
              <input type="hidden" name="id" value={item.id} />
              <button type="submit" className={rowPrimary} title="Move it to your shelf">
                Got a copy
              </button>
            </Form>
          )}
          {/* Read it without owning it: onto Also read, off the list */}
          <finish.Form method="post">
            <input type="hidden" name="intent" value="finished" />
            <input type="hidden" name="id" value={item.id} />
            {/* Finished today where they are, not where the server is */}
            {today ? <input type="hidden" name="readAt" value={today} /> : null}
            <button type="submit" className={`${rowSecondary} -my-2 py-2`} title="Mark it read and take it off this list">
              Finished it
            </button>
          </finish.Form>
        </>
      }
    />
  );
}

export default function WantToRead() {
  const { items, friendIds, counts } = useLoaderData<typeof loader>();
  // Whether a friend has a copy: the ones to ask for, and the ones to wait on
  const { shown, chips } = useListFilter(items, [
    { value: "friend", label: "A friend has it", test: (item) => item.copies.length > 0 },
    { value: "nobody", label: "No one has it yet", test: (item) => item.copies.length === 0 },
  ]);
  // "Got a copy" with a full shelf on the free plan
  const actionData = useActionData<typeof action>();
  const limit =
    actionData && "limit" in actionData && "error" in actionData
      ? actionData.error
      : null;

  return (
    <Layout title="Want to read">
      <section>
        <ShelfTabs counts={{ ...counts, want: items.length }} add={items.length > 0 ? { to: "/search?for=want", label: "Find books", search: true } : undefined} />

        {limit ? (
          <p
            role="alert"
            className="mt-4 rounded-lg bg-stone-100 dark:bg-stone-900 px-4 py-3 text-sm text-stone-700 dark:text-stone-200"
          >
            {limit}{" "}
            <Link
              to={UPGRADE_PATH}
              className="font-medium text-forest-700 dark:text-forest-400 underline underline-offset-2"
            >
              See Stacks Plus
            </Link>
          </p>
        ) : null}

        {items.length === 0 ? (
          <EmptyList
            icon={<BookmarkIcon size={28} />}
            title="Books you'd like to read"
            action={{ to: "/search?for=want", label: "Find books", search: true }}
          >
            Keep the ones you don&apos;t own here, and you&apos;ll hear when a
            friend has a copy to lend. Or{" "}
            <Link to="/import" className="underline underline-offset-2">
              import your to-read shelf
            </Link>{" "}
            from Goodreads.
          </EmptyList>
        ) : (
          // In columns where there's room; each row ruled underneath, so
          // the rules line up across them
          <>
            {chips}
            <ul className={`mt-4 ${bookRowGrid}`}>
              {shown.map((item) => (
                <WantRow key={item.id} item={item} friendIds={friendIds} />
              ))}
            </ul>
          </>
        )}
      </section>
    </Layout>
  );
}

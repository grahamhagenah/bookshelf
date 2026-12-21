import { data, Link, useFetcher, useLoaderData } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";

import {
  BookRow,
  bookRowGrid,
  rowDate,
  RowLine,
  RowMenu,
  RowMenuDivider,
  rowMenuHint,
  rowMenuItem,
  rowMenuList,
  RowSub,
  YourNoteActions,
} from "~/components/book-row";
import EmptyList from "~/components/empty-list";
import { ReadIcon } from "~/components/icons";
import Layout from "~/components/layout";
import ShelfTabs from "~/components/shelf-tabs";
import { sectionHeading } from "~/components/ui";
import { useTimeZone } from "~/components/use-time-zone";
import { getShelfCounts } from "~/models/history.server";
import { findImportedWorks } from "~/models/import.server";
import { listMyWorkNotes, removeWorkNote } from "~/models/work-note.server";
import { seo } from "~/seo";
import { requireUserId } from "~/session.server";

// Books you've read, loved or written about that aren't on your shelf:
// from the library, given away, borrowed before Stacks. Your hearts and
// notes are seen by friends; marking a book read is just for you.

export const meta: MetaFunction = () =>
  seo({ title: "Also read", noindex: true });

export const handle = {
  breadcrumb: () => <span>Also read</span>,
};

// Taking a book off Also read: your read mark, heart and note on it
export const action = async ({ request }: ActionFunctionArgs) => {
  const userId = await requireUserId(request);
  const form = await request.formData();
  if (form.get("intent") === "remove") {
    await removeWorkNote(userId, String(form.get("id") ?? ""));
  }
  return data({ ok: true });
};

// Its ⋯: the book's page; onto your shelf, for a book you've since got a
// copy of (your marks go with it); and off the list, with what that
// clears said plainly
function AlsoReadMenu({ id, title, page }: { id: string; title: string; page: string | null }) {
  const remove = useFetcher();
  const add = useFetcher();
  return (
    <RowMenu label={`More for ${title}`}>
      {page ? (
        <>
          <Link to={page} role="menuitem" className={rowMenuItem}>
            Open book page
          </Link>
          <add.Form method="post" action={page}>
            <button type="submit" role="menuitem" className={rowMenuItem}>
              Add to <span className={rowMenuList}>My shelf</span>
              <span className={rowMenuHint}>Your note and heart go with it</span>
            </button>
          </add.Form>
          <RowMenuDivider />
        </>
      ) : null}
      <remove.Form method="post" action="/read-elsewhere">
        <input type="hidden" name="intent" value="remove" />
        <input type="hidden" name="id" value={id} />
        <button type="submit" role="menuitem" className={rowMenuItem}>
          Remove from <span className={rowMenuList}>Also read</span>
          <span className={rowMenuHint}>Clears your read mark, heart and note</span>
        </button>
      </remove.Form>
    </RowMenu>
  );
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const userId = await requireUserId(request);
  const [items, counts] = await Promise.all([
    listMyWorkNotes(userId),
    getShelfCounts(userId),
  ]);
  // Imported books Open Library hasn't placed yet get another look
  if (items.some((item) => !isWork(item.workKey))) void findImportedWorks(userId);
  return data({ items, counts });
};

const isWork = (key: string) => key.startsWith("/works/");

export default function ReadElsewhere() {
  const timeZone = useTimeZone();
  const { items, counts } = useLoaderData<typeof loader>();

  return (
    <Layout title="Also read">
      <section>
        <ShelfTabs counts={{ ...counts, elsewhere: items.length }} add={items.length > 0 ? { to: "/search", label: "Find books", search: true } : undefined} />

        {items.length === 0 ? (
          <EmptyList
            icon={<ReadIcon size={28} />}
            title="Books you've read elsewhere"
            action={{ to: "/search", label: "Find books", search: true }}
          >
            The ones that aren&apos;t on your shelf: library books, audiobooks,
            books you&apos;ve given away. Search for one and choose I read it,
            or bring in your reading history from Goodreads or StoryGraph
            under Import.
          </EmptyList>
        ) : (
          // In columns where there's room, as Want to read has
          <>
            {/* Reached from History rather than a tab of its own, so it
                says what it is, and what belongs here */}
            <h2 className={sectionHeading}>
              Also read
              <span className="ml-1.5 text-sm font-normal text-stone-500 dark:text-stone-400">
                {items.length}
              </span>
            </h2>
            <p className="mt-0.5 text-sm text-stone-500 dark:text-stone-400">
              Books you&apos;ve read that aren&apos;t on your shelf: library
              books, audiobooks, books you&apos;ve given away. They count in
              your stats. To add one, search for it and choose I read it.
            </p>
            <ul className={`mt-4 ${bookRowGrid}`}>
              {items.map((item) => {
                // One still being looked up opens a search for it
                const page = isWork(item.workKey)
                  ? item.workKey
                  : `/search?q=${encodeURIComponent(`${item.title} ${item.author}`)}`;
                return (
                  <BookRow
                    key={item.id}
                    to={page}
                    book={item}
                    // What you did with it and when, as History says who had it
                    // and when; then the same buttons History gives a book you
                    // borrowed: your note, and a heart to give
                    corner={
                      <AlsoReadMenu
                        id={item.id}
                        title={item.title}
                        page={isWork(item.workKey) ? item.workKey : null}
                      />
                    }
                    line={
                      <RowLine>
                        {item.readAt ? "You read it" : item.body ? "You left a note" : "You loved it"}
                        {item.readAt ? <RowSub>{rowDate(item.readAt, timeZone)}</RowSub> : null}
                      </RowLine>
                    }
                    actions={
                      isWork(item.workKey) ? (
                        <YourNoteActions
                          notes={`${page}#notes`}
                          loveAction={page}
                          loved={item.loved}
                          hasNote={Boolean(item.body)}
                        />
                      ) : null
                    }
                  />
                );
              })}
            </ul>
          </>
        )}
      </section>
    </Layout>
  );
}

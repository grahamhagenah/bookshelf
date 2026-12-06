import { data, Link, useFetcher, useLoaderData } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";

import {
  BookRow,
  bookRowGrid,
  NoteButton,
  rowDate,
  RowLine,
  RowLoved,
  RowMenu,
  RowMenuDivider,
  rowMenuHint,
  rowMenuItem,
  rowMenuList,
  RowSub,
  rowEmphasis,
  YourNoteActions,
} from "~/components/book-row";
import EmptyList from "~/components/empty-list";
import { HistoryIcon } from "~/components/icons";
import Layout from "~/components/layout";
import { useListFilter } from "~/components/list-filter";
import PersonLink from "~/components/person-link";
import ShelfTabs from "~/components/shelf-tabs";
import { useTimeZone } from "~/components/use-time-zone";
import { getHistory, getShelfCounts, hideFromHistory } from "~/models/history.server";
import { getUserById } from "~/models/user.server";
import { seo } from "~/seo";
import { requireUserId } from "~/session.server";
import type { LoaderData } from "~/utils";

// Every book that's passed between you and a friend, so you can find the
// one you read a few weeks ago and say what you thought of it

export const meta: MetaFunction = () => seo({ title: "History", noindex: true });

export const handle = {
  breadcrumb: () => <span>History</span>,
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const userId = await requireUserId(request);
  const [user, entries, counts] = await Promise.all([
    getUserById(userId),
    getHistory(userId),
    getShelfCounts(userId),
  ]);
  return data({
    entries,
    counts,
    friendIds: user?.following.map((friend) => friend.id) ?? [],
  });
};

// Hiding a loan from your History; your friend's keeps it
export const action = async ({ request }: ActionFunctionArgs) => {
  const userId = await requireUserId(request);
  const form = await request.formData();
  if (form.get("intent") === "hide") {
    await hideFromHistory(userId, {
      id: String(form.get("id") ?? ""),
      kind: form.get("kind") === "borrowed" ? "borrowed" : "lent",
    });
  }
  return data({ ok: true });
};

type Entry = LoaderData<typeof loader>["entries"][number];

function HistoryRow({ entry, friendIds }: { entry: Entry; friendIds: string[] }) {
  const timeZone = useTimeZone();
  const hide = useFetcher();
  const borrowed = entry.kind === "borrowed";
  // First names: the rows say enough without the rest, and stay short
  const name = entry.person.firstname;
  const person = (
    <span className={`whitespace-nowrap ${rowEmphasis}`}>
      <PersonLink id={entry.person.id} name={name} friendIds={friendIds} />
    </span>
  );
  // Said from your side, so which way it went is plain, then when: the two
  // dates out and back ("Since" only as a fallback)
  const who = borrowed ? <>You borrowed from {person}</> : <>You lent to {person}</>;
  const when = entry.returnedAt
    ? `${rowDate(entry.borrowedAt, timeZone)} – ${rowDate(entry.returnedAt, timeZone)}`
    : `Since ${rowDate(entry.borrowedAt, timeZone)}`;

  // What was said about it lives on the book's page. The row's button goes
  // there, with a heart in it when the book was loved: yours on a book you
  // borrowed (and a heart to give, if you haven't), the borrower's on one
  // you lent
  const body = entry.note?.body?.trim();
  const loved = Boolean(entry.note?.loved);
  const notes = `/books/${entry.book.id}#notes`;
  const actions = borrowed ? (
    <YourNoteActions
      notes={notes}
      loveAction={`/books/${entry.book.id}`}
      loved={loved}
      hasNote={Boolean(body)}
    />
  ) : body ? (
    <NoteButton to={notes} loved={loved}>
      Read {name}&apos;s note
    </NoteButton>
  ) : loved ? (
    // Loved, with nothing to read: the heart said quietly
    <RowLoved>{name} loved it</RowLoved>
  ) : null;

  // Gone as soon as it's hidden
  if (hide.state !== "idle") return null;
  return (
    <BookRow
      to={`/books/${entry.book.id}`}
      book={entry.book}
      corner={
        <RowMenu label={`More for ${entry.book.title}`}>
          <Link to={`/books/${entry.book.id}`} role="menuitem" className={rowMenuItem}>
            Open book page
          </Link>
          {friendIds.includes(entry.person.id) ? (
            <Link to={`/friend/${entry.person.id}`} role="menuitem" className={rowMenuItem}>
              See {name}&apos;s shelf
            </Link>
          ) : null}
          <RowMenuDivider />
          <hide.Form method="post" action="/history">
            <input type="hidden" name="intent" value="hide" />
            <input type="hidden" name="id" value={entry.id} />
            <input type="hidden" name="kind" value={entry.kind} />
            <button type="submit" role="menuitem" className={rowMenuItem}>
              Hide from <span className={rowMenuList}>History</span>
              <span className={rowMenuHint}>Only from yours; {name} still sees it</span>
            </button>
          </hide.Form>
        </RowMenu>
      }
      line={
        <RowLine>
          {who}
          <RowSub>{when}</RowSub>
        </RowLine>
      }
      actions={actions}
    />
  );
}

export default function History() {
  const { entries, counts, friendIds } = useLoaderData<typeof loader>();
  const { shown, chips } = useListFilter(entries, [
    { value: "lent", label: "Lent", test: (entry) => entry.kind === "lent" },
    { value: "borrowed", label: "Borrowed", test: (entry) => entry.kind === "borrowed" },
  ]);

  return (
    <Layout title="History">
      <section>
        <ShelfTabs counts={{ ...counts, history: entries.length }} />

        {/* The filters, and across from them the way to Also read: books
            you've read that were never on your shelf, kept here rather
            than in a tab of their own */}
        <div className="flex min-h-7 items-center gap-3">
          {chips}
          <Link
            to="/read-elsewhere"
            className="ml-auto inline-flex flex-shrink-0 items-center gap-1 whitespace-nowrap text-sm text-stone-500 dark:text-stone-400 underline-offset-4 hover:text-stone-800 hover:underline dark:hover:text-stone-200"
          >
            Also read
            {counts.elsewhere ? (
              <span className="text-stone-400 dark:text-stone-500">{counts.elsewhere}</span>
            ) : null}
            <span aria-hidden="true">→</span>
          </Link>
        </div>

        {entries.length === 0 ? (
          <EmptyList
            icon={<HistoryIcon size={28} />}
            title="Your lending history"
            action={{ to: "/friends/books", label: "See friends' books" }}
          >
            Books you&apos;ve borrowed and lent show up here once they&apos;re
            back. What&apos;s out now is on your shelf.
          </EmptyList>
        ) : (
          // Loans that are over, both ways, the most recently back first;
          // what's out now is on your shelf. In columns where there's room,
          // as Want to read and Also read
          <ul className={`mt-4 ${bookRowGrid}`}>
            {shown.map((entry) => (
              <HistoryRow key={`${entry.kind}-${entry.id}`} entry={entry} friendIds={friendIds} />
            ))}
          </ul>
        )}
      </section>
    </Layout>
  );
}

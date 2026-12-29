import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  data,
  Form,
  Link,
  useActionData,
  useLoaderData,
  useNavigation,
  useRevalidator,
} from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import invariant from "tiny-invariant";

import type { BookAction } from "~/book-page/context";
import {
  WaitInLine,
  NotLendingNotice,
  NotLendingSetting,
  LendToFriend,
  LendingSummary,
  LendingHistory,
} from "~/book-page/lending";
import { lendingActions } from "~/book-page/lending.server";
import { markActions } from "~/book-page/marks.server";
import {
  Placeholder,
  AboutAuthor,
  BookCover,
  BookFacts,
  CoverPicker,
  TitleSuggestion,
  AddYours,
  ActionBar,
} from "~/book-page/parts";
import { shelfActions } from "~/book-page/shelf.server";
import { gapLink, quietLabel, panel, labelClass } from "~/book-page/styles";
import ClampedText from "~/components/clamped-text";
import ErrorPage from "~/components/error-page";
import FixInCatalog from "~/components/fix-in-catalog";
import { LentIcon, PencilIcon } from "~/components/icons";
import ReaderNotes, { HideToggle, PinToggle, quietAction } from "~/components/reader-notes";
import SubjectTags from "~/components/subject-tags";
import { primaryButton, quietButton, textField } from "~/components/ui";
import { useDates } from "~/components/use-time-zone";
import { formatDate, isThisYear } from "~/dates";
import { prisma } from "~/db.server";
import { isNotLending, lendingAgainOn, REQUEST_NOTE_MAX } from "~/lending";
import {
  getBookById,
  getReadAt,
  DEFAULT_LOAN_WEEKS,
  EXTEND_WEEKS,
  LOAN_WEEKS,
  undoableReturn,
  getLendingHistory,
  tidySubjects,
} from "~/models/book.server";
import { inCircle } from "~/models/circle.server";
import { getHolds } from "~/models/hold.server";
import { shelfIds } from "~/models/household.server";
import { nameList } from "~/models/name-list.server";
import { NOTE_MAX_LENGTH, canLeaveNote, getReaderNotes } from "~/models/note.server";
import { fillInBookOnce, getAuthor, tidyAuthor } from "~/models/openlibrary.server";
import {
  getUserById,
  getLoanReply,
  hasPendingBookRequest,
  pendingExtension,
} from "~/models/user.server";
import { getFriendsWorkNotes, getMyWorkNote } from "~/models/work-note.server";
import { getPin } from "~/profile.server";
import { seo } from "~/seo";
import { requireUserId } from "~/session.server";
import { addYoursDismissed } from "~/share-prompt.server";
import { timeZoneFromRequest } from "~/time-zone";
import { suggestTitle } from "~/title-suggestion";
import { cleanSubjects, stripMarkdown, useOptionalUser, workPath } from "~/utils";

interface BreadcrumbData {
  book: {
    title: string;
    user?: {
      id: string;
      firstname: string;
      surname: string;
    };
  };
  isOwner: boolean;
}

export const meta: MetaFunction<typeof loader> = ({ loaderData }) =>
  seo({
    title: loaderData?.book ? `${loaderData.book.title} by ${loaderData.book.author}` : "Book",
    noindex: true,
  });

export const handle = {
  breadcrumbs: (data: BreadcrumbData) => {
    const crumbs: { label: string; href?: string }[] = [];

    // Your own book sits in your library; a friend's, on their shelf
    if (data?.isOwner) {
      crumbs.push({ label: "My shelf", href: "/books" });
    } else if (data?.book?.user) {
      crumbs.push({ label: "Friends", href: "/friends" });
      crumbs.push({
        label: `${data.book.user.firstname} ${data.book.user.surname}`,
        href: `/friend/${data.book.user.id}`,
      });
    }

    // Always add the book title
    crumbs.push({ label: data?.book?.title || "Book" });

    return crumbs;
  },
};

export const loader = async ({ params, request }: LoaderFunctionArgs) => {
  const userId = await requireUserId(request);
  const timeZone = timeZoneFromRequest(request);
  invariant(params.bookId, "bookId not found");

  let book = await getBookById(params.bookId);
  if (!book) {
    throw new Response("Not Found", { status: 404 });
  }

  // First visit: the opening sentence, the author and any missing
  // details come from Open Library. The page doesn't wait for them; it
  // starts the look-up, shows what it has, and reloads when they're in.
  const fillingIn = !book.detailsFetchedAt;
  if (fillingIn) void fillInBookOnce(book.id);
  const [subjects, authorName] = await Promise.all([
    tidySubjects(book),
    tidyAuthor(book),
  ]);
  if (subjects !== undefined) book = { ...book, subjects };
  if (authorName !== undefined) book = { ...book, author: authorName };

  // Owner means anyone sharing the shelf the book is on
  const myShelf = await shelfIds(userId);
  const isOwner = myShelf.includes(book.userId);
  const isBorrower = book.borrowerId === userId;
  const isBorrowed = book.borrowerId !== null;

  const currentUser = await getUserById(userId);
  const followingIds = currentUser?.following?.map((friend) => friend.id) ?? [];
  // Someone you can borrow from: a friend of anyone on that shelf, or
  // someone you're in a group with (unless they keep this one off their
  // page). Named for friends, from before groups were enough.
  const ownerShelf = await shelfIds(book.userId);
  const isFriend = await inCircle(userId, book);

  // If not the owner, check if the owner is a friend, borrower, or has public sharing
  if (!isOwner && !isBorrower && !isFriend) {
    // Check if owner has public sharing enabled
    const ownerHasPublicSharing = book.user?.shareToken !== null;
    if (!ownerHasPublicSharing) {
      throw new Response("Not Found", { status: 404 });
    }
  }

  // Fetch lending history and reader notes for the book
  const [lendingHistory, readerNotes, canNote, author, holds] =
    await Promise.all([
      getLendingHistory(params.bookId),
      getReaderNotes(params.bookId),
      canLeaveNote(userId, book),
      getAuthor(book.authorKey),
      getHolds(params.bookId),
    ]);
  // Friends who read it somewhere else, and said something about it
  const readElsewhere = book.openLibraryKey
    ? await getFriendsWorkNotes(
        userId,
        book.openLibraryKey,
        readerNotes.map((note) => note.user.id),
      )
    : [];
  // A friend's copy you've never had: you may still have read the book.
  // Your heart, read mark and note go on the book itself, as on its Open
  // Library page (and in Read elsewhere), and show here with the rest.
  const workKey = workPath(book.openLibraryKey) ? book.openLibraryKey : null;
  const elsewhere = !canNote && workKey !== null;
  const myWorkNote = elsewhere ? await getMyWorkNote(userId, workKey) : null;
  // How each writer knows the book, shown under their name: this copy
  // (theirs, or borrowed, and when), or another one somewhere else
  const copyTie = (writerId: string) => {
    if (ownerShelf.includes(writerId)) {
      return writerId === userId ? "Your copy" : "Owns this copy";
    }
    // The lending history is newest first
    const loan = lendingHistory.find((entry) => entry.borrower.id === writerId);
    if (!loan) return null;
    if (!loan.returnedAt) return "Borrowing this copy now";
    return `Borrowed this copy in ${formatDate(
      loan.borrowedAt,
      {
        month: "long",
        ...(isThisYear(loan.borrowedAt, timeZone) ? {} : { year: "numeric" }),
      },
      timeZone,
    )}`;
  };
  const notes = [
    ...readerNotes.map((note) => ({ ...note, context: copyTie(note.user.id) })),
    ...[
      ...readElsewhere,
      ...(myWorkNote && (myWorkNote.loved || myWorkNote.body)
        ? [myWorkNote]
        : []),
    ].map((note) => ({ ...note, context: "Read it elsewhere" })),
  ].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  // Where you are in line for this book, counting from 1
  const holdIndex = holds.findIndex((hold) => hold.user.id === userId);

  // Mark which borrowers in history are friends
  const lendingHistoryWithFriendStatus = lendingHistory.map((entry) => ({
    ...entry,
    isFriend: followingIds.includes(entry.borrower.id),
    isCurrentUser: entry.borrower.id === userId,
  }));

  return data({
    book,
    // The viewer's own read mark; their housemate has their own. On a
    // friend's copy they've never had, the one on the book itself.
    readAt: elsewhere
      ? (myWorkNote?.readAt ?? null)
      : await getReadAt(userId, book),
    isOwner,
    // They've had this one from a friend, and have nothing on their own
    // shelf yet: asked to add some, until they do or say not now
    addYours:
      !isOwner &&
      isFriend &&
      lendingHistory.some((entry) => entry.borrower.id === userId) &&
      !addYoursDismissed(request) &&
      (await prisma.book.count({ where: { userId: { in: myShelf } } })) === 0,
    // For a title that came with a listing's clutter
    betterTitle:
      isOwner && !book.titleKept ? suggestTitle(book.title, book.author) : null,
    isBorrowed,
    isBorrower,
    isFriend,
    // Already asked to borrow it and waiting to hear, so the page says so
    // rather than offering to ask again
    requestPending: isOwner ? false : await hasPendingBookRequest(userId, book.id),
    currentUser,
    lendingHistory: lendingHistoryWithFriendStatus,
    readerNotes: notes,
    myNote: elsewhere
      ? myWorkNote
      : (readerNotes.find((note) => note.user.id === userId) ?? null),
    canNote: canNote || elsewhere,
    noteMaxLength: NOTE_MAX_LENGTH,
    extendWeeks: EXTEND_WEEKS,
    loanChoices: { weeks: LOAN_WEEKS, defaultWeeks: DEFAULT_LOAN_WEEKS },
    // People the owner lent to by name before, to pick again
    lentByName: isOwner ? await nameList(userId) : [],
    // Who's waiting is shown to the owner and the borrower; others just
    // see their own place
    waiting:
      isOwner || isBorrower
        ? holds.map((hold) => ({ ...hold.user, since: hold.createdAt }))
        : [],
    linePosition: holdIndex === -1 ? null : holdIndex + 1,
    author,
    friendIds: followingIds,
    // The latest return, while the owner can still say it never came back
    undoableReturnId: isOwner
      ? ((await undoableReturn(book.id))?.id ?? null)
      : null,
    // What the lender said when they said yes, for the one borrowing it
    loanReply: isBorrower ? await getLoanReply(book.id, userId) : null,
    // More weeks the borrower has asked for and is waiting to hear about,
    // for them and for the owner
    extensionAsked:
      book.borrowerId && (isBorrower || isOwner)
        ? await pendingExtension(book.id, book.borrowerId)
        : null,
    fillingIn,
    // Where this book stands on the viewer's public page: theirs to pin
    // or keep off, or, once they've borrowed it, theirs to pin
    page:
      isOwner || lendingHistory.some((entry) => entry.borrower.id === userId)
        ? {
            ...(await getPin(userId, book.id)),
            own: isOwner,
            hidden: book.hiddenFromPage,
          }
        : null,
  });
};

export const action = async ({ params, request }: ActionFunctionArgs) => {
  const userId = await requireUserId(request);
  invariant(params.bookId, "bookId not found");

  const formData = await request.formData();
  const intent = formData.get("intent");

  const book = await getBookById(params.bookId);
  if (!book) {
    throw new Response("Not Found", { status: 404 });
  }
  // Anyone sharing the shelf the book is on can manage it
  const managerIds = await shelfIds(userId);

  const action: BookAction = {
    request,
    userId,
    bookId: params.bookId,
    formData,
    intent,
    book,
    managerIds,
  };
  return (
    (await markActions(action)) ??
    (await lendingActions(action)) ??
    (await shelfActions(action)) ??
    null
  );
};

export default function BookDetailsPage() {
  const { monthDay } = useDates();
  const data = useLoaderData<typeof loader>();
  const user = useOptionalUser();
  const actionData = useActionData<typeof action>() as {
    success?: boolean;
    refreshed?: boolean;
    friendRequestSent?: boolean;
    reminderSent?: boolean;
    // The pasted cover link couldn't be fetched
    coverError?: string;
    // Why nothing else saved
    editError?: string;
    edited?: boolean;
    message?: string;
  } | null;
  const navigation = useNavigation();
  // The edit form, and what it was opened for: the book, its cover, or the
  // details behind their own tap
  const [editing, setEditing] = useState<"book" | "cover" | "details" | null>(null);
  const isEditing = editing !== null;
  // The lending form, opened from its button or from the bar on phones.
  // It starts closed again once the book's out.
  const [lendOpen, setLendOpen] = useState(false);
  const borrowerId = data.book.borrower?.id;
  useEffect(() => {
    if (borrowerId) setLendOpen(false);
  }, [borrowerId]);
  // The book's main action, which the bar on phones stands in for once
  // it's scrolled away
  const actionRef = useRef<HTMLDivElement>(null);

  // A book seen for the first time finishes its look-up on Open Library
  // after the page is up; the page reloads its data when that's done. A
  // plain fetch, since a fetcher started this early in hydration can be
  // dropped.
  const { revalidate } = useRevalidator();
  const askedFor = useRef<string | null>(null);
  // The look-up that came back empty-handed; its placeholders go away
  const [gaveUp, setGaveUp] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!data.fillingIn || askedFor.current === data.book.id) return;
    const id = data.book.id;
    askedFor.current = id;
    let done = false;
    fetch(`/api/book-details?bookId=${encodeURIComponent(id)}`)
      .then((response) => (response.ok ? response.json() : { done: false }))
      .then((result: { done?: boolean }) => {
        // Still on this book: show what was found
        done = result.done === true;
        if (mounted.current && askedFor.current === id && done) revalidate();
      })
      .catch(() => undefined)
      .finally(() => {
        if (mounted.current && askedFor.current === id && !done) setGaveUp(id);
      });
  }, [data.fillingIn, data.book.id, revalidate]);
  // Until it's in, what's to come keeps its place on the page. From the
  // server's render on, so the first paint already has the room.
  const lookingUp = data.fillingIn && gaveUp !== data.book.id && !isEditing;
  // Whether this visit waited for Open Library, so what it brought fades
  // in rather than popping
  const [waitedForDetails, setWaitedForDetails] = useState(false);
  useEffect(() => {
    if (lookingUp) setWaitedForDetails(true);
  }, [lookingUp]);
  // The cover field is controlled so the picker below it can fill it in
  const [cover, setCover] = useState(data.book.cover);
  // What the form opened with, sent back with it: only what's changed
  // from this is saved
  const [shown, setShown] = useState("");
  const startEditing = (part: "book" | "cover" | "details") => {
    const { title, author, cover, body, datePublished, pageCount, publisher, subjects } = data.book;
    setShown(JSON.stringify({ title, author, cover, body, datePublished, pageCount, publisher, subjects }));
    // A cover picked and then canceled isn't still picked
    setCover(data.book.cover);
    setEditing(part);
    // The form opens near the top, wherever on the page it was asked for
    requestAnimationFrame(() => {
      if (part === "book") return window.scrollTo({ top: 0 });
      document
        .getElementById(part === "cover" ? "cover-picker" : "body")
        ?.scrollIntoView({ block: "center" });
      if (part === "details") document.getElementById("body")?.focus();
    });
  };

  const isSubmitting =
    navigation.state === "submitting" &&
    navigation.formData?.get("intent") === "request";
  // These two last until the page has the result, not just until it's
  // sent: the button going back to how it was in between looks like a glitch
  const isRefreshing =
    navigation.state !== "idle" &&
    navigation.formData?.get("intent") === "refresh";
  const isSendingFriendRequest =
    navigation.state === "submitting" &&
    navigation.formData?.get("intent") === "friendRequest";
  const isSaving =
    navigation.state !== "idle" &&
    navigation.formData?.get("intent") === "edit";
  // Just now, or before: the request is still waiting on the owner
  const requestSent = actionData?.success === true || data.requestPending;
  // Asking with a note: the box opens under Ask to borrow
  const [writingNote, setWritingNote] = useState(false);
  const ownerName = data.book.user?.firstname ?? "the owner";
  const friendRequestSent = actionData?.friendRequestSent === true;
  const refreshResult = actionData?.refreshed !== undefined ? actionData : null;

  // Close edit mode after successful save, before the form is painted
  // again with its button back. What changed fades in.
  const [justSaved, setJustSaved] = useState(false);
  useLayoutEffect(() => {
    if (actionData?.edited && navigation.state === "idle") {
      setEditing(null);
      setJustSaved(true);
      // Back up to the title and cover, where the change shows
      window.scrollTo({ top: 0 });
    }
  }, [actionData?.edited, navigation.state]);

  // A cover that was turned down is why nothing saved: show the reason,
  // which is a way up from the Save button
  useEffect(() => {
    if (actionData?.coverError && navigation.state === "idle") {
      document.getElementById("cover-error")?.scrollIntoView({ block: "center" });
    }
  }, [actionData, navigation.state]);

  // Its owner isn't lending it for now: no asking, no waiting
  const notLending = isNotLending(data.book.notLendingUntil);
  const canRequestBook =
    !data.isOwner &&
    !data.isBorrowed &&
    !data.isBorrower &&
    data.isFriend &&
    !notLending;
  // The borrower's card offers the friendship instead, with the loan
  const needsFriendship = !data.isOwner && !data.isBorrower && !data.isFriend;
  // A friend's book someone else has right now: you can wait for it
  const canWaitInLine =
    !data.isOwner &&
    data.isBorrowed &&
    !data.isBorrower &&
    data.isFriend &&
    !notLending;
  const showNotLending =
    !data.isOwner && !data.isBorrower && data.isFriend && notLending;
  const lendsAgainOn = lendingAgainOn(data.book.notLendingUntil);
  // One quiet line: the year and the length. What it's about goes in tags
  // under the author; the publisher stays under Edit, since up here
  // it crowded the title.
  const subjects = cleanSubjects(data.book.subjects);
  const details = [
    data.book.datePublished ? `Published ${data.book.datePublished}` : null,
    data.book.pageCount ? `${data.book.pageCount} pages` : null,
  ].filter(Boolean);

  // Title and details: beside the cover on phones, in the main column on
  // larger screens
  const heading = (
    <>
      <h1 className="text-[1.75rem] md:text-5xl font-semibold tracking-tight leading-tight text-stone-900 dark:text-stone-100">
        {data.book.title}
      </h1>
      <p className="mt-1.5 text-lg md:mt-2 md:text-2xl text-stone-500 dark:text-stone-400">
        {/* More by them, from Open Library */}
        {data.book.author ? (
          <Link
            to={`/search?${new URLSearchParams({ q: data.book.author, type: "author" })}`}
            title={`More books by ${data.book.author}`}
            className="underline-offset-4 decoration-stone-300 dark:decoration-stone-600 hover:text-stone-800 dark:hover:text-stone-200 hover:underline"
          >
            {data.book.author}
          </Link>
        ) : null}
      </p>

      {details.length > 0 ? (
        <p className="mt-3 md:mt-4 text-[15px] md:text-base text-stone-500 dark:text-stone-400">
          {details.join(" · ")}
        </p>
      ) : lookingUp ? (
        <Placeholder className="mt-3 md:mt-4 w-48 max-w-full text-sm" />
      ) : null}

      {/* With what it changes, where a mistake is noticed */}
      {data.isOwner ? (
        <button
          type="button"
          onClick={() => startEditing("book")}
          className={`mt-3 md:mt-5 ${quietAction}`}
        >
          <PencilIcon size={14} />
          Edit book
        </button>
      ) : null}
    </>
  );

  const notes = (limit?: number, className?: string) => (
    <ReaderNotes
      notes={data.readerNotes}
      myNote={data.myNote}
      canNote={data.canNote}
      maxLength={data.noteMaxLength}
      friendIds={data.friendIds}
      readAt={data.readAt}
      limit={limit}
      className={className}
    />
  );
  // Others' notes go up top; with none, notes wait at the bottom
  const notesUp = data.readerNotes.some((note) => note.body && note.id !== data.myNote?.id);
  return (
    <>
      <main className="flex flex-col md:flex-row gap-6 md:gap-12 lg:gap-16 xl:gap-20 px-4 md:px-8 py-8 md:py-12 w-full">
        {/* The cover stays in view while the page scrolls, on screens tall
            enough to hold it with the lending form open below the header */}
        <section className="flex-shrink-0 md:w-[200px] lg:w-[240px] space-y-4 md:self-start md:[@media(min-height:45rem)]:sticky md:[@media(min-height:45rem)]:top-20">
          <div className="flex items-start gap-4">
            <BookCover
              src={data.book.cover}
              title={data.book.title}
              author={data.book.author}
              // Straight to the cover part of the form
              onAddCover={
                data.isOwner && !isEditing
                  ? () => startEditing("cover")
                  : undefined
              }
              // Saving a cover pasted from another site downloads it first,
              // which takes a few seconds
              fetching={Boolean(
                isSaving &&
                navigation.formData?.get("cover") !== data.book.cover,
              )}
            />
            {!isEditing ? (
              <div className="md:hidden min-w-0 flex-1 [overflow-wrap:anywhere]">
                {heading}
              </div>
            ) : null}
          </div>
          {/* Your own copy while it's out: who has it, taking you down to the
              loan in the lending history. On your shelf, Lend this book
              says enough. */}
          {data.isOwner && !isEditing && data.book.borrower ? (
            <a
              href="#lending"
              className="flex w-full items-center justify-center gap-1.5 rounded-md border border-stone-200 dark:border-stone-700 px-4 py-2 text-sm text-stone-600 dark:text-stone-300 hover:border-stone-400 dark:hover:border-stone-500 hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
            >
              <LentIcon
                size={14}
                className="text-stone-400 dark:text-stone-500"
              />
              Lent to {data.book.borrower.firstname}
            </a>
          ) : null}
          {/* Lent by email to someone who hasn't joined, or by name only */}
          {data.isOwner && !isEditing && data.book.borrower?.invitedAt ? (
            <p className="text-center text-xs text-stone-500 dark:text-stone-400">
              Not on Stacks yet. We emailed them.
            </p>
          ) : null}
          {data.isOwner && !isEditing && data.book.borrower?.nameOnly ? (
            <p className="text-center text-xs text-stone-500 dark:text-stone-400">
              Lent by name. Reminders come to you.
            </p>
          ) : null}
          {data.isOwner && !isEditing && !data.book.borrower ? (
            <div ref={actionRef}>
              <LendToFriend
                friends={[...(data.currentUser?.following ?? []), ...data.lentByName]}
                loanChoices={data.loanChoices}
                byEmail={
                  data.currentUser?.demoGroup
                    ? "off"
                    : data.currentUser?.emailVerifiedAt
                      ? "ok"
                      : "confirm-email"
                }
                open={lendOpen}
                onOpen={() => setLendOpen(true)}
                onClose={() => setLendOpen(false)}
              />
            </div>
          ) : null}
          {data.isOwner && !isEditing ? (
            <NotLendingNotice until={data.book.notLendingUntil} />
          ) : null}
          {/* Added by mistake: back to the list in one tap, for a copy
              that's never been lent, so no one's History loses it */}
          {data.book.userId === data.currentUser?.id && !isEditing && !data.book.borrower && data.lendingHistory.length === 0 ? (
            <Form method="post" className="text-center">
              <input type="hidden" name="intent" value="moveToWant" />
              <button
                type="submit"
                className="-my-2 py-2 text-xs text-stone-500 dark:text-stone-400 underline-offset-2 hover:underline hover:text-stone-800 dark:hover:text-stone-200"
              >
                Don&apos;t own it? Move to Want to read
              </button>
            </Form>
          ) : null}
          {showNotLending ? (
            <p className={`block text-center ${quietLabel}`}>
              {lendsAgainOn
                ? `Not lending until ${monthDay(lendsAgainOn)}`
                : "Not lending right now"}
            </p>
          ) : null}
          {canRequestBook ? (
            <div ref={actionRef}>
              <Form id="request-form" method="post" className="space-y-2">
                <input type="hidden" name="intent" value="request" />
                {/* One click to ask. A message is a tap away for anyone
                    with something to say (when, how long, where), and then
                    the button says who it goes to */}
                {writingNote && !requestSent ? (
                  <>
                    <label htmlFor="request-message" className="sr-only">
                      A message for {ownerName}
                    </label>
                    <textarea
                      id="request-message"
                      name="message"
                      // A couple of lines to start, growing with the note
                      // (up to a few lines, then it scrolls)
                      rows={2}
                      onInput={(event) => {
                        const box = event.currentTarget;
                        box.style.height = "auto";
                        box.style.height = `${box.scrollHeight + box.offsetHeight - box.clientHeight}px`;
                      }}
                      maxLength={REQUEST_NOTE_MAX}
                      // eslint-disable-next-line jsx-a11y/no-autofocus
                      autoFocus
                      placeholder={`Message to ${ownerName}`}
                      className="block max-h-40 w-full resize-none overflow-y-auto rounded-md border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 py-2 text-sm leading-relaxed text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none focus:border-stone-400 dark:focus:border-stone-500 focus:ring-2 focus:ring-stone-900/10 dark:focus:ring-white/10"
                    />
                  </>
                ) : null}
                <button
                  type="submit"
                  disabled={isSubmitting || requestSent}
                  className={`w-full ${
                    requestSent
                      ? quietLabel
                      : isSubmitting
                        ? `${primaryButton("lg")} opacity-60 cursor-wait`
                        : primaryButton("lg")
                  }`}
                >
                  {requestSent
                    ? "Request sent"
                    : isSubmitting
                      ? "Asking…"
                      : writingNote
                        ? `Send request to ${ownerName}`
                        : "Ask to borrow"}
                </button>
                {requestSent || isSubmitting ? null : (
                  <button
                    type="button"
                    onClick={() => setWritingNote(!writingNote)}
                    className="block w-full text-center text-sm text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200"
                  >
                    {writingNote ? "Cancel" : "Add a message"}
                  </button>
                )}
              </Form>
            </div>
          ) : null}
          {canWaitInLine && !isEditing ? (
            <WaitInLine position={data.linePosition} />
          ) : null}
          {/* Not their friend: borrowing is still what this page is for,
              so its button is here, just not yet usable, with the way to
              make it usable under it and why, last */}
          {needsFriendship && data.book.user ? (
            <div className={`${panel} space-y-2`}>
              <button
                type="button"
                disabled
                aria-describedby="borrow-needs-friend"
                className={`w-full ${primaryButton("lg")} cursor-not-allowed disabled:hover:bg-forest-600`}
              >
                Ask to borrow
              </button>
              <Form method="post">
                <input type="hidden" name="intent" value="friendRequest" />
                <button
                  type="submit"
                  disabled={isSendingFriendRequest || friendRequestSent}
                  className={`w-full ${
                    friendRequestSent
                      ? quietLabel
                      : isSendingFriendRequest
                        ? `${quietButton("lg")} opacity-60 cursor-wait`
                        : quietButton("lg")
                  }`}
                >
                  {friendRequestSent
                    ? "Friend request sent"
                    : isSendingFriendRequest
                      ? "Sending…"
                      : `Add ${data.book.user.firstname} as a friend`}
                </button>
              </Form>
              <p
                id="borrow-needs-friend"
                // One line under the buttons, for most names
                className="pt-1 text-center text-xs text-stone-500 dark:text-stone-400"
              >
                Only {data.book.user.firstname}&rsquo;s friends can borrow.
              </p>
            </div>
          ) : null}
          {/* Borrowing it: whose it is and when it's due, taking you down
              to the loan's card, where returning it and asking for longer
              have room */}
          {data.isBorrower && !isEditing ? (
            <a
              href="#lending"
              className="flex w-full items-center justify-center gap-1.5 rounded-md border border-stone-200 dark:border-stone-700 px-4 py-2 text-sm text-stone-600 dark:text-stone-300 hover:border-stone-400 dark:hover:border-stone-500 hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
            >
              <LentIcon
                size={14}
                className="text-stone-400 dark:text-stone-500"
              />
              {data.book.user
                ? `Borrowed from ${data.book.user.firstname}`
                : "Borrowed"}
              {data.book.dueDate ? ` · due ${monthDay(data.book.dueDate)}` : ""}
            </a>
          ) : null}
          {!isEditing ? <BookFacts data={data} /> : null}
        </section>
        <section className="relative flex-1 min-w-0">
          {isEditing ? (
            /* Edit Mode */
            <div>
              <h2 className="text-xl font-semibold text-stone-900 dark:text-stone-100 mb-6">
                Edit book
              </h2>
              <Form method="post" className="space-y-5">
                <input type="hidden" name="intent" value="edit" />
                <input type="hidden" name="was" value={shown} />

                <div>
                  <label htmlFor="title" className={labelClass}>
                    Title
                  </label>
                  <input
                    type="text"
                    id="title"
                    name="title"
                    defaultValue={data.book.title}
                    className={textField}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="author" className={labelClass}>
                    Author
                  </label>
                  <input
                    type="text"
                    id="author"
                    name="author"
                    defaultValue={data.book.author}
                    className={textField}
                    required
                  />
                </div>
                <div id="cover-picker" className="scroll-mt-24">
                  <p className={labelClass}>Cover</p>
                  <CoverPicker
                    bookId={data.book.id}
                    current={data.book.cover}
                    selected={cover}
                    onPick={setCover}
                  />
                  {/* For a cover found elsewhere. Open when its link was
                      turned down, so the reason shows by it */}
                  <details
                    open={Boolean(actionData?.coverError) || undefined}
                    className="mt-3 text-sm"
                  >
                    <summary className="cursor-pointer text-stone-600 hover:text-stone-900 dark:text-stone-300 dark:hover:text-stone-100">
                      Or paste a link to a cover
                    </summary>
                    <input
                      // Not a url field: a cover kept here is a path
                      // (/covers/…), which the browser would turn down,
                      // and Save would do nothing while this is closed
                      type="text"
                      inputMode="url"
                      autoCapitalize="off"
                      spellCheck={false}
                      id="cover"
                      name="cover"
                      aria-label="Cover image link"
                      value={cover}
                      onChange={(event) => setCover(event.target.value)}
                      placeholder="https://…"
                      className={`mt-2 ${textField}`}
                    />
                    <p className="mt-1.5 text-xs text-stone-500 dark:text-stone-400">
                      {/* The full list of sites is in the message if one is
                          turned down */}
                      An image link from Open Library, Amazon, Goodreads or
                      another book site, under 5 MB.
                    </p>
                    {actionData?.coverError ? (
                      <p
                        id="cover-error"
                        role="alert"
                        className="mt-1.5 text-sm text-danger-700 dark:text-danger-400"
                      >
                        {actionData.coverError}
                      </p>
                    ) : null}
                  </details>
                </div>

                {/* Rarely what's wrong, so they wait behind a tap */}
                <details
                  open={editing === "details" || undefined}
                  className="border-t border-stone-100 pt-5 dark:border-stone-800"
                >
                  <summary className="cursor-pointer text-sm font-medium text-stone-700 hover:text-stone-900 dark:text-stone-300 dark:hover:text-stone-100">
                    Description, year, pages and more
                  </summary>
                  <div className="mt-5 space-y-5">
                    <div>
                      <label htmlFor="body" className={labelClass}>
                        Description
                      </label>
                      <textarea
                        id="body"
                        name="body"
                        rows={5}
                        defaultValue={data.book.body}
                        className={`${textField} leading-relaxed`}
                      />
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-[1fr_1fr_2fr] gap-4">
                      <div>
                        <label htmlFor="datePublished" className={labelClass}>
                          Year
                        </label>
                        <input
                          type="text"
                          id="datePublished"
                          name="datePublished"
                          defaultValue={data.book.datePublished || ""}
                          placeholder="1984"
                          inputMode="numeric"
                          className={textField}
                        />
                      </div>
                      <div>
                        <label htmlFor="pageCount" className={labelClass}>
                          Pages
                        </label>
                        <input
                          // Not a number field: the browser would refuse
                          // a bad one while this is closed, and Save
                          // would do nothing
                          type="text"
                          inputMode="numeric"
                          id="pageCount"
                          name="pageCount"
                          defaultValue={data.book.pageCount || ""}
                          className={textField}
                        />
                      </div>
                      <div className="col-span-2 sm:col-span-1">
                        <label htmlFor="publisher" className={labelClass}>
                          Publisher
                        </label>
                        <input
                          type="text"
                          id="publisher"
                          name="publisher"
                          defaultValue={data.book.publisher || ""}
                          className={textField}
                        />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="subjects" className={labelClass}>
                        Subjects
                      </label>
                      <input
                        type="text"
                        id="subjects"
                        name="subjects"
                        defaultValue={data.book.subjects || ""}
                        placeholder="Fiction, Adventure, Classic"
                        className={textField}
                      />
                      <p className="mt-1.5 text-xs text-stone-500 dark:text-stone-400">
                        Separate with commas.
                      </p>
                    </div>
                  </div>
                </details>

                {actionData?.editError ? (
                  <p role="alert" className="text-sm text-danger-700 dark:text-danger-400">
                    {actionData.editError}
                  </p>
                ) : null}
                <div className="flex items-center gap-2 pt-2">
                  <button
                    type="submit"
                    disabled={isSaving}
                    className={`${primaryButton("lg")} ${isSaving ? "opacity-60 cursor-wait" : ""}`}
                  >
                    {/* One on top of the other, so the button keeps its size */}
                    <span className="grid justify-items-center">
                      <span className={`col-start-1 row-start-1 ${isSaving ? "invisible" : ""}`}>Save changes</span>
                      <span className={`col-start-1 row-start-1 ${isSaving ? "" : "invisible"}`}>Saving…</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing(null)}
                    className={quietButton("lg")}
                  >
                    Cancel
                  </button>
                </div>
              </Form>

              {/* Kept outside the edit form: forms can't nest */}
              <div className="mt-10 border-t border-stone-100 dark:border-stone-800 pt-6 space-y-5">
                <NotLendingSetting until={data.book.notLendingUntil} />

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-sm">
                    <p className="font-medium text-stone-800 dark:text-stone-200">
                      Fill in missing details
                    </p>
                    <p className="text-stone-500 dark:text-stone-400">
                      Looks up the cover, year, pages, publisher, subjects and
                      description. What you&rsquo;ve already filled in stays.
                    </p>
                    {/* Where the details come from, for the admin only */}
                    {user?.isAdmin && data.book.openLibraryKey ? (
                      <p className="mt-1 flex flex-wrap gap-x-3 text-stone-500 dark:text-stone-400">
                        <a
                          href={`https://openlibrary.org${data.book.openLibraryKey}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline underline-offset-2 hover:text-stone-800 dark:hover:text-stone-200"
                        >
                          View on Open Library
                        </a>
                        <FixInCatalog workKey={data.book.openLibraryKey} />
                      </p>
                    ) : null}
                    {refreshResult ? (
                      <p className="mt-1 text-stone-800 dark:text-stone-200">
                        {refreshResult.message}
                      </p>
                    ) : null}
                  </div>
                  <Form method="post" className="flex-shrink-0">
                    <input type="hidden" name="intent" value="refresh" />
                    <button
                      type="submit"
                      disabled={isRefreshing}
                      className={`${quietButton("lg")} ${isRefreshing ? "opacity-60 cursor-wait" : ""}`}
                    >
                      {isRefreshing ? "Looking…" : "Look up"}
                    </button>
                  </Form>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-sm">
                    <p className="font-medium text-stone-800 dark:text-stone-200">
                      Delete this book
                    </p>
                    <p className="text-stone-500 dark:text-stone-400">
                      Removes it from your shelf for good.
                    </p>
                  </div>
                  <Form
                    method="post"
                    className="flex-shrink-0"
                    onSubmit={(event) => {
                      const { title, borrower } = data.book;
                      // Lent out, it goes from the borrower's side too
                      if (
                        !confirm(
                          borrower
                            ? `Delete ${title} from your shelf? ${borrower.firstname} still has it, and you'll lose track of the loan.`
                            : `Delete ${title} from your shelf?`,
                        )
                      ) {
                        event.preventDefault();
                      }
                    }}
                  >
                    <input type="hidden" name="intent" value="delete" />
                    <button
                      type="submit"
                      className={`${quietButton("lg")} text-danger-700 hover:bg-danger-600 hover:text-white hover:border-danger-600 dark:text-danger-400 dark:hover:bg-danger-600 dark:hover:text-white`}
                    >
                      Delete
                    </button>
                  </Form>
                </div>
              </div>
            </div>
          ) : (
            /* View Mode */
            <>
              <div className="hidden md:block">{heading}</div>
              {data.betterTitle ? (
                <TitleSuggestion title={data.betterTitle} />
              ) : null}
              {data.addYours && data.book.user ? (
                <AddYours name={data.book.user.firstname} />
              ) : null}
            </>
          )}

          {/* The description and the author arrive as one: while Open
              Library is asked, both wait as
              placeholders (even a description we already have), so the
              page fills in once instead of piece by piece */}
          {lookingUp ? (
            <div>
              <p role="status" className="sr-only">
                Looking up more about this book…
              </p>
              <Placeholder lines={4} className="mt-8 max-w-150" />
              <Placeholder lines={3} className="mt-8 max-w-150" />
            </div>
          ) : null}

          {!isEditing && !lookingUp ? (
            <div
              className={
                waitedForDetails || justSaved ? "motion-safe:animate-fade-in" : undefined
              }
            >
              <div className="mt-8">
                {/* Unlabeled, like a jacket's blurb; About the author keeps
                    its label. Its first lines, the rest a tap away */}
                <h2 className="sr-only">About this book</h2>
                {data.book.body ? (
                  <ClampedText id="description" text={stripMarkdown(data.book.body)} className="text-[17px] md:text-lg" />
                ) : (
                  <p className="whitespace-pre-wrap text-stone-700 dark:text-stone-300 leading-relaxed max-w-150">
                    {data.isOwner ? (
                      <>
                        No description yet.{" "}
                        <button
                          type="button"
                          onClick={() => startEditing("details")}
                          className={gapLink}
                        >
                          Add one
                        </button>
                        , or refresh from Open Library.
                      </>
                    ) : (
                      "No description yet."
                  )}
                </p>
                )}
              </div>

              {/* What it's about, with the description */}
              <SubjectTags subjects={subjects} title={data.book.title} className="mt-6" />

              {/* Then what only this copy has: where it's been, and what
                  its readers thought */}
              <LendingSummary data={data} />
              {notesUp ? notes(2, "my-12 max-w-150") : null}

              {/* Only with something to say: a heading over a bare link
                  read like something broke */}
              {data.author?.bio ? (
                <AboutAuthor author={data.author} />
              ) : null}
            </div>
          ) : null}

          {!isEditing && !notesUp ? notes() : null}

          {!isEditing ? (
            <div id="lending" className="mt-10 max-w-150">
              <LendingHistory data={data} />
            </div>
          ) : null}

          {/* Rarely needed, so it waits at the very bottom: this book's place
              on your public shelf */}
          {!isEditing && data.page ? (
            <div className="mt-12 flex max-w-150 flex-wrap items-center gap-2">
              <PinToggle page={data.page} />
              <HideToggle page={data.page} />
            </div>
          ) : null}
        </section>
      </main>

      {/* On phones, the main action follows you down the page */}
      {data.isOwner && !isEditing && !data.book.borrower ? (
        <ActionBar
          target={actionRef}
          label="Lend this book"
          className={quietButton("lg")}
          onClick={() => setLendOpen(true)}
        />
      ) : canRequestBook && !requestSent ? (
        <ActionBar
          target={actionRef}
          label="Ask to borrow"
          className={primaryButton("lg")}
          // Sends it, like the button it stands in for
          form="request-form"
        />
      ) : null}
    </>
  );
}

export function ErrorBoundary() {
  return <ErrorPage what="book" />;
}

import { useState } from "react";
import { Form, Link, useActionData, useFetcher, useNavigation } from "react-router";

import Avatar from "~/components/avatar";
import PersonLink from "~/components/person-link";
import { dueToneText, primaryButton, quietButton, sectionHeading } from "~/components/ui";
import { useDates } from "~/components/use-time-zone";
import { isNotLending, lendingAgainOn, NOT_LENDING_CHOICES, REQUEST_NOTE_MAX } from "~/lending";

import { gapLink, quietLabel } from "./styles";
import type { BookData } from "./types";

// For a friend's book that's out on loan: join the line for it, or see
// your place in it
export function WaitInLine({ position }: { position: number | null }) {
  const navigation = useNavigation();
  const pending = navigation.formData?.get("intent");

  if (position === null) {
    return (
      <Form method="post">
        <input type="hidden" name="intent" value="placeHold" />
        <button
          type="submit"
          disabled={pending === "placeHold"}
          className={`w-full ${primaryButton("lg")} ${pending === "placeHold" ? "opacity-60 cursor-wait" : ""}`}
        >
          {pending === "placeHold" ? "Joining…" : "Get in line"}
        </button>
        <p className="mt-1.5 text-xs text-stone-500 dark:text-stone-400">
          When it comes back, we&apos;ll ask for it for you.
        </p>
      </Form>
    );
  }

  return (
    <div>
      <p className="w-full cursor-default rounded-md border border-stone-200 dark:border-stone-700 px-4 py-2 text-center text-sm text-stone-600 dark:text-stone-300">
        {position === 1 ? "You're next in line" : `You're #${position} in line`}
      </p>
      <Form method="post" className="mt-1.5 text-center">
        <input type="hidden" name="intent" value="leaveHold" />
        <button
          type="submit"
          className="text-xs text-stone-500 dark:text-stone-400 underline underline-offset-2 decoration-stone-300 dark:decoration-stone-600 hover:text-stone-800 dark:hover:text-stone-200"
        >
          Leave the line
        </button>
      </Form>
    </div>
  );
}

// Lend your book to a friend directly, without waiting for them to ask
// The owner can stop lending a copy for a while, or until they say:
// friends see it isn't lending, and can't ask for it or wait for it
// Whether the owner is lending this one, as it will be while a change
// saves. Both the notice on the page and the setting under Edit details
// share one fetcher, so either shows the other's change at once.
export function useNotLending(until: string | Date | null) {
  const fetcher = useFetcher({ key: "not-lending" });
  const pending = fetcher.formData?.get("intent");
  const off =
    pending === "stopLending"
      ? true
      : pending === "resumeLending"
        ? false
        : isNotLending(until);
  const againOn = pending ? null : lendingAgainOn(until);
  return { fetcher, off, againOn };
}

// On the page itself, only while it's off: easy to forget otherwise
export function NotLendingNotice({ until }: { until: string | Date | null }) {
  const { monthDay } = useDates();
  const { fetcher, off, againOn } = useNotLending(until);
  if (!off) return null;
  return (
    <fetcher.Form
      method="post"
      className="rounded-md border border-stone-200 dark:border-stone-700 px-3 py-2.5 text-sm"
    >
      <input type="hidden" name="intent" value="resumeLending" />
      <p className="font-medium text-stone-800 dark:text-stone-200">
        Not lending
      </p>
      <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">
        {againOn
          ? `Friends can ask for it again on ${monthDay(againOn)}.`
          : "Friends can't ask for it until you lend it again."}{" "}
        <button type="submit" className={gapLink}>
          Lend it again
        </button>
      </p>
    </fetcher.Form>
  );
}

// Under Edit details, beside Refresh and Delete: rarely needed
export function NotLendingSetting({ until }: { until: string | Date | null }) {
  const { monthDay } = useDates();
  const { fetcher, off, againOn } = useNotLending(until);
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="text-sm">
        <p className="font-medium text-stone-800 dark:text-stone-200">
          {off ? "Not lending" : "Not lending this one for now?"}
        </p>
        <p className="text-stone-500 dark:text-stone-400">
          {off
            ? againOn
              ? `Friends can ask for it again on ${monthDay(againOn)}.`
              : "Friends can't ask for it until you lend it again."
            : "Friends still see it, but can't ask for it or get in line."}
        </p>
      </div>
      {off ? (
        <fetcher.Form method="post" className="flex-shrink-0">
          <input type="hidden" name="intent" value="resumeLending" />
          <button type="submit" className={quietButton("lg")}>
            Lend it again
          </button>
        </fetcher.Form>
      ) : (
        <fetcher.Form method="post" className="flex flex-shrink-0 gap-2">
          <input type="hidden" name="intent" value="stopLending" />
          <label className="sr-only" htmlFor="not-lending-for">
            For how long
          </label>
          <select
            id="not-lending-for"
            name="for"
            defaultValue="forever"
            className="h-9 min-w-0 flex-1 rounded-md border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-2 text-sm text-stone-800 dark:text-stone-200 focus:outline-none focus:border-stone-400 focus:ring-2 focus:ring-stone-900/10 sm:flex-none"
          >
            {NOT_LENDING_CHOICES.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
          <button type="submit" className={quietButton("lg")}>
            Stop lending
          </button>
        </fetcher.Form>
      )}
    </div>
  );
}

export function LendToFriend({
  friends,
  loanChoices,
  byEmail,
  open,
  onOpen,
  onClose,
}: {
  friends: { id: string; firstname: string; surname: string }[];
  loanChoices: { weeks: readonly number[]; defaultWeeks: number };
  // Telling someone not on Stacks by email: open, waiting on a confirmed
  // email, or not in the demo. Lending to them by name is always open.
  byEmail: "ok" | "confirm-email" | "off";
  // Kept by the page, so the bar on phones can open it too
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const navigation = useNavigation();
  const actionData = useActionData<{ lendError?: string }>();
  const lending = navigation.formData?.get("intent") === "lendTo";
  const sorted = [...friends].sort((a, b) =>
    `${a.firstname} ${a.surname}`.localeCompare(`${b.firstname} ${b.surname}`),
  );
  // With no friends yet, someone new is the only choice
  const [choice, setChoice] = useState(sorted.length === 0 ? "new" : "");
  const field =
    "h-9 w-full rounded-md border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-2 text-sm text-stone-800 dark:text-stone-200 focus:outline-none focus:border-stone-400 focus:ring-2 focus:ring-stone-900/10";
  const label = "block text-xs font-medium text-stone-500 dark:text-stone-400";
  const someoneNew = choice === "new";

  if (!open) {
    return (
      <button
        type="button"
        onClick={onOpen}
        className={`w-full ${quietButton("lg")}`}
      >
        Lend this book
      </button>
    );
  }

  return (
    <Form method="post" className="space-y-2">
      <input type="hidden" name="intent" value="lendTo" />
      {sorted.length > 0 ? (
        <label className={label}>
          Lend to
          <select
            name="friendId"
            required
            className={`mt-1 ${field}`}
            value={choice}
            onChange={(event) => setChoice(event.target.value)}
          >
            <option value="" disabled>
              Choose someone
            </option>
            {sorted.map((friend) => (
              <option key={friend.id} value={friend.id}>
                {friend.firstname} {friend.surname}
              </option>
            ))}
            <option value="new">Someone else…</option>
          </select>
        </label>
      ) : (
        <input type="hidden" name="friendId" value="new" />
      )}
      {someoneNew ? (
        <>
          <label className={label}>
            Their name
            <input
              name="name"
              required
              autoComplete="off"
              className={`mt-1 ${field}`}
            />
          </label>
          {byEmail === "off" ? null : (
            <label className={label}>
              Their email <span className="font-normal">(optional)</span>
              <input
                name="email"
                type="email"
                autoComplete="off"
                className={`mt-1 ${field}`}
              />
            </label>
          )}
          <p className="text-xs text-stone-500 dark:text-stone-400">
            {byEmail === "off"
              ? "Reminders come to you."
              : "With an email, they get a link to the loan. Without one, reminders come to you."}
            {byEmail === "confirm-email" ? (
              <>
                {" "}
                To email them,{" "}
                <Link
                  to="/account#emails"
                  className="text-stone-800 dark:text-stone-200 underline underline-offset-2"
                >
                  confirm your email
                </Link>{" "}
                first.
              </>
            ) : null}
          </p>
        </>
      ) : null}
      <label className={label}>
        For
        <select
          name="weeks"
          defaultValue={loanChoices.defaultWeeks}
          className={`mt-1 ${field}`}
        >
          {loanChoices.weeks.map((weeks) => (
            <option key={weeks} value={weeks}>
              {weeks} {weeks === 1 ? "week" : "weeks"}
            </option>
          ))}
        </select>
      </label>
      {actionData?.lendError ? (
        <p role="alert" className="text-sm text-danger-700 dark:text-danger-400">
          {actionData.lendError}
        </p>
      ) : null}
      <div className="flex gap-2 pt-1">
        <button
          type="submit"
          disabled={lending}
          className={`flex-1 ${primaryButton("lg")} ${lending ? "opacity-60 cursor-wait" : ""} disabled:opacity-60`}
        >
          {lending ? "Lending…" : "Lend it"}
        </button>
        <button
          type="button"
          onClick={onClose}
          className={quietButton("lg")}
        >
          Cancel
        </button>
      </div>
      {sorted.length === 0 ? (
        <p className="text-xs text-stone-500 dark:text-stone-400">
          Or{" "}
          <Link to="/friends/add" className="underline underline-offset-2">
            find friends on Stacks
          </Link>{" "}
          to lend to them in one tap.
        </p>
      ) : null}
      {/* The same loans, quicker one after another */}
      <p className="text-xs text-stone-500 dark:text-stone-400">
        Lending lots of books, like a classroom?{" "}
        <Link
          to="/checkout"
          className="text-stone-800 dark:text-stone-200 underline underline-offset-2"
        >
          Use the check-out desk
        </Link>
        .
      </p>
    </Form>
  );
}

// "2 days", "3 weeks": how long someone's been in line
export function waitedFor(since: string | Date) {
  const days = Math.floor(
    (Date.now() - new Date(since).getTime()) / 86_400_000,
  );
  if (days < 1) return "today";
  if (days < 14) return `${days} ${days === 1 ? "day" : "days"}`;
  return `${Math.floor(days / 7)} weeks`;
}

// Who's waiting for this copy, in order, for the owner and the borrower
export function WaitingLine({ data }: { data: BookData }) {
  const { waiting, book } = data;
  const next = waiting[0];
  return (
    <section
      aria-label="Waiting in line"
      className="rounded-lg border border-stone-200 dark:border-stone-800 text-sm"
    >
      <p className="flex items-baseline justify-between border-b border-stone-100 dark:border-stone-800 px-3 py-2 font-medium text-stone-700 dark:text-stone-300">
        In line for it
        <span className="font-normal text-stone-500 dark:text-stone-400">
          {waiting.length}
        </span>
      </p>
      <ol className="space-y-2 px-3 py-2.5">
        {waiting.map((person, index) => (
          <li key={person.id} className="flex items-center gap-2.5">
            <span className="w-4 flex-shrink-0 text-center text-xs tabular-nums text-stone-500 dark:text-stone-400">
              {index + 1}
            </span>
            <Avatar
              firstname={person.firstname}
              surname={person.surname}
              icon={person.profileEmoji}
              size="xs"
            />
            <span className="min-w-0 flex-1 truncate text-stone-800 dark:text-stone-200">
              <PersonLink
                id={person.id}
                name={person.firstname}
                friendIds={data.friendIds}
              />
            </span>
            <span className="flex-shrink-0 text-xs text-stone-500 dark:text-stone-400">
              {waitedFor(person.since)}
            </span>
          </li>
        ))}
      </ol>
      <p className="border-t border-stone-100 dark:border-stone-800 px-3 py-2 text-xs text-stone-500 dark:text-stone-400">
        {data.isBorrower
          ? `${next.firstname} is next after you.`
          : book.borrower
            ? `When it's back, ${next.firstname} is next.`
            : `${next.firstname} is next.`}
      </p>
    </section>
  );
}

// The loan that's out right now, as the top entry of your copy's lending
// history: who, until when, and what you can do about it, each choice
// under a line saying what it's for
// The parts both sides of a loan's card share: its quiet labels, the week
// buttons, and the lines between its rows
const cardLabel = "text-sm text-stone-500 dark:text-stone-400";
const weekButton =
  "rounded-md border border-stone-200 dark:border-stone-700 px-2 py-1.5 text-sm text-stone-700 dark:text-stone-200 hover:border-stone-400 dark:hover:border-stone-500 transition-colors";
const divider = "border-t border-stone-100 dark:border-stone-800";

// When the copy that's out is due, as a chip: "Due in 6 weeks", in the
// warn or danger color once it's close or late
function useLoanStatus(data: BookData) {
  const { daysUntil, dueTone } = useDates();
  const due = data.book.dueDate ? new Date(data.book.dueDate) : null;
  // By calendar day, as everywhere else that says when a loan is due
  const daysLeft = due ? daysUntil(due) : null;
  const tone = due ? dueTone(due) : null;
  const overdue = tone === "late";
  const status =
    daysLeft === null
      ? null
      : overdue
        ? `${-daysLeft} ${daysLeft === -1 ? "day" : "days"} late`
        : daysLeft === 0
          ? "Due today"
          : daysLeft === 1
            ? "Due tomorrow"
            : daysLeft < 14
              ? `Due in ${daysLeft} days`
              : `Due in ${Math.round(daysLeft / 7)} weeks`;
  const chip = `flex-shrink-0 rounded-full px-2.5 py-0.5 text-xs ${
    tone === "late"
      ? `bg-danger-50 font-semibold dark:bg-danger-950 ${dueToneText.late}`
      : tone === "soon"
        ? `bg-warn-50 font-medium dark:bg-warn-950 ${dueToneText.soon}`
        : "bg-stone-100 text-stone-500 dark:bg-stone-800 dark:text-stone-400"
  }`;
  return { due, overdue, status, chip };
}

// A loan card's top: who, since when, due when, and the chip
function LoanCardHead({
  data,
  avatar,
  who,
}: {
  data: BookData;
  avatar: React.ReactNode;
  who: React.ReactNode;
}) {
  const { monthDay } = useDates();
  const { due, status, chip } = useLoanStatus(data);
  return (
    <div className="flex items-start gap-3 p-4 sm:items-center">
      {avatar}
      <div className="min-w-0 flex-1">
        <p className="text-base text-stone-900 dark:text-stone-100">{who}</p>
        <p className="text-stone-500 dark:text-stone-400">
          {[
            data.book.borrowedAt
              ? `Since ${monthDay(data.book.borrowedAt)}`
              : null,
            due ? `due ${monthDay(due)}` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {/* On phones the status goes under the dates, leaving the name room */}
        {status ? (
          <span className={`mt-2 inline-flex sm:hidden ${chip}`}>{status}</span>
        ) : null}
      </div>
      {status ? (
        <span className={`hidden sm:inline-flex ${chip}`}>{status}</span>
      ) : null}
    </div>
  );
}

export function LoanCard({ data }: { data: BookData }) {
  const { monthDay } = useDates();
  const { due, overdue } = useLoanStatus(data);
  const reminder = useFetcher<{ reminderSent?: boolean }>();
  const extend = useFetcher<{ loanExtended?: boolean }>();
  const returned = useFetcher();
  const borrower = data.book.borrower;
  if (!borrower) return null;

  const reminderSent = reminder.data?.reminderSent === true;
  const sendingReminder = reminder.state !== "idle";
  // The answer comes back too fast to show "Extending…" without a flicker;
  // the new due date, said once it's in, is the better sign. It stays put
  // through later clicks, in a line that holds its room from the start.
  const extended = extend.data?.loanExtended === true;
  const name = borrower.firstname;

  return (
    <div
      className={`rounded-xl border border-stone-200 dark:border-stone-800 text-sm transition-opacity ${
        returned.state !== "idle" ? "opacity-50" : ""
      }`}
    >
      <LoanCardHead
        data={data}
        avatar={
          <Avatar
            firstname={borrower.firstname}
            surname={borrower.surname}
            icon={borrower.profileEmoji}
          />
        }
        who={
          <>
            <span className="font-semibold">
              <PersonLink
                id={borrower.id}
                name={`${borrower.firstname} ${borrower.surname}`}
                friendIds={data.friendIds}
              />
            </span>{" "}
            has your copy
          </>
        }
      />

      {/* Two unrelated choices side by side, so a line between them */}
      <div
        className={`grid gap-5 p-4 sm:grid-cols-2 sm:gap-0 sm:divide-x sm:divide-stone-100 sm:dark:divide-stone-800 ${divider}`}
      >
        <div className="sm:pr-5">
          <p className={cardLabel}>
            {data.extensionAsked && !extended
              ? `${name} asked for ${data.extensionAsked.weeks} more ${data.extensionAsked.weeks === 1 ? "week" : "weeks"}`
              : `Give ${name} more time`}
          </p>
          {data.extensionAsked?.note && !extended ? (
            <p className="mt-1 italic text-stone-600 dark:text-stone-300">
              “{data.extensionAsked.note}”
            </p>
          ) : null}
          <extend.Form method="post" className="mt-2 flex gap-1.5">
            <input type="hidden" name="intent" value="extendLoan" />
            {data.extendWeeks.map((weeks) => (
              <button
                key={weeks}
                type="submit"
                name="weeks"
                value={weeks}
                disabled={extend.state !== "idle"}
                className={`flex-1 whitespace-nowrap ${weekButton} disabled:opacity-60`}
              >
                +{weeks} {weeks === 1 ? "week" : "weeks"}
              </button>
            ))}
          </extend.Form>
          <p
            role="status"
            className="mt-2 min-h-4 text-xs text-stone-500 dark:text-stone-400"
          >
            {extended && due
              ? `Now due ${monthDay(due)}.${borrower.nameOnly ? "" : ` ${name} has been told.`}`
              : ""}
          </p>
        </div>
        {/* Someone lent to by name can't be reached here; their reminders
            come to the owner instead */}
        {borrower.nameOnly ? (
          <EmailBorrower name={name} />
        ) : (
          <div className="sm:pl-5">
            <p className={cardLabel}>
              {overdue
                ? `Ask ${name} to bring it back`
                : `Remind ${name} it's due`}
            </p>
            <reminder.Form method="post" className="mt-2">
              <input type="hidden" name="intent" value="sendReminder" />
              <button
                type="submit"
                disabled={sendingReminder || reminderSent}
                // The one thing to do on a loan, so it's the green button
                className={`w-full ${reminderSent ? quietLabel : primaryButton("lg")} py-1.5 disabled:cursor-default`}
              >
                {reminderSent
                  ? "Reminder sent"
                  : sendingReminder
                    ? "Sending…"
                    : "Send a reminder"}
              </button>
            </reminder.Form>
          </div>
        )}
      </div>

      <div
        className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 ${divider}`}
      >
        <p className="text-stone-500 dark:text-stone-400">
          Got it back in person?
        </p>
        <returned.Form
          method="post"
          onSubmit={(event) => {
            if (!confirm(`Mark ${data.book.title} as returned?`))
              event.preventDefault();
          }}
        >
          <input type="hidden" name="intent" value="markReturned" />
          <button
            type="submit"
            className="text-stone-700 dark:text-stone-200 underline underline-offset-2 decoration-stone-300 dark:decoration-stone-600 hover:decoration-stone-500"
          >
            Mark as returned
          </button>
        </returned.Form>
      </div>
    </div>
  );
}

// The borrower's side of the same card: whose copy, when it's due, and
// what they can do about it: ask for longer, give it back, or hand it to
// whoever's next
export function BorrowerLoanCard({ data }: { data: BookData }) {
  const navigation = useNavigation();
  const friendship = useFetcher<{ friendRequestSent?: boolean }>();
  const owner = data.book.user;
  if (!owner) return null;
  const name = owner.firstname;
  const fullName = `${owner.firstname} ${owner.surname}`;
  const returning =
    navigation.state !== "idle" &&
    navigation.formData?.get("intent") === "return";
  const passingOn =
    navigation.state !== "idle" &&
    navigation.formData?.get("intent") === "passOn";
  const next =
    data.waiting.length > 0 && !isNotLending(data.book.notLendingUntil)
      ? data.waiting[0]
      : null;
  const requestSent = friendship.data?.friendRequestSent === true;

  return (
    <div
      className={`rounded-xl border border-stone-200 dark:border-stone-800 text-sm transition-opacity ${
        returning || passingOn ? "opacity-50" : ""
      }`}
    >
      <LoanCardHead
        data={data}
        avatar={<Avatar firstname={owner.firstname} surname={owner.surname} icon={owner.profileEmoji} />}
        who={
          <>
            You have{" "}
            <span className="font-semibold">
              {data.isFriend ? (
                <Link
                  to={`/friend/${owner.id}`}
                  className="underline-offset-2 decoration-stone-300 dark:decoration-stone-600 hover:underline"
                >
                  {fullName}
                </Link>
              ) : (
                fullName
              )}
              &rsquo;s
            </span>{" "}
            copy
          </>
        }
      />

      {/* What the lender said when they agreed: where, when */}
      {data.loanReply?.message ? (
        <figure className={`px-4 py-3 ${divider}`}>
          <blockquote className="italic text-stone-700 dark:text-stone-200">
            “{data.loanReply.message}”
          </blockquote>
          <figcaption className="mt-1 text-xs text-stone-500 dark:text-stone-400">
            {data.loanReply.senderName.split(" ")[0]}, when they said yes
          </figcaption>
        </figure>
      ) : null}

      <div
        className={`grid gap-5 p-4 sm:grid-cols-2 sm:gap-0 sm:divide-x sm:divide-stone-100 sm:dark:divide-stone-800 ${divider}`}
      >
        <div className="sm:pr-5">
          <AskForTime data={data} />
        </div>
        <div className="sm:pl-5">
          <p className={cardLabel}>Done with it?</p>
          <Form method="post" className="mt-2">
            <input type="hidden" name="intent" value="return" />
            <button
              type="submit"
              disabled={returning}
              className={`w-full ${primaryButton("lg")} py-1.5 disabled:opacity-60`}
            >
              {returning ? "Returning…" : `Return to ${name}`}
            </button>
          </Form>
          <p className="mt-2 text-xs text-stone-500 dark:text-stone-400">
            Once it&apos;s back in {name}&apos;s hands.
          </p>
        </div>
      </div>

      {/* Someone's waiting: hand it straight on, as a book club does */}
      {next ? (
        <Form
          method="post"
          className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 ${divider}`}
        >
          <input type="hidden" name="intent" value="passOn" />
          <p className="min-w-0 flex-1 text-stone-500 dark:text-stone-400">
            {next.firstname} is next in line. Hand it over and it&apos;s
            theirs for {data.loanChoices.defaultWeeks} weeks; {name} hears
            where it went.
          </p>
          <button
            type="submit"
            disabled={passingOn}
            className="text-stone-700 dark:text-stone-200 underline underline-offset-2 decoration-stone-300 dark:decoration-stone-600 hover:decoration-stone-500"
          >
            Pass it to {next.firstname}
          </button>
        </Form>
      ) : null}

      {/* Lent by email to someone who isn't their friend here yet */}
      {!data.isFriend ? (
        <div
          className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 ${divider}`}
        >
          <p className="text-stone-500 dark:text-stone-400">
            {requestSent
              ? `${name} will see your friend request.`
              : `Not friends with ${name} on Stacks yet.`}
          </p>
          {requestSent ? null : (
            <friendship.Form method="post">
              <input type="hidden" name="intent" value="friendRequest" />
              <button
                type="submit"
                disabled={friendship.state !== "idle"}
                className="text-stone-700 dark:text-stone-200 underline underline-offset-2 decoration-stone-300 dark:decoration-stone-600 hover:decoration-stone-500"
              >
                {friendship.state !== "idle" ? "Sending…" : `Add ${name} as a friend`}
              </button>
            </friendship.Form>
          )}
        </div>
      ) : null}
    </div>
  );
}

// When the copy that's out is due back. The owner and the borrower are
// told if it's late; anyone else just sees that someone has it.
export function CurrentLoan({ data }: { data: BookData }) {
  const { dueTone, monthDay } = useDates();
  const due = data.book.dueDate;
  if (!due) return <>has it now</>;
  const tone = dueTone(due);
  const late = tone === "late";
  if (data.isOwner || data.isBorrower) {
    if (late) {
      return (
        <span className={`font-semibold ${dueToneText.late}`}>
          overdue since {monthDay(due)}
        </span>
      );
    }
    return tone === "soon" ? (
      <span className={`font-medium ${dueToneText.soon}`}>
        due {monthDay(due)}
      </span>
    ) : (
      <>due {monthDay(due)}</>
    );
  }
  return late ? <>has it now</> : <>due back {monthDay(due)}</>;
}

// For the owner, on the latest return: it was marked returned (by them or
// the borrower) but never actually came back, so the loan carries on
export function NotBack({ title, name }: { title: string; name: string }) {
  const undo = useFetcher();
  return (
    <undo.Form
      method="post"
      className="inline"
      onSubmit={(event) => {
        if (
          !confirm(
            `${title} isn't back yet? It goes back on ${name}'s loans, due when it was.`,
          )
        )
          event.preventDefault();
      }}
    >
      <input type="hidden" name="intent" value="undoReturn" />
      <button
        type="submit"
        disabled={undo.state !== "idle"}
        className="underline underline-offset-2 decoration-stone-300 dark:decoration-stone-600 hover:text-stone-800 dark:hover:text-stone-200 hover:decoration-stone-500 disabled:opacity-60"
      >
        Not back yet?
      </button>
    </undo.Form>
  );
}

// Everyone who has had this copy, newest first, down to the day it
// joined the owner's shelf
// The copy's story in a line, up near the top: whose hands it's been
// through, with their faces, and the way down to the full history
export function LendingSummary({ data }: { data: BookData }) {
  const seen = new Set<string>();
  // Newest first, each person once
  const people = data.lendingHistory.filter((entry) => {
    if (seen.has(entry.borrower.id)) return false;
    seen.add(entry.borrower.id);
    return true;
  });
  if (people.length === 0) return null;
  const names = people.map((entry) => (entry.isCurrentUser ? "you" : entry.borrower.firstname));
  const named =
    names.length <= 3
      ? names.length === 1
        ? names[0]
        : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
      : `${names.slice(0, 2).join(", ")} and ${names.length - 2} others`;
  const count = data.book.lendCount;
  return (
    <a
      href="#lending"
      className="group mt-8 flex max-w-150 items-center gap-3 text-sm text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white transition-colors"
    >
      <span className="flex -space-x-2">
        {people.slice(0, 4).map((entry) => {
          const person = entry.isCurrentUser && data.currentUser ? data.currentUser : entry.borrower;
          return (
            // A solid disc under each tinted face, so the one behind
            // doesn't show through where they overlap
            <span key={entry.id} className="rounded-full bg-white dark:bg-stone-950 ring-2 ring-white dark:ring-stone-950">
              <Avatar
                firstname={person.firstname}
                surname={person.surname}
                icon={person.profileEmoji}
                size="sm"
              />
            </span>
          );
        })}
      </span>
      <span className="min-w-0">
        Lent {count === 1 ? "once" : count === 2 ? "twice" : `${count} times`}, to {named}
      </span>
      <span
        aria-hidden="true"
        className="text-stone-400 dark:text-stone-500 transition-transform group-hover:translate-x-0.5"
      >
        ↓
      </span>
    </a>
  );
}

export function LendingHistory({ data }: { data: BookData }) {
  const { monthDay } = useDates();
  const {
    book,
    currentUser,
    lendingHistory: entries,
    isOwner,
    isFriend,
  } = data;
  const owner = book.user;
  const ownerPerson = book.userId === currentUser?.id ? currentUser : owner;
  const lendCount = book.lendCount;
  const ownerLink = (text: string) =>
    isFriend && owner ? (
      <Link
        to={`/friend/${owner.id}`}
        className="underline-offset-2 decoration-stone-300 dark:decoration-stone-600 hover:underline"
      >
        {text}
      </Link>
    ) : owner?.shareToken ? (
      <Link
        to={`/share/${owner.shareToken}`}
        className="underline-offset-2 decoration-stone-300 dark:decoration-stone-600 hover:underline"
      >
        {text}
      </Link>
    ) : (
      text
    );
  return (
    <div>
      <h2 className={`${sectionHeading} mb-2`}>
        Lending history
        <span className="ml-2 text-sm font-normal text-stone-500 dark:text-stone-400">
          {lendCount === 0
            ? "not lent yet"
            : `lent ${lendCount === 1 ? "once" : lendCount === 2 ? "twice" : `${lendCount} times`}`}
        </span>
      </h2>
      <ul className="space-y-3">
        {entries.map((entry) => {
          if (
            !entry.returnedAt &&
            isOwner &&
            book.borrower?.id === entry.borrower.id
          ) {
            return (
              <li key={entry.id}>
                <LoanCard data={data} />
              </li>
            );
          }
          if (
            !entry.returnedAt &&
            data.isBorrower &&
            book.borrower?.id === entry.borrower.id
          ) {
            return (
              <li key={entry.id}>
                <BorrowerLoanCard data={data} />
              </li>
            );
          }
          const person =
            entry.isCurrentUser && currentUser ? currentUser : entry.borrower;
          const name = `${entry.borrower.firstname} ${entry.borrower.surname}`;
          return (
            <li
              key={entry.id}
              className="flex items-center gap-3 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-950 px-4 py-3"
            >
              <Avatar
                firstname={person.firstname}
                surname={person.surname}
                icon={person.profileEmoji}
                size="md"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-stone-900 dark:text-stone-100">
                  {entry.isCurrentUser ? (
                    "You"
                  ) : entry.isFriend ? (
                    <Link
                      to={`/friend/${entry.borrower.id}`}
                      className="underline-offset-2 decoration-stone-300 dark:decoration-stone-600 hover:underline"
                    >
                      {name}
                    </Link>
                  ) : entry.borrower.shareToken ? (
                    <Link
                      to={`/share/${entry.borrower.shareToken}`}
                      className="underline-offset-2 decoration-stone-300 dark:decoration-stone-600 hover:underline"
                    >
                      {name}
                    </Link>
                  ) : (
                    name
                  )}
                </p>
                {/* A div, not a paragraph: it can hold Not back yet's form */}
                <div className="text-sm text-stone-500 dark:text-stone-400">
                  {entry.returnedAt ? (
                    <>
                      {monthDay(entry.borrowedAt)} –{" "}
                      {monthDay(entry.returnedAt)}
                      {entry.id === data.undoableReturnId ? (
                        <>
                          {" · "}
                          <NotBack
                            title={book.title}
                            name={entry.borrower.firstname}
                          />
                        </>
                      ) : null}
                    </>
                  ) : (
                    <>
                      Since {monthDay(entry.borrowedAt)} ·{" "}
                      <CurrentLoan data={data} />
                    </>
                  )}
                </div>
              </div>
            </li>
          );
        })}
        {ownerPerson ? (
          <li className="flex items-center gap-3 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-950 px-4 py-3">
            <Avatar
              firstname={ownerPerson.firstname}
              surname={ownerPerson.surname}
              icon={ownerPerson.profileEmoji}
              size="md"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold text-stone-900 dark:text-stone-100">
                {book.userId === currentUser?.id
                  ? "You"
                  : isOwner
                    ? `${ownerPerson.firstname} ${ownerPerson.surname}`
                    : ownerLink(
                        `${ownerPerson.firstname} ${ownerPerson.surname}`,
                      )}
              </p>
              <p className="text-sm text-stone-500 dark:text-stone-400">
                Added to {isOwner ? "your" : "their"} shelf ·{" "}
                {monthDay(book.createdAt)}
              </p>
            </div>
          </li>
        ) : null}
      </ul>
    </div>
  );
}

// For the borrower: ask the owner for longer, in the same steps the owner
// can give it. One request at a time; the owner answers from their
// notifications.
export function AskForTime({ data }: { data: BookData }) {
  const { monthDay } = useDates();
  const ask = useFetcher<{ timeAsked?: boolean }>();
  const owner = data.book.user?.firstname ?? "The owner";
  const asking = ask.formData ? Number(ask.formData.get("weeks")) : null;
  const asked = asking ?? data.extensionAsked?.weeks;
  // Asked, and already answered yes by the time the page came back
  if (!asked && ask.data?.timeAsked && data.book.dueDate) {
    return (
      <p role="status" className={cardLabel}>
        {owner} gave you more time. It&apos;s now due back{" "}
        {monthDay(data.book.dueDate)}.
      </p>
    );
  }
  if (asked) {
    return (
      <p role="status" className={cardLabel}>
        You asked {owner} for {asked} more {asked === 1 ? "week" : "weeks"}.
        You&apos;ll hear when they answer.
      </p>
    );
  }
  return (
    <ask.Form method="post">
      <input type="hidden" name="intent" value="askForTime" />
      <p className={cardLabel}>
        Need longer? Ask {owner}.
      </p>
      <label htmlFor="time-note" className="sr-only">
        A note to {owner}
      </label>
      <input
        id="time-note"
        name="note"
        type="text"
        maxLength={REQUEST_NOTE_MAX}
        placeholder={`A note to ${owner} (optional)`}
        className="mt-2 block w-full rounded-md border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-2.5 py-1.5 text-sm text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none focus:border-stone-400 dark:focus:border-stone-500 focus:ring-2 focus:ring-stone-900/10 dark:focus:ring-white/10"
      />
      <div className="mt-1.5 flex gap-1.5">
        {data.extendWeeks.map((weeks) => (
          <button
            key={weeks}
            type="submit"
            name="weeks"
            value={weeks}
            className={`flex-1 whitespace-nowrap ${weekButton}`}
          >
            +{weeks} {weeks === 1 ? "week" : "weeks"}
          </button>
        ))}
      </div>
    </ask.Form>
  );
}

// For a book lent by name only: give the borrower's email, and the loan
// goes to them, reminders and all
function EmailBorrower({ name }: { name: string }) {
  const send = useFetcher<{ borrowerEmailed?: boolean; emailError?: string }>();
  const sending = send.state !== "idle";
  return (
    <div className="sm:pl-5">
      <p className={cardLabel}>Lent by name</p>
      <p className="mt-2 text-stone-500 dark:text-stone-400">
        {name} isn&apos;t on Stacks, so reminders come to you. Add their
        email and they&apos;ll get the loan and their own reminders.
      </p>
      <send.Form method="post" className="mt-2 flex gap-1.5">
        <input type="hidden" name="intent" value="emailBorrower" />
        <label htmlFor="borrower-email" className="sr-only">
          {name}&apos;s email
        </label>
        <input
          id="borrower-email"
          name="email"
          type="email"
          required
          autoComplete="off"
          placeholder={`${name}'s email`}
          className="min-w-0 flex-1 rounded-md border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-2.5 py-1.5 text-sm text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none focus:border-stone-400 dark:focus:border-stone-500 focus:ring-2 focus:ring-stone-900/10 dark:focus:ring-white/10"
        />
        <button
          type="submit"
          disabled={sending}
          className="flex-shrink-0 rounded-md border border-stone-200 dark:border-stone-700 px-3 py-1.5 text-sm text-stone-700 dark:text-stone-200 hover:border-stone-400 dark:hover:border-stone-500 transition-colors disabled:opacity-60"
        >
          {sending ? "Sending…" : "Send"}
        </button>
      </send.Form>
      {send.data?.emailError ? (
        <p role="alert" className="mt-2 text-xs text-danger-700 dark:text-danger-400">
          {send.data.emailError}
        </p>
      ) : null}
    </div>
  );
}

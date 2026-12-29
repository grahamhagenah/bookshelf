import { data, redirect } from "react-router";

import { formatDate } from "~/dates";
import { sendBookRequestEmail, sendExtensionRequestEmail } from "~/email.server";
import { isNotLending, notLendingEnd, REQUEST_NOTE_MAX } from "~/lending";
import {
  EXTEND_WEEKS,
  extendLoan,
  setNotLending,
  lendToFriend,
  loanWeeks,
  returnBook,
  undoReturn,
} from "~/models/book.server";
import { circleOf, inCircle } from "~/models/circle.server";
import { canInteract, respondAsDemoPersona } from "~/models/demo.server";
import { handOn, leaveHold, passStraightOn, placeHold } from "~/models/hold.server";
import { emailNameBorrower, lendByEmail, lendByName } from "~/models/loan-invite.server";
import { nameList } from "~/models/name-list.server";
import {
  getUserById,
  getUserEmailById,
  createBookApprovedNotification,
  createBookRequestNotification,
  createBookReturnedNotification,
  createNotification,
  createReminderNotification,
  createExtensionRequestNotification,
  createLoanExtendedNotification,
  hasPendingBookRequest,
  pendingExtension,
} from "~/models/user.server";

import type { BookAction } from "./context";

// Lending: asking for it, the line, lending it out, getting it back,
// reminders, and friend requests made from a loan
export async function lendingActions({
  userId,
  formData,
  intent,
  book,
  managerIds,
}: BookAction) {
  if (intent === "request") {
    // Can't request your own book
    if (managerIds.includes(book.userId)) {
      throw new Response("Cannot request your own book", { status: 400 });
    }
    if (!(await canInteract(userId, book.userId))) {
      throw new Response("Not Found", { status: 404 });
    }
    // Only from someone in your circle: a friend, or a group-mate
    if (!(await inCircle(userId, book))) {
      throw new Response("Not Found", { status: 404 });
    }
    // Lent out, or not being lent, since the page was opened: it reloads
    // and says so
    if (book.borrowerId !== null || isNotLending(book.notLendingUntil)) {
      return data({ success: false });
    }

    const currentUser = await getUserById(userId);
    if (!currentUser) {
      throw new Response("User not found", { status: 404 });
    }

    // Asked already and still waiting: no second request (or email) for
    // the owner, from a double tap or another tab
    if (await hasPendingBookRequest(userId, book.id)) {
      return data({ success: true, message: "Request sent." });
    }

    const senderName = `${currentUser.firstname} ${currentUser.surname}`;
    const message =
      String(formData.get("message") ?? "")
        .trim()
        .slice(0, REQUEST_NOTE_MAX) || null;
    const bookRequest = await createBookRequestNotification(
      userId,
      book.userId,
      senderName,
      book.id,
      book.title,
      message,
    );

    // Demo friends approve on the spot
    await respondAsDemoPersona(bookRequest.id);

    // Send email notification to book owner (if they have email notifications enabled)
    const bookOwner = await getUserEmailById(book.userId);
    if (
      bookOwner &&
      bookOwner.emailNotifications &&
      bookOwner.emailVerifiedAt
    ) {
      await sendBookRequestEmail({
        toEmail: bookOwner.email,
        toUserId: book.userId,
        toName: bookOwner.firstname || "there",
        requesterName: senderName,
        bookTitle: book.title,
        bookAuthor: book.author,
        bookCover: book.cover,
        message,
      });
    }

    return data({ success: true, message: "Request sent." });
  }

  if (intent === "placeHold" || intent === "leaveHold") {
    if (intent === "leaveHold") {
      await leaveHold(book.id, userId);
      return data({ leftLine: true });
    }
    // Back on the shelf since the page was opened: it reloads, and offers
    // to ask for it instead
    if (!book.borrowerId) return data({ joinedLine: false });
    // Only for a book in your circle that someone else has right now
    const isFriend = await inCircle(userId, book);
    if (
      managerIds.includes(book.userId) ||
      book.borrowerId === userId ||
      isNotLending(book.notLendingUntil) ||
      !isFriend ||
      !(await canInteract(userId, book.userId))
    ) {
      throw new Response("Can't wait for this book", { status: 400 });
    }
    await placeHold(book.id, userId);
    return data({ joinedLine: true });
  }

  // The owner stops lending it for a while, or starts again
  if (intent === "stopLending" || intent === "resumeLending") {
    if (!managerIds.includes(book.userId)) {
      throw new Response("Unauthorized", { status: 403 });
    }
    const until =
      intent === "stopLending" ? notLendingEnd(formData.get("for")) : null;
    if (intent === "stopLending" && !until) {
      throw new Response("Choose how long", { status: 400 });
    }
    await setNotLending(book.id, until);
    return data({ ok: true });
  }

  if (intent === "lendTo") {
    // The owner hands their own book to a friend
    if (!managerIds.includes(book.userId)) {
      throw new Response("Unauthorized", { status: 403 });
    }
    if (book.borrowerId !== null) {
      // From another tab, or by whoever shares the shelf
      return data({ lendError: "It's already lent out." }, { status: 400 });
    }
    const friendId = formData.get("friendId");
    const weeks = loanWeeks(formData.get("weeks"));
    // Someone who isn't a friend on Stacks: by email, or by name alone
    if (friendId === "new") {
      const name = formData.get("name");
      const email = formData.get("email");
      const typedName = typeof name === "string" ? name : "";
      const typedEmail = typeof email === "string" ? email.trim() : "";
      const result = typedEmail
        ? await lendByEmail(userId, book, { name: typedName, email: typedEmail, weeks })
        : await lendByName(userId, book, { name: typedName, weeks });
      if (!result.ok) {
        return data({ lendError: result.error }, { status: 400 });
      }
      return data({ lentTo: result.borrowerId, invited: result.invited });
    }
    const owner = await getUserById(userId);
    // Someone this shelf lent to by name before, again
    if (
      owner &&
      typeof friendId === "string" &&
      (await nameList(userId)).some((person) => person.id === friendId)
    ) {
      await lendToFriend(book.id, friendId, weeks);
      return data({ lentTo: friendId });
    }
    // To a friend or someone in one of your groups
    const isFriend =
      typeof friendId === "string" &&
      (await circleOf(userId)).ids.includes(friendId);
    if (!owner || !isFriend || !(await canInteract(userId, friendId))) {
      throw new Response("Not a friend", { status: 400 });
    }

    await lendToFriend(book.id, friendId, weeks);
    await createBookApprovedNotification(
      userId,
      friendId,
      `${owner.firstname} ${owner.surname}`,
      book.title,
      book.id,
    );
    return data({ lentTo: friendId });
  }

  if (intent === "return") {
    // Only the borrower can return the book. The owner may have marked it
    // returned already, with this page still open: then it's done
    if (book.borrowerId !== userId) {
      if (formData.get("stay") === "true") return data({ returned: true });
      return redirect("/books");
    }

    const currentUser = await getUserById(userId);
    if (!currentUser) {
      throw new Response("User not found", { status: 404 });
    }

    const senderName = `${currentUser.firstname} ${currentUser.surname}`;
    await createBookReturnedNotification(
      userId,
      book.userId,
      senderName,
      book.title,
      book.id,
    );

    await returnBook(book.id);
    await handOn(book.id, userId);
    // From the feed: it stays where it was, and says so
    if (formData.get("stay") === "true") return data({ returned: true });
    return redirect("/books");
  }

  // Handed straight to whoever's next in line, as a book club does
  if (intent === "passOn") {
    if (book.borrowerId !== userId) {
      throw new Response("Unauthorized", { status: 403 });
    }
    const passed = await passStraightOn(book.id, userId);
    if (!passed) {
      return data({ passError: "No one's waiting for it now. Return it instead." }, { status: 400 });
    }
    return redirect("/books");
  }

  // It was marked returned, but it never actually came back
  if (intent === "undoReturn") {
    if (!managerIds.includes(book.userId)) {
      throw new Response("Unauthorized", { status: 403 });
    }
    const owner = await getUserById(userId);
    const undone = owner
      ? await undoReturn(book.id, {
          id: userId,
          name: `${owner.firstname} ${owner.surname}`,
        })
      : null;
    return data({ returnUndone: Boolean(undone) });
  }

  if (intent === "friendRequest") {
    // Check if there's a specific target user (from lending history)
    const targetUserId = formData.get("targetUserId");
    const targetId =
      typeof targetUserId === "string" ? targetUserId : book.userId;

    // Can't send friend request to yourself
    if (targetId === userId) {
      throw new Response("Cannot send friend request to yourself", {
        status: 400,
      });
    }
    if (!(await canInteract(userId, targetId))) {
      throw new Response("Not Found", { status: 404 });
    }
    const currentUser = await getUserById(userId);
    if (!currentUser) {
      throw new Response("User not found", { status: 404 });
    }

    const senderName = `${currentUser.firstname} ${currentUser.surname}`;
    const friendRequest = await createNotification(
      userId,
      targetId,
      senderName,
    );

    await respondAsDemoPersona(friendRequest.id);

    return data({ friendRequestSent: true, message: "Friend request sent." });
  }

  // The borrower asking the owner for longer, once at a time
  if (intent === "askForTime") {
    if (book.borrowerId !== userId) {
      throw new Response("Unauthorized", { status: 403 });
    }
    if (await pendingExtension(book.id, userId)) {
      return data({ timeAsked: true });
    }
    const weeks = loanWeeks(formData.get("weeks"), EXTEND_WEEKS);
    const note = String(formData.get("note") ?? "").trim().slice(0, REQUEST_NOTE_MAX) || null;
    const borrower = await getUserById(userId);
    if (!borrower) throw new Response("User not found", { status: 404 });
    const borrowerName = `${borrower.firstname} ${borrower.surname}`;
    const request = await createExtensionRequestNotification(
      userId,
      book.userId,
      borrowerName,
      book.id,
      book.title,
      weeks,
      note,
    );
    const owner = await getUserEmailById(book.userId);
    if (owner && owner.emailNotifications && owner.emailVerifiedAt) {
      await sendExtensionRequestEmail({
        toEmail: owner.email,
        toUserId: owner.id,
        toName: owner.firstname || "there",
        borrowerName,
        bookTitle: book.title,
        weeks,
        note,
        dueDate: book.dueDate
          ? formatDate(book.dueDate, { month: "long", day: "numeric" }, owner.timeZone ?? undefined)
          : null,
      });
    }
    await respondAsDemoPersona(request.id);
    return data({ timeAsked: true });
  }

  // A book lent by name: send it to the borrower's email after all
  if (intent === "emailBorrower") {
    if (!managerIds.includes(book.userId)) {
      throw new Response("Unauthorized", { status: 403 });
    }
    const result = await emailNameBorrower(userId, book, String(formData.get("email") ?? ""));
    if (!result.ok) return data({ emailError: result.error }, { status: 400 });
    return data({ borrowerEmailed: true });
  }

  if (intent === "extendLoan" || intent === "markReturned") {
    // Only the owner manages a loan from this side
    if (!managerIds.includes(book.userId)) {
      throw new Response("Unauthorized", { status: 403 });
    }
    // Its borrower returned it with this page still open: it reloads, and
    // shows it's back
    if (!book.borrowerId) {
      return data(intent === "markReturned" ? { markedReturned: true } : { loanExtended: false });
    }

    if (intent === "markReturned") {
      // The book came back in person, without the borrower pressing Return
      await returnBook(book.id);
      await handOn(book.id, userId);
      return data({ markedReturned: true });
    }

    await extendLoan(book.id, loanWeeks(formData.get("weeks"), EXTEND_WEEKS));
    const owner = await getUserById(userId);
    if (owner) {
      await createLoanExtendedNotification(
        userId,
        book.borrowerId,
        `${owner.firstname} ${owner.surname}`,
        book.id,
        book.title,
      );
    }
    return data({ loanExtended: true });
  }

  if (intent === "sendReminder") {
    // Only owner can send reminder
    if (!managerIds.includes(book.userId)) {
      throw new Response("Unauthorized", { status: 403 });
    }

    // Back already: nothing to remind anyone of
    if (!book.borrowerId) return data({ reminderSent: false });

    const currentUser = await getUserById(userId);
    if (!currentUser) {
      throw new Response("User not found", { status: 404 });
    }

    const ownerName = `${currentUser.firstname} ${currentUser.surname}`;
    // "Overdue" only once the due date has passed; before that it's a nudge
    const overdue =
      book.dueDate !== null && book.dueDate.getTime() < Date.now();
    await createReminderNotification(
      userId,
      book.borrowerId,
      ownerName,
      book.id,
      book.title,
      overdue,
    );

    return data({ reminderSent: true, message: "Reminder sent." });
  }

  return undefined;
}

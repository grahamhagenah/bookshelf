import { data } from "react-router";

import { setRead } from "~/models/book.server";
import { canLeaveNote, saveReaderNote } from "~/models/note.server";
import { getUserById, createReaderNoteNotification } from "~/models/user.server";
import { saveWorkNote } from "~/models/work-note.server";
import { pinBook, setHiddenFromPage, unpinBook } from "~/profile.server";
import { badReadDate, parseReadDate, workPath } from "~/utils";

import type { BookAction } from "./context";

// Your own marks on the book: pins and your public page, hearts, read
// marks and notes
export async function markActions({
  userId,
  formData,
  intent,
  book,
  managerIds,
}: BookAction) {
  // Your public page: pin it (pinBook checks it's yours or borrowed), or,
  // when it's from your shelf, keep it off
  if (
    intent === "pin" ||
    intent === "unpin" ||
    intent === "hideFromPage" ||
    intent === "showOnPage"
  ) {
    if (
      (intent === "hideFromPage" || intent === "showOnPage") &&
      !managerIds.includes(book.userId)
    ) {
      throw new Response("Not Found", { status: 404 });
    }
    if (intent === "pin") {
      const result = await pinBook(userId, book.id);
      return data(result.ok ? { pinned: true } : { pinError: result.error });
    }
    if (intent === "unpin") await unpinBook(userId, book.id);
    if (intent === "hideFromPage" || intent === "showOnPage") {
      await setHiddenFromPage(userId, book.id, intent === "hideFromPage");
    }
    return data({ ok: true });
  }

  // A friend's copy you've never had: a heart, read mark or note goes on
  // the book itself, as on its Open Library page, rather than this copy
  if (intent === "toggleRead" && badReadDate(formData.get("readAt")))
    return data({ error: "That isn't a date you could have read it" }, { status: 400 });
  if (
    (intent === "toggleRead" ||
      intent === "toggleLove" ||
      intent === "saveNote" ||
      intent === "deleteNote") &&
    book.openLibraryKey &&
    workPath(book.openLibraryKey) &&
    !(await canLeaveNote(userId, book))
  ) {
    const body = formData.get("body");
    await saveWorkNote(
      userId,
      {
        key: book.openLibraryKey,
        title: book.title,
        author: book.author,
        cover: book.cover,
      },
      intent === "toggleLove"
        ? { loved: formData.get("loved") === "true" }
        : intent === "toggleRead"
          ? { read: formData.get("read") === "true", readAt: parseReadDate(formData.get("readAt")) }
          : {
              body:
                intent === "saveNote" && typeof body === "string" ? body : null,
            },
    );
    return data(
      intent === "saveNote" || intent === "deleteNote"
        ? { noteSaved: true }
        : { ok: true },
    );
  }

  if (intent === "toggleRead") {
    if (!(await canLeaveNote(userId, book))) {
      throw new Response("Only readers of this copy can mark it read", {
        status: 403,
      });
    }
    await setRead(book.id, userId, formData.get("read") === "true", parseReadDate(formData.get("readAt")));
    return data({ ok: true });
  }

  if (
    intent === "toggleLove" ||
    intent === "saveNote" ||
    intent === "deleteNote"
  ) {
    if (!(await canLeaveNote(userId, book))) {
      throw new Response("Only readers of this copy can leave notes", {
        status: 403,
      });
    }
    const body = formData.get("body");
    const note =
      intent === "toggleLove"
        ? await saveReaderNote(userId, book.id, {
            loved: formData.get("loved") === "true",
          })
        : await saveReaderNote(userId, book.id, {
            body:
              intent === "saveNote" && typeof body === "string" ? body : null,
          });

    // Let the owner know when a reader hearts or writes about their book
    if (book.userId !== userId && (note.loved || note.body)) {
      const reader = await getUserById(userId);
      if (reader) {
        await createReaderNoteNotification(
          userId,
          book.userId,
          `${reader.firstname} ${reader.surname}`,
          book.id,
          book.title,
        );
      }
    }
    return data({ noteSaved: true });
  }

  return undefined;
}

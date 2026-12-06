import { data, redirect } from "react-router";

import { importCover, isOpenLibraryCover } from "~/covers.server";
import { deleteBook, updateBookMetadata } from "~/models/book.server";
import { openLibraryJson } from "~/models/openlibrary-cache.server";
import { ensureBookDetails, PATIENT_MS } from "~/models/openlibrary.server";
import { shareCover } from "~/models/shared-cover.server";
import { moveToWantToRead } from "~/models/wish.server";
import { adoptWorkNotes } from "~/models/work-note.server";
import {
  cleanSubjects,
  editionPublisher,
  ENGLISH_EDITION_FIELDS,
  ENGLISH_EDITION_PARAMS,
} from "~/utils";

import type { BookAction } from "./context";

// The owner's copy itself: moving it to Want to read, deleting it,
// refreshing its details and editing them
export async function shelfActions({
  userId,
  bookId,
  formData,
  intent,
  book,
  managerIds,
}: BookAction) {
  // Added by mistake, not owned: off the shelf and onto your list
  if (intent === "moveToWant") {
    if (book.userId !== userId) {
      throw new Response("Unauthorized", { status: 403 });
    }
    const moved = await moveToWantToRead(userId, book.id);
    if (moved.ok) return redirect("/want-to-read");
    return data(
      { error: "This copy has been lent, so it stays on your shelf. Delete it from Edit if you must." },
      { status: 400 },
    );
  }

  if (intent === "delete") {
    // Verify ownership before deleting
    if (!managerIds.includes(book.userId)) {
      throw new Response("Unauthorized", { status: 403 });
    }
    await deleteBook({ id: bookId, userId });
    return redirect("/books");
  }

  if (intent === "refresh") {
    // Only owner can refresh metadata
    if (!managerIds.includes(book.userId)) {
      throw new Response("Unauthorized", { status: 403 });
    }

    // Search Open Library for this book
    const searchQuery = encodeURIComponent(`${book.title} ${book.author}`);
    const fields = [
      "title",
      "author_name",
      "first_publish_year",
      "number_of_pages_median",
      "subject",
      "key",
      ENGLISH_EDITION_FIELDS,
    ].join(",");

    // Asked for, so straight to Open Library, falling back on what's kept
    const data = await openLibraryJson(
      `https://openlibrary.org/search.json?q=${searchQuery}&limit=1&${ENGLISH_EDITION_PARAMS}&fields=${fields}`,
      { timeoutMs: PATIENT_MS, fresh: true },
    ).catch(() => ({ docs: [] }));

    if (data.docs && data.docs.length > 0) {
      const bookData = data.docs[0];

      // Fetch description from Works API
      let description = book.body;
      if (bookData.key) {
        try {
          const workData = await openLibraryJson(
            `https://openlibrary.org${bookData.key}.json`,
            { timeoutMs: PATIENT_MS, fresh: true },
          );
          if (typeof workData.description === "string") {
            description = workData.description;
          } else if (workData.description?.value) {
            description = workData.description.value;
          }
        } catch {
          // Keep existing description if fetch fails
        }
      }

      await updateBookMetadata(book.id, {
        datePublished: bookData.first_publish_year?.toString() || null,
        pageCount: bookData.number_of_pages_median || null,
        subjects: cleanSubjects(bookData.subject).join(", ") || null,
        publisher: editionPublisher(bookData),
        openLibraryKey: bookData.key || null,
        body: description,
      });
      await ensureBookDetails(
        { id: book.id, detailsFetchedAt: null },
        { force: true },
      );
      await adoptWorkNotes(book.id);
      return data({
        refreshed: true,
        message: "Details refreshed.",
      });
    }

    return data({
      refreshed: false,
      message: "Couldn't find more details for this book.",
    });
  }

  if (intent === "edit") {
    // Only owner can edit
    if (!managerIds.includes(book.userId)) {
      throw new Response("Unauthorized", { status: 403 });
    }

    const title = formData.get("title");
    const author = formData.get("author");
    const cover = formData.get("cover");
    const body = formData.get("body");
    const datePublished = formData.get("datePublished");
    const pageCount = formData.get("pageCount");
    const publisher = formData.get("publisher");
    const subjects = formData.get("subjects");

    // A cover pasted from another site is fetched once and kept here, so
    // it's served like any other and doesn't depend on that site
    let coverToSave = typeof cover === "string" && cover ? cover : undefined;
    if (
      coverToSave &&
      /^https?:/.test(coverToSave) &&
      !isOpenLibraryCover(coverToSave)
    ) {
      const local = await importCover(coverToSave);
      if (!local) {
        return data({
          edited: false,
          coverError:
            "That cover couldn't be fetched. Use an image link from Open Library, Amazon, Goodreads, Google Books, Bookshop.org, Wikipedia or the Internet Archive, under 5 MB.",
        });
      }
      coverToSave = local;
    }

    const coverChanged = !!coverToSave && coverToSave !== book.cover;
    await updateBookMetadata(book.id, {
      title: typeof title === "string" ? title : undefined,
      author: typeof author === "string" ? author : undefined,
      cover: coverToSave,
      // Theirs now: someone else's shared cover won't replace it
      ...(coverChanged ? { coverPicked: true } : {}),
      body: typeof body === "string" ? body : undefined,
      datePublished:
        typeof datePublished === "string" && datePublished
          ? datePublished
          : null,
      pageCount:
        typeof pageCount === "string" && pageCount
          ? parseInt(pageCount, 10)
          : null,
      publisher: typeof publisher === "string" && publisher ? publisher : null,
      subjects: typeof subjects === "string" && subjects ? subjects : null,
    });
    // A cover picked by hand goes to every other copy of the book whose
    // owner hasn't picked their own
    if (coverToSave && coverChanged) {
      await shareCover(book.id, coverToSave, userId);
    }

    return data({ edited: true, message: "Saved." });
  }

  return undefined;
}

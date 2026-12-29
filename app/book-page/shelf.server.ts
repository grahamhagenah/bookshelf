import { data, redirect } from "react-router";

import { importCover, isOpenLibraryCover } from "~/covers.server";
import { prisma } from "~/db.server";
import { deleteBook, settleTitles, updateBookMetadata } from "~/models/book.server";
import { fillInBook, PATIENT_MS } from "~/models/openlibrary.server";
import { shareCover } from "~/models/shared-cover.server";
import { moveToWantToRead } from "~/models/wish.server";
import { ADD_YOURS_COOKIE, dismissCookie } from "~/share-prompt.server";
import { isLatin } from "~/utils";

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
    // Anyone sharing the shelf, whoever added the book
    if (!managerIds.includes(book.userId)) {
      throw new Response("Unauthorized", { status: 403 });
    }
    await deleteBook(bookId);
    return redirect("/books");
  }

  if (intent === "refresh") {
    // Only owner can refresh metadata
    if (!managerIds.includes(book.userId)) {
      throw new Response("Unauthorized", { status: 403 });
    }

    // Only what's missing: what the owner wrote or fixed stays. Looked up
    // by the work it's matched to, else its ISBN, else title and author,
    // with Google Books for a description or subjects Open Library lacks
    const before = await prisma.book.findUnique({
      where: { id: book.id },
      select: DETAILS,
    });
    await fillInBook(book.id, PATIENT_MS, { fresh: true });
    const after = await prisma.book.findUnique({
      where: { id: book.id },
      select: DETAILS,
    });
    const filled =
      before && after
        ? DETAIL_NAMES.filter(
            ([field]) => !before[field] && Boolean(after[field]),
          ).map(([, name]) => name)
        : [];
    return data({
      refreshed: filled.length > 0,
      message: filled.length
        ? `Filled in ${listed(filled)}.`
        : "Nothing new turned up. Anything still missing can be added above.",
    });
  }

  // A borrower's "Not now" to adding books of their own
  if (intent === "dismissAddYours") {
    return data(
      { dismissed: true },
      { headers: { "Set-Cookie": dismissCookie(ADD_YOURS_COOKIE) } },
    );
  }

  // The suggested title, taken or turned down: either way it's settled
  if (intent === "fixTitle" || intent === "keepTitle") {
    if (!managerIds.includes(book.userId)) {
      throw new Response("Unauthorized", { status: 403 });
    }
    await settleTitles([book.id], managerIds, intent === "fixTitle");
    return data({ titleSettled: true });
  }

  if (intent === "edit") {
    // Only owner can edit
    if (!managerIds.includes(book.userId)) {
      throw new Response("Unauthorized", { status: 403 });
    }

    // What the form showed when it was opened. Only what's been changed
    // since is saved, so details a look-up filled in behind the open form
    // aren't wiped by its blanks.
    const was = formData.get("was");
    const shown: Record<string, unknown> = {
      ...book,
      ...(typeof was === "string" ? readShown(was) : {}),
    };
    const typed = (name: string) => {
      const value = formData.get(name);
      if (typeof value !== "string") return undefined;
      const text = value.replace(/\r\n?/g, "\n").trim();
      return text === String(shown[name] ?? "").trim() ? undefined : text;
    };
    const title = typed("title");
    const author = typed("author");
    if (title === "" || author === "") {
      return data({ edited: false, editError: "A book needs a title and an author." });
    }
    const pages = typed("pageCount");
    if (pages && !(/^\d{1,5}$/.test(pages) && Number(pages) > 0)) {
      return data({ edited: false, editError: "Pages should be a number, like 320." });
    }

    // A cover pasted from another site is fetched once and kept here, so
    // it's served like any other and doesn't depend on that site. The one
    // it already has comes back with every edit, and is left alone: an old
    // link that no longer works mustn't stop a new title being saved.
    // Emptied, the cover comes off.
    let cover = typed("cover");
    if (cover && !cover.startsWith("/covers/") && !isOpenLibraryCover(cover)) {
      const local = await importCover(cover);
      if (!local) {
        return data({
          edited: false,
          coverError:
            "That cover couldn't be fetched. Use an image link from Open Library, Amazon, Goodreads, Google Books, Bookshop.org, Wikipedia or the Internet Archive, under 5 MB.",
        });
      }
      cover = local;
    }

    const coverChanged = cover !== undefined && cover !== book.cover;
    // Undefined leaves a detail as it is; emptied, it's cleared
    const detail = (name: string) => {
      const text = typed(name);
      return text === undefined ? undefined : text || null;
    };
    await updateBookMetadata(book.id, {
      title,
      ...(title !== undefined ? { titleKept: true } : {}),
      author,
      // A name put in another alphabet on purpose isn't swapped for Open
      // Library's English one when the book's next opened
      ...(author && !isLatin(author) ? { authorKey: null } : {}),
      // Theirs now: someone else's shared cover won't replace it
      ...(coverChanged ? { cover, coverPicked: true } : {}),
      body: typed("body"),
      datePublished: detail("datePublished"),
      pageCount: pages === undefined ? undefined : Number(pages) || null,
      publisher: detail("publisher"),
      subjects: detail("subjects"),
    });
    // A cover picked by hand goes to every other copy of the book whose
    // owner hasn't picked their own
    if (cover && coverChanged) {
      await shareCover(book.id, cover, userId);
    }

    return data({ edited: true, message: "Saved." });
  }

  return undefined;
}

function readShown(json: string): Record<string, unknown> {
  try {
    const shown: unknown = JSON.parse(json);
    return shown && typeof shown === "object" ? { ...shown } : {};
  } catch {
    return {};
  }
}

// The details a look-up can fill in, and what to call them
const DETAILS = {
  datePublished: true,
  pageCount: true,
  publisher: true,
  subjects: true,
  body: true,
  cover: true,
} as const;
const DETAIL_NAMES: [keyof typeof DETAILS, string][] = [
  ["cover", "the cover"],
  ["datePublished", "the year"],
  ["pageCount", "the pages"],
  ["publisher", "the publisher"],
  ["subjects", "the subjects"],
  ["body", "the description"],
];

// "the year, the pages and the description"
function listed(items: string[]) {
  return items.length < 2
    ? items.join("")
    : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

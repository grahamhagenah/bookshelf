import type { getBookById } from "~/models/book.server";

// What every one of the book page's actions works from: who's asking,
// which book, what they asked for, and who manages the shelf it's on
export interface BookAction {
  request: Request;
  userId: string;
  bookId: string;
  formData: FormData;
  intent: FormDataEntryValue | null;
  book: NonNullable<Awaited<ReturnType<typeof getBookById>>>;
  managerIds: string[];
}

import type { loader } from "~/routes/books_.$bookId";
import type { LoaderData } from "~/utils";

export type BookData = LoaderData<typeof loader>;

import type { ActionFunctionArgs } from "react-router";

import { addBookByIsbn } from "~/models/scan.server";
import { requireUserId } from "~/session.server";

// Adds a book by its ISBN, for the barcode scanner

export const action = async ({ request }: ActionFunctionArgs) => {
  const userId = await requireUserId(request);
  const raw = (await request.formData()).get("isbn");
  const { status, result } = await addBookByIsbn(userId, typeof raw === "string" ? raw : "");
  return Response.json(result, { status });
};

export type { ScanResponse } from "~/models/scan.server";

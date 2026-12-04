import type { LoaderFunctionArgs } from "react-router";

import { cronAuthorized } from "~/cron.server";
import { sendShelfNudges } from "~/models/shelf-nudge.server";

// Emails new people whose shelves stopped short of ten books, once each:
// the quick ways to add the rest. Run once a day by GitHub's scheduled
// workflow, which holds CRON_SECRET_KEY.

export const loader = async ({ request }: LoaderFunctionArgs) => {
  if (!cronAuthorized(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  return Response.json({ success: true, ...(await sendShelfNudges()) });
};

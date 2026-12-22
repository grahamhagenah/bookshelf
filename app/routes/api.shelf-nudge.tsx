import type { LoaderFunctionArgs } from "react-router";

import { cronAuthorized } from "~/cron.server";
import { sendFriendNudges } from "~/models/friend-nudge.server";
import { sendShelfNudges } from "~/models/shelf-nudge.server";

// Emails new people whose shelves stopped short of ten books, once each:
// the quick ways to add the rest. And people with ten books but no friends,
// once each: their invite link to pass on. Run once a day by GitHub's scheduled
// workflow, which holds CRON_SECRET_KEY.

export const loader = async ({ request }: LoaderFunctionArgs) => {
  if (!cronAuthorized(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  return Response.json({
    success: true,
    ...(await sendShelfNudges()),
    friends: await sendFriendNudges(),
  });
};

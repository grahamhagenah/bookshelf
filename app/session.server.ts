import { createCookieSessionStorage, redirect } from "react-router";
import invariant from "tiny-invariant";

import type { User } from "~/models/user.server";
import { getUserById } from "~/models/user.server";
import { pageUrl } from "~/page-url";

invariant(process.env.SESSION_SECRET, "SESSION_SECRET must be set");

export const sessionStorage = createCookieSessionStorage({
  cookie: {
    name: "__session",
    httpOnly: true,
    path: "/",
    sameSite: "lax",
    secrets: [process.env.SESSION_SECRET],
    secure: process.env.NODE_ENV === "production",
  },
});

const USER_SESSION_KEY = "userId";
// Whether this login was asked to last (not on a shared computer), and
// when its cookie was last sent again
const REMEMBER_KEY = "remember";
const RENEWED_KEY = "renewedAt";

// A remembered login lasts a year from the last visit; browsers keep a
// cookie for 400 days at most
const REMEMBER_SECONDS = 60 * 60 * 24 * 365;
// Sent again at most once a day, not on every request
const RENEW_AFTER_MS = 24 * 60 * 60 * 1000;

export async function getSession(request: Request) {
  const cookie = request.headers.get("Cookie");
  return sessionStorage.getSession(cookie);
}

export async function getUserId(
  request: Request,
): Promise<User["id"] | undefined> {
  const session = await getSession(request);
  const userId = session.get(USER_SESSION_KEY);
  return userId;
}

export async function getUser(request: Request) {
  const userId = await getUserId(request);
  if (userId === undefined) return null;

  const user = await getUserById(userId);
  if (user) return user;

  throw await logout(request);
}

export async function requireUserId(
  request: Request,
  redirectTo: string = pageUrl(request).pathname,
) {
  const userId = await getUserId(request);
  if (!userId) {
    const searchParams = new URLSearchParams([["redirectTo", redirectTo]]);
    throw redirect(`/login?${searchParams}`);
  }
  return userId;
}

export async function createUserSession({
  request,
  userId,
  remember,
  redirectTo,
}: {
  request: Request;
  userId: string;
  remember: boolean;
  redirectTo: string;
}) {
  const session = await getSession(request);
  session.set(USER_SESSION_KEY, userId);
  session.set(REMEMBER_KEY, remember);
  session.set(RENEWED_KEY, Date.now());
  return redirect(redirectTo, {
    headers: {
      "Set-Cookie": await sessionStorage.commitSession(session, {
        // Without it, the login ends when the browser closes
        maxAge: remember ? REMEMBER_SECONDS : undefined,
      }),
    },
  });
}

// A remembered login's cookie, sent again so it lasts a year from now,
// when it was last sent more than a day ago; null when it needn't be.
// Logins from before this was kept count as remembered.
export async function renewedSessionCookie(request: Request, now = Date.now()) {
  const session = await getSession(request);
  if (!session.get(USER_SESSION_KEY)) return null;
  if (session.get(REMEMBER_KEY) === false) return null;
  const renewedAt = session.get(RENEWED_KEY);
  if (typeof renewedAt === "number" && now - renewedAt < RENEW_AFTER_MS) return null;
  session.set(REMEMBER_KEY, true);
  session.set(RENEWED_KEY, now);
  return sessionStorage.commitSession(session, { maxAge: REMEMBER_SECONDS });
}

export async function logout(request: Request) {
  const session = await getSession(request);
  return redirect("/login", {
    headers: {
      "Set-Cookie": await sessionStorage.destroySession(session),
    },
  });
}

// @vitest-environment node

import { expect, test } from "vitest";

import { createUserSession, renewedSessionCookie } from "./session.server";

const DAY = 24 * 60 * 60 * 1000;

// The cookie a login sets, and a request that sends it back
async function logIn(remember: boolean) {
  const response = await createUserSession({
    request: new Request("http://localhost/login"),
    userId: "user-1",
    remember,
    redirectTo: "/",
  });
  const setCookie = response.headers.get("Set-Cookie") ?? "";
  return { setCookie, request: new Request("http://localhost/", { headers: { Cookie: setCookie.split(";")[0] } }) };
}

test("a remembered login lasts a year, and a shared-computer one until the browser closes", async () => {
  expect((await logIn(true)).setCookie).toMatch(/Max-Age=31536000/);
  expect((await logIn(false)).setCookie).not.toMatch(/Max-Age|Expires/);
});

test("a remembered login is renewed for another year once it's a day old", async () => {
  const { request } = await logIn(true);
  expect(await renewedSessionCookie(request)).toBeNull();
  const renewed = await renewedSessionCookie(request, Date.now() + 2 * DAY);
  expect(renewed).toMatch(/Max-Age=31536000/);
});

test("a login that wasn't to be remembered isn't renewed", async () => {
  const { request } = await logIn(false);
  expect(await renewedSessionCookie(request, Date.now() + 2 * DAY)).toBeNull();
});

test("no login, nothing to renew", async () => {
  expect(await renewedSessionCookie(new Request("http://localhost/"))).toBeNull();
});

// @vitest-environment node
import { createUser } from "~/models/user.server";

import { routeArgs, statusOf } from "../test/route";

import { createLimiter } from "./rate-limit.server";
import { action as login } from "./routes/login";

vi.hoisted(() => {
  process.env.SESSION_SECRET ??= "test-secret";
});

test("a limiter lets so many through in its window, then none until they age out", () => {
  const limiter = createLimiter({ max: 3, windowMs: 1000 });
  const t = 1_000_000;
  for (let i = 0; i < 3; i++) {
    expect(limiter.blocked("a", t + i)).toBe(false);
    limiter.hit("a", t + i);
  }
  expect(limiter.blocked("a", t + 10)).toBe(true);
  // Others aren't held up by it
  expect(limiter.blocked("b", t + 10)).toBe(false);
  // A second later the early ones have gone
  expect(limiter.blocked("a", t + 1001)).toBe(false);
  limiter.hit("a", t + 1001);
  limiter.clear("a");
  expect(limiter.blocked("a", t + 1002)).toBe(false);
});

test("ten wrong passwords for an account pause its sign-ins, even with the right one", async () => {
  const email = `guessed.${crypto.randomUUID()}@example.test`;
  await createUser(email, "the-right-password", "Guessed", "Reader");
  const attempt = (password: string) =>
    login(
      routeArgs(
        new Request("http://localhost/login", {
          method: "POST",
          // An address of its own, so other tests' sign-ins don't count
          headers: { "fly-client-ip": `10.0.0.${Math.floor(Math.random() * 250)}` },
          body: new URLSearchParams({ email, password }),
        }),
      ),
    );

  for (let i = 0; i < 10; i++) expect(statusOf(await attempt("wrong-password"))).toBe(400);
  expect(statusOf(await attempt("the-right-password"))).toBe(429);
});

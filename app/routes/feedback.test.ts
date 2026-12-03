// @vitest-environment node
import { formToken } from "~/feedback-guard.server";
import { sessionStorage } from "~/session.server";

import { makeUser, prisma } from "../../test/db";
import { routeArgs } from "../../test/route";

import { action } from "./feedback";

vi.hoisted(() => {
  process.env.SESSION_SECRET ??= "test-secret";
});

test("a note from the check-out desk's question says it's about the classroom, and whether they'll chat", async () => {
  const teacher = await makeUser("Teacher");
  const session = await sessionStorage.getSession();
  session.set("userId", teacher.id);
  const send = async (fields: Record<string, string>) =>
    action(
      routeArgs(
        new Request("http://localhost/feedback", {
          method: "POST",
          headers: { Cookie: await sessionStorage.commitSession(session) },
          // Served a while ago, as a person would have it
          body: new URLSearchParams({ t: formToken(Date.now() - 60_000), from: "/checkout", ...fields }),
        }),
      ),
    );

  await send({ body: "I teach 4th grade. Class periods would help.", topic: "classroom", chat: "on" });
  await send({ body: "Love the app" });

  const notes = await prisma.feedback.findMany({
    where: { userId: teacher.id },
    orderBy: { createdAt: "asc" },
    select: { body: true, page: true },
  });
  expect(notes).toEqual([
    {
      body: "Classroom: I teach 4th grade. Class periods would help.\n\n(Happy to chat about it by email.)",
      page: "/checkout",
    },
    { body: "Love the app", page: "/checkout" },
  ]);
});

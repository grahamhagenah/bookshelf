import { expect, test } from "vitest";

import { makeUser, prisma } from "../../test/db";

import { getProjections } from "./projections.server";

test("revenue counts what subscribers pay, not unknown amounts as nothing", async () => {
  const before = await getProjections({ horizon: 3, window: 8 });
  const payer = await makeUser("Penny");
  await prisma.user.update({
    where: { id: payer.id },
    data: {
      plan: "plus",
      stripeSubscriptionId: `sub_${payer.id}`,
      planStartedAt: new Date(Date.now() - 30 * 86_400_000),
      planInterval: "month",
      planAmount: 400,
    },
  });
  // Subscribed before the price was recorded, so its amount is unknown
  for (const name of ["Old", "Older", "Oldest"]) {
    const old = await makeUser(name);
    await prisma.user.update({
      where: { id: old.id },
      data: { plan: "plus", stripeSubscriptionId: `sub_${old.id}` },
    });
  }

  const after = await getProjections({ horizon: 3, window: 8 });
  expect(after.mrr - before.mrr).toBe(400);
  if (before.revenueAssumed) expect(after.revenuePerPaying).toBe(400);
  expect(after.revenueAssumed).toBe(false);
});

test("an admin on Plus isn't a paying subscriber", async () => {
  const before = await getProjections({ horizon: 3, window: 8 });
  const admin = await makeUser("Ada");
  await prisma.user.update({
    where: { id: admin.id },
    data: {
      isAdmin: true,
      plan: "plus",
      stripeSubscriptionId: `sub_${admin.id}`,
      planStartedAt: new Date(Date.now() - 30 * 86_400_000),
      planInterval: "year",
      planAmount: 1200,
    },
  });

  const after = await getProjections({ horizon: 3, window: 8 });
  const paying = (data: typeof after) => data.metrics.find((metric) => metric.key === "paying")?.current;
  expect(paying(after)).toBe(paying(before));
  expect(after.mrr).toBe(before.mrr);
});

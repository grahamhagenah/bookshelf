
import { data, Link, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";

import DemoButton from "~/components/demo-button";
import { GuidePage, GuideSection, proseLink, textOf } from "~/components/guide";
import { CheckCircleIcon } from "~/components/icons";
import { sectionHeading } from "~/components/ui";
import { FREE_LIMITS, PLUS_PRICES, UPGRADE_PATH, YEARLY_SAVING } from "~/plan";
import { hasPlus } from "~/plan.server";
import { seo, structuredData } from "~/seo";
import { getUserId } from "~/session.server";

// What Stacks costs: free up to a point, Plus beyond it

export const meta: MetaFunction = () => [
  ...seo({
    title: "Pricing",
    description: `Stacks is free for up to ${FREE_LIMITS.books} books (${FREE_LIMITS.sharedBooks} on a shared shelf), with as many friends as you like. Stacks Plus lifts the book limit for $${PLUS_PRICES.monthly} a month or $${PLUS_PRICES.yearly} a year.`,
    path: "/pricing",
  }),
  // The questions below, machine-readable, for search and the chatbots
  // that answer from it
  structuredData({
    "@type": "FAQPage",
    mainEntity: questions.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: textOf(item.a) },
    })),
  }),
];

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const userId = await getUserId(request);
  return data({
    signedIn: Boolean(userId),
    plus: userId ? await hasPlus(userId) : false,
  });
};

const FREE_FEATURES = [
  `Up to ${FREE_LIMITS.books} books on your shelf`,
  "As many friends as you like",
  "Lending with due dates and reminders",
  "Lending by name to anyone, and a check-out desk for classrooms",
  "Groups for book clubs, offices and families",
  "A want-to-read list, with no limit",
  "Reader notes and hearts",
  "Import from Goodreads, StoryGraph, LibraryThing, Libib or a spreadsheet",
  `A shared shelf for your household, holding ${FREE_LIMITS.sharedBooks} books`,
  "A public link to your shelf",
];

const PLUS_FEATURES = [
  "Unlimited books",
  "Stats on your shelf and your lending",
  "Everything in Free",
  "One subscription covers everyone on a shared shelf",
  "Your price stays the same for as long as you're subscribed",
];

const strong = "font-semibold text-stone-900 dark:text-stone-100";

// Under the plans. Each answer stands on its own, naming Stacks and its
// numbers, since search and chatbots quote one answer without the rest of
// the page
const questions: { q: string; a: React.ReactNode }[] = [
  {
    q: "How much does Stacks cost, and what's included?",
    a: (
      <p>
        Stacks is free for up to {FREE_LIMITS.books} books on your shelf (
        {FREE_LIMITS.sharedBooks} on a shelf shared with someone you live
        with), with as many friends as you like. Lending with due dates,
        groups, the classroom check-out desk, the want-to-read list and
        importing from Goodreads are all free. Stacks Plus removes the book
        limit and adds stats on your shelf and your lending, for ${PLUS_PRICES.monthly} a month or ${PLUS_PRICES.yearly} a
        year ({YEARLY_SAVING}% off), and one subscription covers everyone on
        a shared shelf. There are no ads and no trial that runs out, and the
        price you sign up at is the price you keep.
      </p>
    ),
  },
  {
    q: "Will the price of Stacks Plus go up?",
    a: (
      <p>
        Not for you. The price you sign up at stays yours for as long as your
        subscription renews, monthly or yearly. If Stacks Plus costs more one
        day, the new price is for new subscriptions only. There are no
        introductory rates that jump at renewal, and no surprise charges. If
        you cancel and come back later, Plus costs what it costs then.
      </p>
    ),
  },
  {
    q: "What counts toward the limit?",
    a: (
      <>
        <p>
          <strong className={strong}>Books</strong> are the ones on your
          shelf. Books you&apos;ve borrowed and your want-to-read list
          don&apos;t count. If you share a shelf with someone you live with,
          your books count together, and a shared shelf holds{" "}
          {FREE_LIMITS.sharedBooks}.
        </p>
        <p>Friends don&apos;t count at all. Add everyone you might lend to.</p>
      </>
    ),
  },
  {
    q: "What if I reach the limit, or stop paying?",
    a: (
      <p>
        Nothing is ever deleted or hidden. You just can&apos;t add more books
        until you&apos;re back under the limit or on Plus again. Lending,
        notes and everything else keep working.
      </p>
    ),
  },
  {
    q: "How do I pay, and can I cancel?",
    a: (
      <>
        <p>
          Payments go through Stripe, so Stacks never sees your card. Prices
          are in US dollars, and sales tax or VAT is added at checkout where it
          applies. Plus renews automatically; cancel any time from Settings
          and it stays on until the end of the period you&apos;ve paid for.
        </p>
        <p>
          More detail is in the{" "}
          <Link to="/terms" className={proseLink}>
            terms
          </Link>
          , and what Stacks keeps about you is in the{" "}
          <Link to="/privacy" className={proseLink}>
            privacy policy
          </Link>
          . Questions?{" "}
          <Link to="/feedback?from=/pricing" className={proseLink}>
            Send a note
          </Link>
          .
        </p>
      </>
    ),
  },
];


function Features({ items }: { items: string[] }) {
  return (
    <ul className="mt-5 space-y-2 text-sm text-stone-700 dark:text-stone-300">
      {items.map((item) => (
        <li key={item} className="flex gap-2">
          <CheckCircleIcon
            size={18}
            className="mt-px flex-shrink-0 text-forest-600 dark:text-forest-400"
          />
          {item}
        </li>
      ))}
    </ul>
  );
}

const primaryButton =
  "inline-flex w-full items-center justify-center rounded-md bg-forest-600 px-4 py-2.5 font-medium text-white hover:bg-forest-700 transition-colors";
const quietButton =
  "inline-flex w-full items-center justify-center rounded-md border border-stone-200 dark:border-stone-700 px-4 py-2.5 font-medium text-stone-700 dark:text-stone-200 hover:border-stone-400 dark:hover:border-stone-500 transition-colors";

export default function Pricing() {
  const { signedIn, plus } = useLoaderData<typeof loader>();

  return (
    <GuidePage
      eyebrow="Pricing"
      title="Free to start. A few dollars for the whole library."
      intro={
        <>
          Stacks is free for up to {FREE_LIMITS.books} books, enough to start
          with the shelf you lend from most, and as many friends as you like.
          When you want the whole library on it, Stacks Plus lifts the limit.
        </>
      }
      cta={false}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <section className="flex flex-col rounded-xl border border-stone-200 dark:border-stone-800 p-6">
          <h2 className={sectionHeading}>
            Free
          </h2>
          <p className="mt-2">
            <span className="text-3xl font-bold text-stone-900 dark:text-stone-50">
              $0
            </span>
          </p>
          <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
            For as long as you like
          </p>
          <Features items={FREE_FEATURES} />
          <div className="mt-auto pt-6">
            {signedIn ? (
              <p className="text-center text-sm text-stone-500 dark:text-stone-400">
                {plus ? "Included in your plan" : "Your current plan"}
              </p>
            ) : (
              <Link to="/join" className={quietButton}>
                Create a free account
              </Link>
            )}
          </div>
        </section>

        <section className="flex flex-col rounded-xl border-2 border-forest-600 dark:border-forest-400 p-6">
          <h2 className={sectionHeading}>
            Stacks Plus
          </h2>
          <p className="mt-2">
            <span className="text-3xl font-bold text-stone-900 dark:text-stone-50">
              ${PLUS_PRICES.monthly}
            </span>
            <span className="text-stone-500 dark:text-stone-400"> a month</span>
          </p>
          <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
            or ${PLUS_PRICES.yearly} a year, {YEARLY_SAVING}% off
          </p>
          <Features items={PLUS_FEATURES} />
          <div className="mt-auto pt-6">
            {plus ? (
              <p className="text-center text-sm font-medium text-forest-700 dark:text-forest-400">
                You&apos;re on Stacks Plus
              </p>
            ) : signedIn ? (
              <Link to={UPGRADE_PATH} className={primaryButton}>
                Upgrade in Settings
              </Link>
            ) : (
              <Link to="/join" className={primaryButton}>
                Start free, upgrade any time
              </Link>
            )}
          </div>
        </section>
      </div>

      {!signedIn ? (
        // The demo button is a form, so the line is laid out as a row
        <div className="flex flex-wrap items-baseline justify-center gap-x-1 text-sm text-stone-500 dark:text-stone-400">
          <span>Not sure yet?</span>
          <DemoButton className={proseLink}>
            Look around a demo library
          </DemoButton>
          <span>— no account needed.</span>
        </div>
      ) : null}

      {questions.map((item) => (
        <GuideSection key={item.q} title={item.q}>
          {item.a}
        </GuideSection>
      ))}
    </GuidePage>
  );
}

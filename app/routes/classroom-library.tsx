import { Link } from "react-router";
import type { MetaFunction } from "react-router";

import { GuidePage, GuideSection, proseLink, textOf } from "~/components/guide";
import { ShowcaseDesk } from "~/components/showcase";
import { FREE_LIMITS, PLUS_PRICES } from "~/plan";
import { seo, structuredData } from "~/seo";

// For teachers looking for a way to check books in and out of a classroom
// library: the check-out desk, a class list of names, and what's kept
// about students. "Classroom library checkout system" is what they type
// into Google, so the page says it too.

export const meta: MetaFunction = () => [
  ...seo({
    title: "Free classroom library checkout system",
    description: `An online checkout system for your classroom library: scan a book, tap a student's name, and see who has what. No student accounts. Free for up to ${FREE_LIMITS.books} books.`,
    path: "/classroom-library",
  }),
  // The questions below, machine-readable, for search and the chatbots
  // that answer from it
  structuredData({
    "@type": "FAQPage",
    mainEntity: QUESTIONS.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: textOf(item.a) },
    })),
  }),
];

const STEPS: [string, React.ReactNode][] = [
  [
    "Add your books.",
    <>
      Scan the barcodes with your phone, or{" "}
      <Link to="/import" className={proseLink}>
        import a spreadsheet
      </Link>{" "}
      with Title and Author columns. Several copies of one book are a class set, and that&apos;s fine.
    </>,
  ],
  [
    "Paste in your class list.",
    "One name a line, on the check-out desk. Students need no accounts and no email.",
  ],
  [
    "Check books out.",
    "Scan a book or type its title, then tap the student's name. It's due back in two weeks, or however long you choose. A barcode reader plugged into a classroom computer works as well as a phone's camera.",
  ],
  [
    "Check them back in.",
    "Tap Take it back next to the book in the list of what's out, or scan it, and it's back on the shelf.",
  ],
  [
    "See what's out.",
    "The desk lists every book that's out, who has it, and what's late. Late books come to your alerts, and to your email if you like.",
  ],
];

// Each answer stands on its own, since search and chatbots quote one
// without the rest of the page
const QUESTIONS: { q: string; a: React.ReactNode }[] = [
  {
    q: "Is it really free?",
    a: (
      <p>
        Yes, for up to {FREE_LIMITS.books} books, or {FREE_LIMITS.sharedBooks} on a shelf you share
        with a colleague, with as many students as you like. There are no ads and no trial that runs
        out. A bigger library is ${PLUS_PRICES.monthly} a month or ${PLUS_PRICES.yearly} a year with{" "}
        <Link to="/pricing" className={proseLink}>
          Stacks Plus
        </Link>
        .
      </p>
    ),
  },
  {
    q: "Do I need a barcode scanner?",
    a: (
      <p>
        No. Your phone&apos;s camera reads the barcode on the back of a book, and you can always type
        the title instead. If you already have a USB barcode scanner, plug it into the classroom
        computer and it works on the check-out desk too.
      </p>
    ),
  },
  {
    q: "Do students need accounts?",
    a: (
      <p>
        No. You check books out to a name on your class list, so students never sign in or give an
        email address.
      </p>
    ),
  },
  {
    q: "Is there anything to install?",
    a: (
      <p>
        No. Stacks is online and works in any browser, on a phone, a tablet or a classroom computer.
        Your library is the same on all of them.
      </p>
    ),
  },
];

export default function ClassroomLibrary() {
  return (
    <GuidePage
      title="A classroom library checkout system that takes a second"
      intro={
        <>
          Classroom libraries lose books the same way: a student takes one home, nobody writes
          it down, and by spring the shelf is half empty. Stacks keeps track of who has which
          book, and checking one out is a scan and a tap. It works on Chromebooks,
          iPads, phones and any classroom computer, and you can share it with a colleague.
        </>
      }
    >
      <GuideSection title="How it works">
        <ol className="space-y-3">
          {STEPS.map(([step, detail], index) => (
            <li key={step} className="flex gap-3">
              <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-stone-100 text-xs font-semibold text-stone-600 dark:bg-stone-800 dark:text-stone-300">
                {index + 1}
              </span>
              <span>
                <strong className="font-semibold text-stone-900 dark:text-stone-100">{step}</strong>{" "}
                {detail}
              </span>
            </li>
          ))}
        </ol>
        <div className="pt-4">
          <ShowcaseDesk />
        </div>
      </GuideSection>

      <GuideSection title="Your students' privacy">
        <p>
          Only the names you type are kept, and they&apos;re seen by you alone, or by a colleague
          you share the shelf with. Students never get an email or an account, and first names or
          initials work fine. At the end of the year, remove a name and its loans go with it. The{" "}
          <Link to="/privacy" className={proseLink}>
            privacy policy
          </Link>{" "}
          has the details.
        </p>
      </GuideSection>

      {QUESTIONS.map((item) => (
        <GuideSection key={item.q} title={item.q}>
          {item.a}
        </GuideSection>
      ))}
    </GuidePage>
  );
}

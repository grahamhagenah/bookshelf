import { Link } from "react-router";
import type { MetaFunction } from "react-router";

import { GuidePage, GuideSection, proseLink } from "~/components/guide";
import { ShowcaseDesk } from "~/components/showcase";
import { FREE_LIMITS, PLUS_PRICES } from "~/plan";
import { seo } from "~/seo";

// For the small lending libraries that run on a shelf and goodwill: a
// café's or a bookshop's lending shelf, a church or office library, a
// neighborhood book club. The check-out desk, a catalog anyone can
// browse, and late books flagged for whoever runs it.

export const meta: MetaFunction = () =>
  seo({
    title: "Software for small and community libraries",
    description:
      "A simple way to run a small lending library in a café, office, church or neighborhood. A catalog people can browse, check-out with a scan, and late books flagged for you. Free to start.",
    path: "/community-library",
  });

const PLACES = [
  ["Cafés and bookshops", "A lending shelf by the window that regulars can borrow from, and bring back next time."],
  ["Offices and coworking spaces", "The books everyone keeps recommending, in one place, with a record of who has them."],
  ["Churches, clubs and community centers", "A shared collection run by volunteers, without a binder at the front desk."],
  ["Neighborhoods and buildings", "The shelf in the lobby or the garage, with a list of what's on it that the whole street can see."],
];

const STEPS: [string, React.ReactNode][] = [
  [
    "Add your books.",
    <>
      Scan the barcodes with your phone, search by title, or{" "}
      <Link to="/import" className={proseLink}>
        import a spreadsheet
      </Link>
      . Covers, authors and descriptions fill themselves in. Two copies of one book are fine.
    </>,
  ],
  [
    "Put the catalog where people can find it.",
    "Your shelf gets its own address, like bookstacks.app/@yourcafe. Print it on a card by the shelf, or put it on your website, and anyone can look through what you have.",
  ],
  [
    "Check books out.",
    "On the check-out desk, scan a book or type its title, then tap the borrower's name or type a new one. Borrowers need no account and no email, and the loan is due back in two weeks, or however long you choose.",
  ],
  [
    "Check them back in.",
    "Tap Take it back next to the book in the list of what's out, or scan it, and it's back on the shelf.",
  ],
  [
    "Know what's out.",
    "The desk lists every book that's out, who has it and when it's due. Late books come to your alerts, and to your email if you like, so you can ask for them back.",
  ],
];

export default function CommunityLibrary() {
  return (
    <GuidePage
      title="A small lending library, without the binder"
      intro={
        <>
          Most little libraries run on a shelf, a notebook and trust. The notebook goes missing,
          nobody remembers who took the good books, and the shelf slowly empties. Stacks keeps the
          catalog and the loans for you, and checking a book out takes a few seconds.
        </>
      }
    >
      <GuideSection title="Made for places like">
        <ul className="grid gap-4 sm:grid-cols-2">
          {PLACES.map(([place, detail]) => (
            <li
              key={place}
              className="rounded-xl border border-stone-200 p-4 dark:border-stone-800"
            >
              <p className="font-semibold text-stone-900 dark:text-stone-100">{place}</p>
              <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">{detail}</p>
            </li>
          ))}
        </ul>
      </GuideSection>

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

      <GuideSection title="Regulars can join, but don't have to">
        <p>
          Anyone can borrow by name. Regulars who make a free Stacks account can add you as a
          friend, ask to borrow a book from your catalog, get a reminder before it&apos;s due, and
          ask for more time when they need it, without you chasing anyone.
        </p>
      </GuideSection>

      <GuideSection title="Run it together">
        <p>
          Share the shelf with a co-owner, a coworker or a fellow volunteer, and you both check books
          in and out and see what&apos;s late. It works in any browser, on a phone behind the counter
          or a computer at the front desk, with nothing to install. A barcode reader plugged into
          that computer works as well as a phone&apos;s camera.
        </p>
      </GuideSection>

      <GuideSection title="Borrowers' privacy">
        <p>
          Only the names you type are kept, and only you and anyone you share the shelf with can see
          them. Borrowers who aren&apos;t on Stacks never get an email from us, and first names or
          initials work fine. The{" "}
          <Link to="/privacy" className={proseLink}>
            privacy policy
          </Link>{" "}
          has the details.
        </p>
      </GuideSection>

      <GuideSection title="What it costs">
        <p>
          Free for up to {FREE_LIMITS.books} books, or {FREE_LIMITS.sharedBooks} on a shelf you
          share. A bigger collection is ${PLUS_PRICES.monthly} a month or ${PLUS_PRICES.yearly} a
          year with{" "}
          <Link to="/pricing" className={proseLink}>
            Stacks Plus
          </Link>
          , with no limit on books or borrowers.
        </p>
      </GuideSection>
    </GuidePage>
  );
}

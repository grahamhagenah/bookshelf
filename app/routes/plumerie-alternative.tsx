import { Link } from "react-router";
import type { MetaFunction } from "react-router";

import { GuidePage, GuideSection, proseLink } from "~/components/guide";
import { ShowcaseBorrow } from "~/components/showcase";
import { FREE_LIMITS } from "~/plan";
import { seo } from "~/seo";

// For people comparing home library apps, Plumerie among them: what the
// two share, what Stacks is built around, and where Plumerie may suit
// them better. What's said of Plumerie is from its own site (December
// 2026); keep it to that, and check it again before changing this page.

export const meta: MetaFunction = () =>
  seo({
    title: "A Plumerie alternative for lending books to friends",
    description:
      "Comparing Stacks and Plumerie: both catalog the books you own and track who's borrowed them. Stacks is built around your friends' shelves, borrow requests and due-date reminders. Free to start.",
    path: "/plumerie-alternative",
  });

const strong = "font-semibold text-stone-900 dark:text-stone-100";

export default function PlumerieAlternative() {
  return (
    <GuidePage
      eyebrow="Plumerie alternative"
      title="A Plumerie alternative built around lending to friends"
      intro={
        <>
          Plumerie and Stacks both keep track of the books you own and who&apos;s
          borrowed them. Where they differ is the lending: Stacks is built so your
          friends are on the same shelves, can ask to borrow a book in a tap, and get
          reminded when it&apos;s due back.
        </>
      }
    >
      <GuideSection title="What they have in common">
        <ul className="list-disc space-y-2 pl-5 marker:text-stone-300 dark:marker:text-stone-600">
          <li>Add books by scanning the barcode or searching by title.</li>
          <li>Record who has each book, including people who aren&apos;t on the app.</li>
          <li>
            A free plan for up to {FREE_LIMITS.books} books, with a paid plan for
            bigger libraries.
          </li>
          <li>A want-to-read list, and an export of everything you&apos;ve added.</li>
        </ul>
      </GuideSection>

      <GuideSection title="What Stacks is built around">
        <ul className="list-disc space-y-2 pl-5 marker:text-stone-300 dark:marker:text-stone-600">
          <li>
            <strong className={strong}>Borrowing, not just lending.</strong> Search
            once and see which friends own a book, then ask to borrow it. They say yes
            or no in a tap, and if it&apos;s out, you can wait in line for it.
          </li>
          <li>
            <strong className={strong}>Reminders that go to the borrower.</strong> A
            due date on every loan, a nudge before it&apos;s due, and a way for them to
            ask for more time, so you never have to be the one chasing.
          </li>
          <li>
            <strong className={strong}>Lend by email or just a name.</strong> Lend to
            someone not on Stacks by their email and they get the reminders too, or
            just write their name down and the reminders come to you.
          </li>
          <li>
            <strong className={strong}>A history for each copy.</strong> Everyone
            who&apos;s borrowed it and for how long, and notes left for the next
            reader, like a penciled line inside the cover.
          </li>
          <li>
            <strong className={strong}>Groups and book clubs.</strong> One link brings
            a club together, with its shared shelves, the book you&apos;re reading and
            when you meet.
          </li>
          <li>
            <strong className={strong}>Works anywhere.</strong> Stacks runs in your
            phone&apos;s or computer&apos;s browser, so friends on Android, iPhone or a
            laptop can all borrow without installing anything.
          </li>
        </ul>
        <div className="pt-4">
          <ShowcaseBorrow />
        </div>
      </GuideSection>

      <GuideSection title="Where Plumerie may suit you better">
        <p>
          Plumerie has an iPhone and iPad app from the App Store, where Stacks is a
          website you can add to your home screen. It organizes books by room and
          shelf, and its free family plan holds more books shared between more people
          than a shared Stacks shelf ({FREE_LIMITS.sharedBooks} books for two). If
          what you mostly want is a tidy catalog of a big home library, with your
          family adding to it, it&apos;s a good choice.
        </p>
        <p>
          If what you want is for the books to move, between you and friends who all
          see each other&apos;s shelves, that&apos;s what Stacks is for.
        </p>
      </GuideSection>

      <GuideSection title="Bringing your books over">
        <p>
          Export your library from Plumerie as a CSV file, then{" "}
          <Link to="/import" className={proseLink}>
            import it into Stacks
          </Link>
          . Stacks reads a spreadsheet&apos;s title, author and ISBN columns, and you
          see what&apos;s coming before anything is added. You can also paste a list,
          one book a line. Coming from Goodreads instead?{" "}
          <Link to="/goodreads-alternative" className={proseLink}>
            Here&apos;s how Stacks compares
          </Link>
          .
        </p>
      </GuideSection>
    </GuidePage>
  );
}

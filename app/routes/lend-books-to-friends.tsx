
import { Link } from "react-router";
import type { MetaFunction } from "react-router";

import { GuidePage, GuideSection, proseLink } from "~/components/guide";
import ShowcaseLending from "~/components/showcase";
import { seo } from "~/seo";

// For people searching for how to lend books without losing them: the
// real problem (asking for a book back is awkward), how Stacks takes it
// off your hands, in specifics, and what to do with a notebook instead

export const meta: MetaFunction = () =>
  seo({
    title: "How to lend books to friends (and get them back)",
    description:
      "Lent books go missing because asking for them back is awkward. Stacks keeps track of who has which book and sends the reminders for you, so you never have to ask.",
    path: "/lend-books-to-friends",
  });

const strong = "font-semibold text-stone-900 dark:text-stone-100";

export default function LendBooksToFriends() {
  return (
    <GuidePage
      title="How to lend books to friends, and actually get them back"
      intro={
        <>
          You lent a friend a book you loved. A year later you&apos;re fairly sure who has
          it, but asking feels petty, so you don&apos;t. That&apos;s how most lent books
          disappear: not taken, just never asked about.
        </>
      }
    >
      <GuideSection title="Stacks does the asking">
        <p>
          When you lend a book on Stacks, it gets a due date, four weeks unless you pick
          something else. Three days before it&apos;s due, your friend gets a reminder from
          Stacks, not from you. If it runs late, they get another. If they need longer, they can
          ask for more time, and you say yes or no in a tap.
        </p>
        <p>
          So the conversation you&apos;d rather not have mostly doesn&apos;t happen. Books come
          back, and nobody had to be the one who brought it up.
        </p>
        <div className="py-2">
          <ShowcaseLending />
        </div>
      </GuideSection>

      <GuideSection title="How it works">
        <ol className="list-decimal space-y-2 pl-5 marker:text-stone-400">
          <li>
            <strong className={strong}>Put your books on a shelf.</strong> Scan the barcodes
            with your phone, search by title, or{" "}
            <Link to="/import" className={proseLink}>
              bring a list over from Goodreads, StoryGraph or a spreadsheet
            </Link>
            .
          </li>
          <li>
            <strong className={strong}>Let friends see it.</strong> Send them your invite link.
            Once they join, they can browse your shelf and ask for a book, which is often how
            the best loans start.
          </li>
          <li>
            <strong className={strong}>Lend it.</strong> Approve their request, or hand a book
            over and note who took it. Pick one to eight weeks.
          </li>
          <li>
            <strong className={strong}>Get it back.</strong> The reminders do their work. When
            it&apos;s home, mark it returned. The book keeps a record of everyone who&apos;s read
            it, and any note they left for the next reader.
          </li>
        </ol>
        <p>
          Lending to someone who won&apos;t sign up, like a neighbor or your mum? Lend it by
          their name. Stacks still keeps the date, and reminds you instead.
        </p>
      </GuideSection>

      <GuideSection title="Rather use a notebook?">
        <p>Three habits do most of the work, app or not:</p>
        <ul className="list-disc space-y-2 pl-5 marker:text-stone-400">
          <li>
            <strong className={strong}>Write down who has it, and when they took it.</strong> The
            book that never comes back is usually the one nobody remembers lending.
          </li>
          <li>
            <strong className={strong}>Say a date when you hand it over.</strong> &ldquo;Back in
            a month?&rdquo; is easy to say then, and much harder to say later.
          </li>
          <li>
            <strong className={strong}>Check in before it&apos;s due, not after.</strong> A
            friendly &ldquo;no rush, just checking&rdquo; ahead of time is easier for both of
            you than chasing a late book.
          </li>
        </ul>
      </GuideSection>

      <GuideSection title="And borrowing from them">
        <p>
          It works the other way too. Search once to see which friends own a book, and ask.
          If it&apos;s out, get in line: you&apos;re next when it comes back, and the reader
          before you can pass it straight to you. Books on your want-to-read list tell you
          when a friend adds them to their shelf.
        </p>
        <p>
          Stacks is free to start and works in your phone&apos;s browser. Coming from
          Goodreads?{" "}
          <Link to="/goodreads-alternative" className={proseLink}>
            Here&apos;s how the two compare
          </Link>
          .
        </p>
      </GuideSection>
    </GuidePage>
  );
}

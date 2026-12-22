import { prisma } from "~/db.server";

// The dashboard's steps from signing up to lending: how many people have
// reached each, so it shows where they stop. Counted like the rest of
// Trends: no demos, waiting invites, name-only people, admins or test
// accounts, and a friend or a loan with one of those last two isn't one.

const notOurs = { isAdmin: false, testAccount: false } as const;
const customer = { ...notOurs, demoGroup: null, invitedAt: null, nameOnly: false } as const;

const SHELF_GOAL = 10;
const DAY = 24 * 60 * 60 * 1000;
export const RECENT_DAYS = 60;

export async function getFirstLoanSteps(now = Date.now()) {
  const [people, loans] = await Promise.all([
    prisma.user.findMany({
      where: customer,
      select: {
        id: true,
        householdId: true,
        createdAt: true,
        shelfNudgeSentAt: true,
        friendNudgeSentAt: true,
        _count: { select: { books: true } },
        // Someone they share a shelf with isn't someone to lend to
        following: { where: notOurs, select: { householdId: true } },
      },
    }),
    prisma.lendingHistory.findMany({
      where: { book: { user: notOurs }, borrower: notOurs },
      select: { borrowerId: true, book: { select: { userId: true } } },
    }),
  ]);

  // A shared shelf's books, friends and loans are everyone's on it
  const shelfOf = new Map(people.map((person) => [person.id, person.householdId ?? person.id]));
  const books = new Map<string, number>();
  const befriended = new Set<string>();
  for (const person of people) {
    const shelf = person.householdId ?? person.id;
    books.set(shelf, (books.get(shelf) ?? 0) + person._count.books);
    if (person.following.some((friend) => !friend.householdId || friend.householdId !== person.householdId))
      befriended.add(shelf);
  }
  const lent = new Map<string, number>();
  const borrowed = new Map<string, number>();
  const add = (counts: Map<string, number>, key: string) => counts.set(key, (counts.get(key) ?? 0) + 1);
  for (const loan of loans) {
    const shelf = shelfOf.get(loan.book.userId);
    if (shelf) add(lent, shelf);
    add(borrowed, loan.borrowerId);
  }

  const standing = people.map((person) => {
    const shelf = person.householdId ?? person.id;
    return {
      joined: person.createdAt.getTime(),
      shelfNudged: person.shelfNudgeSentAt !== null,
      friendNudged: person.friendNudgeSentAt !== null,
      books: books.get(shelf) ?? 0,
      friend: befriended.has(shelf),
      loans: (lent.get(shelf) ?? 0) + (borrowed.get(person.id) ?? 0),
    };
  });
  type Standing = (typeof standing)[number];
  const steps: [string, (person: Standing) => boolean][] = [
    ["Signed up", () => true],
    ["Added a book", ({ books }) => books > 0],
    [`Have ${SHELF_GOAL} books`, ({ books }) => books >= SHELF_GOAL],
    ["Have a friend", ({ friend }) => friend],
    ["Lent or borrowed", ({ loans }) => loans > 0],
    ["Did it again", ({ loans }) => loans > 1],
  ];
  const recent = standing.filter(({ joined }) => joined >= now - RECENT_DAYS * DAY);
  const shelfNudged = standing.filter((person) => person.shelfNudged);
  const friendNudged = standing.filter((person) => person.friendNudged);

  return {
    recentDays: RECENT_DAYS,
    steps: steps.map(([label, reached]) => ({
      label,
      all: standing.filter(reached).length,
      recent: recent.filter(reached).length,
    })),
    // Each went only to people who hadn't got there yet, so anyone who has
    // now did so since the email
    emails: [
      {
        label: "Fewer than ten books",
        sent: shelfNudged.length,
        since: shelfNudged.filter(({ books }) => books >= SHELF_GOAL).length,
        did: "now have ten",
      },
      {
        label: "Books but no friends",
        sent: friendNudged.length,
        since: friendNudged.filter(({ friend }) => friend).length,
        did: "now have a friend",
      },
    ],
  };
}

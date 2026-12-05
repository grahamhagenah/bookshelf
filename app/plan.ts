// The free plan's limits and Plus's prices, shared by the server and the
// pages that explain them

// A shelf shared with someone you live with holds two people's books
export const FREE_LIMITS = { books: 100, sharedBooks: 200 };

export const freeBookLimit = (shared: boolean) =>
  shared ? FREE_LIMITS.sharedBooks : FREE_LIMITS.books;

// How full a free shelf is before the dashboard counts it as close to
// the limit
export const NEAR_LIMIT_SHARE = 0.7;

// Changing these changes what checkout charges from then on (see
// priceFor in billing.server.ts); anyone already subscribed keeps the price
// they signed up at
export const PLUS_PRICES = { monthly: 4, yearly: 36 };

// What paying for a year saves on twelve months, as a whole percent
export const YEARLY_SAVING = Math.round(
  (1 - PLUS_PRICES.yearly / (PLUS_PRICES.monthly * 12)) * 100,
);

// What someone sees when they reach a limit
export const LIMIT_MESSAGES = {
  books: `Your shelf holds ${FREE_LIMITS.books} books on the free plan, ${FREE_LIMITS.sharedBooks} when you share it with someone you live with. Stacks Plus lifts the limit.`,
};

export const UPGRADE_PATH = "/account#plan";

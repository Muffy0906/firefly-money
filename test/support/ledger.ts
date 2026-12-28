// A small made-up set of books with everything that has ever made two pages disagree: a second and a third currency, payments
// with the amount in another currency noted on them, parts in different categories, refunds (linked, unlinked, partial, for an
// earlier month, bigger than what was spent), one-offs, transfers between currencies, loans, a closed account, an account
// left out of net worth, adjustments, dates still to come and the first and last day of a month.
// Every name and amount is invented. test/support/realfirefly.ts answers from it the way Firefly III does.

export const NOW = '2026-12-28T12:00:00';
export const MAIN = 'USD', RATES: Record<string, number> = { INR: 83.37, EUR: 0.9173 };      // 1 USD is this much
export type BookAccount = { key: string, name: string, type: 'asset' | 'loan' | 'debt', role?: string, currency: string, opening?: number, netWorth?: false, closed?: true };
export const ACCOUNTS: BookAccount[] = [
  { key: 'chk', name: 'Everyday Checking', type: 'asset', role: 'defaultAsset', currency: 'USD', opening: 4000 },
  { key: 'sav', name: 'Rainy Day Savings', type: 'asset', role: 'savingAsset', currency: 'USD', opening: 9000 },
  { key: 'card', name: 'Blue Card', type: 'asset', role: 'ccAsset', currency: 'USD' },
  { key: 'rup', name: 'Rupee Account', type: 'asset', role: 'defaultAsset', currency: 'INR', opening: 250000 },
  { key: 'eur', name: 'Euro Wallet', type: 'asset', role: 'cashWalletAsset', currency: 'EUR', opening: 800 },
  { key: 'pot', name: 'Shared Pot', type: 'asset', role: 'sharedAsset', currency: 'USD', opening: 500, netWorth: false },
  { key: 'old', name: 'Old Bank', type: 'asset', role: 'defaultAsset', currency: 'USD', opening: 300, closed: true },
  { key: 'car', name: 'Car Loan', type: 'loan', currency: 'USD', opening: -7000 },
  { key: 'fam', name: 'Kitchen Loan', type: 'debt', currency: 'INR', opening: -500000 },
];
// One part. from and to are keys above, or the name of a shop or an employer. amount is in the paying account's currency
// (the receiving one's for income); also: the same money in another currency, as noted on it
export type Part = { amount: number, what: string, cat?: string, budget?: string, tags?: string[], also?: [number, string], from?: string, to?: string };
export type Entry = { on: string, type: 'withdrawal' | 'deposit' | 'transfer', from: string, to: string, parts: Part[], title?: string, refunds?: string, id?: string };

const one = (on: string, type: Entry['type'], from: string, to: string, amount: number, what: string, cat?: string, more: Partial<Part> & { refunds?: string, id?: string } = {}): Entry => {
  const { refunds, id, ...part } = more;
  return { on, type, from, to, parts: [{ amount, what, ...(cat ? { cat } : {}), ...part }], ...(refunds ? { refunds } : {}), ...(id ? { id } : {}) };
};
const out = (on: string, from: string, to: string, amount: number, cat?: string, more: Parameters<typeof one>[7] = {}) => one(on, 'withdrawal', from, to, amount, to, cat, more);
const into = (on: string, from: string, to: string, amount: number, cat?: string, more: Parameters<typeof one>[7] = {}) => one(on, 'deposit', from, to, amount, from, cat, more);
const move = (on: string, from: string, to: string, amount: number, more: Parameters<typeof one>[7] = {}) => one(on, 'transfer', from, to, amount, 'Moved', undefined, more);

const MONTHS = ['2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];
export const BUDGETS = [{ name: 'Food', limit: 420 }, { name: 'Fun', limit: 150 }, { name: 'Home', limit: 1200 }];
export const BOOKS: Entry[] = [
  // Every month: pay, rent on the 1st, a subscription, groceries, eating out, a card payment, savings, and the rupee side of life
  ...MONTHS.flatMap((m, i): Entry[] => [
    into(m + '-01', 'Harbor Works', 'chk', 2600.4 + i, 'Pay'),
    into(m + '-15', 'Harbor Works', 'chk', 2600.4 + i, 'Pay'),
    out(m + '-01', 'chk', 'Willow Court', 1050, 'Rent', { budget: 'Home' }),
    out(m + '-04', 'card', 'Moonbeam TV', 13.99, 'Subscriptions', { tags: ['Streaming'] }),
    out(m + '-06', 'card', 'Fern Market', 61.17 + i * 1.31, 'Groceries', { budget: 'Food' }),
    out(m + '-20', 'chk', 'Fern Market', 48.05 + i * .77, 'Groceries', { budget: 'Food' }),
    out(m + '-12', 'card', 'Noodle Barn', 23.6 + i, 'Eating out', { budget: 'Food', tags: ['Friends'] }),
    out(m + '-09', 'rup', 'Chai Corner', 1234.5 + i * 11, 'Eating out', { budget: 'Food' }),                             // all of it in rupees
    out(m + '-10', 'chk', 'Sunny School', 180.25, 'School', { also: [15000, 'INR'] }),                                   // paid in dollars, the bill was in rupees
    out(m + '-17', 'rup', 'Lotus Tailor', 2501, 'Clothes', { also: [31.4, 'USD'] }),                                     // paid in rupees, the dollars it came to noted on it
    out(m + '-18', 'eur', 'Alpine Books', 21.35, undefined, { also: [1950, 'INR'] }),                                    // neither is the main currency, and no category
    move(m + '-25', 'chk', 'sav', 200),
    move(m + '-26', 'chk', 'card', 95),
    move(m + '-27', 'chk', 'rup', 120, { also: [9950, 'INR'] }),
    out(m + '-21', 'chk', 'car', 210, 'Car', { what: 'Car payment' }),                                                  // Firefly keeps paying off a loan as an expense
    into(m + '-28', 'Tiny Bank', 'sav', 6.2 + i * .1),                                                                   // no category
  ]),
  // One receipt in three parts: two categories, a budget on only one of them, and a part with nothing
  { on: '2026-12-05', type: 'withdrawal', from: 'card', to: 'Corner Mall', title: 'Corner Mall run', parts: [
    { amount: 41.99, what: 'Lamp', cat: 'Household', budget: 'Home', tags: ['Gifts'] }, { amount: 18.4, what: 'Snacks', cat: 'Groceries', budget: 'Food' }, { amount: 5.5, what: 'Bag' }] },
  { on: '2026-11-08', type: 'withdrawal', from: 'card', to: 'Corner Mall', title: 'Corner Mall run', parts: [
    { amount: 90, what: 'Chair', cat: 'Household', budget: 'Home', also: [7600, 'INR'] }, { amount: 12.25, what: 'Fruit', cat: 'Groceries', budget: 'Food' }] },
  // Pay in two parts, to one account
  { on: '2026-12-11', type: 'deposit', from: 'Side Gig', to: 'chk', title: 'Side work', parts: [{ amount: 300, what: 'Design', cat: 'Freelance' }, { amount: 45.5, what: 'Costs back', cat: 'Expenses back' }] },
  // Two tags on one purchase, and a shop paid from two accounts
  out('2026-12-13', 'card', 'Pixel Arcade', 64, 'Fun', { budget: 'Fun', tags: ['Friends', 'Gifts'] }),
  out('2026-12-14', 'chk', 'Pixel Arcade', 36, 'Fun', { budget: 'Fun' }),
  // Refunds: part of a purchase and linked to it, for one a month earlier, not linked, and more than that category spent
  out('2026-12-07', 'card', 'Tent City', 320, 'Outdoors', { budget: 'Fun', id: 'tent' }),
  into('2026-12-19', 'Tent City', 'card', 80, 'Outdoors', { what: 'Refund: Tent City', tags: ['Refund'], refunds: 'tent' }),
  out('2026-11-22', 'card', 'Shoe Barn', 140, 'Shoes', { id: 'shoes' }),
  into('2026-12-03', 'Shoe Barn', 'card', 140, 'Shoes', { what: 'Refund: Shoe Barn', tags: ['Refund'], refunds: 'shoes' }),
  into('2026-12-16', 'Fern Market', 'chk', 9.75, 'Groceries', { what: 'Refund: Fern Market', tags: ['Refund'] }),
  into('2026-12-17', 'Chai Corner', 'rup', 400, 'Eating out', { what: 'Refund: Chai Corner', tags: ['Refund'] }),          // in rupees
  // Income in another currency, with and without the dollars it came to
  into('2026-12-08', 'Mango Client', 'rup', 42000, 'Freelance'),
  into('2026-12-09', 'Lemon Client', 'eur', 350, 'Freelance', { also: [402.5, 'USD'] }),
  // A big one-off
  out('2026-12-10', 'sav', 'Laptop Land', 1499, 'Computers', { tags: ['One-off'] }),
  // The first and the last day of a month, one still to come, and a loan paid in rupees
  out('2026-11-30', 'chk', 'Late Diner', 33.33, 'Eating out', { budget: 'Food' }),
  out('2026-12-30', 'chk', 'Party Shop', 75, 'Fun', { budget: 'Fun' }),
  out('2026-12-21', 'rup', 'fam', 20000, 'Loan payments', { what: 'Kitchen loan payment' }),
  out('2026-12-22', 'chk', 'fam', 240, 'Loan payments', { what: 'Kitchen loan payment', also: [20000, 'INR'] }),
  // Interest charged to the loan, money out of the closed account, the shared pot and a transfer from euros to rupees
  out('2026-12-23', 'car', 'Loan Office', 35.1, 'Interest'),
  out('2026-12-02', 'old', 'Closing Desk', 25, 'Fees'),
  move('2026-12-02', 'old', 'chk', 275),
  out('2026-12-15', 'pot', 'Picnic Hut', 30, 'Fun'),
  move('2026-12-24', 'eur', 'rup', 50, { also: [4540, 'INR'] }),
  // The same thing twice in a day, and an amount with nothing but cents
  out('2026-12-18', 'card', 'Bus Line', 2.1, 'Travel'), out('2026-12-18', 'card', 'Bus Line', 2.1, 'Travel'), out('2026-12-18', 'card', 'Bus Line', .05, 'Travel'),
];

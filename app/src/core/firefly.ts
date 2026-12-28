/* What Firefly III answers, as far as Money reads it. Types only, nothing here runs: a field that is misspelled, or used as a number
   when Firefly sends text, now stops npm run check instead of showing a wrong total.
   - Amounts are text ("12.50"): read them with num() or, for another currency, inPrimary().
   - A field marked ? isn't always there (older versions leave some out), and one that can be null is empty in Firefly.
   - The app's own shapes (Account, Group, Split…) are made from these in core/lists.ts and core/feed.ts. */

// Every row of a list has an id, and its fields in attributes
export type Row<T> = { id: string, type?: string, attributes: T };
export type At<R extends Row<unknown>> = R['attributes'];      // just the fields: At<FFBill>
// One page of a list, and a single thing
export type Page<T> = { data: T[], meta?: { pagination?: { total: number, count?: number, per_page?: number, current_page?: number, total_pages?: number } } };
export type One<T> = { data: T };
// A list as it comes: the rows themselves (an insight), or a page of them. arr() in core/base.ts takes the rows out
export type Listed<T> = T[] | { data?: T[] | null } | null | undefined;

type Text = string | null;
export type FFAccount = Row<{
  name: string, type?: string, account_role?: Text, active?: boolean, include_net_worth?: boolean, currency_code?: Text, notes?: Text, account_number?: Text, iban?: Text, bic?: Text, virtual_balance?: Text, latitude?: number | Text, longitude?: number | Text, zoom_level?: number | null, order?: number | null,
  current_balance?: Text, current_balance_date?: Text, opening_balance?: Text, opening_balance_date?: Text, credit_card_type?: Text, monthly_payment_date?: Text,
  liability_type?: Text, liability_direction?: Text, interest?: Text, interest_period?: Text, current_debt?: Text, debt_amount?: Text,
}>;
// One part of a transaction. Every transaction is a group of one or more
export type FFSplit = {
  transaction_journal_id: string, type: string, date: string, amount: string, description: string, currency_code?: Text, foreign_amount?: Text, foreign_currency_code?: Text,
  source_id?: Text, source_name?: Text, source_type?: Text, source_balance_after?: Text, destination_id?: Text, destination_name?: Text, destination_type?: Text, destination_balance_after?: Text,
  category_id?: Text, category_name?: Text, budget_id?: Text, budget_name?: Text, bill_id?: Text, bill_name?: Text, tags?: string[], notes?: Text, reconciled?: boolean,
  latitude?: number | Text, longitude?: number | Text, recurrence_id?: Text, external_url?: Text, internal_reference?: Text, has_attachments?: boolean,
  interest_date?: Text, book_date?: Text, process_date?: Text, due_date?: Text, payment_date?: Text, invoice_date?: Text,
};
export type FFGroup = Row<{ group_title?: Text, created_at?: string, updated_at?: string, transactions?: FFSplit[] }>;
export type FFCategory = Row<{ name: string, notes?: Text }>;
// What was spent, one row for each currency, as a negative amount
export type FFSpent = { sum: string, currency_code?: string };
export type FFBudget = Row<{ name: string, active?: boolean, notes?: Text, order?: number, spent?: FFSpent[] | null, auto_budget_type?: Text, auto_budget_period?: Text, auto_budget_amount?: Text }>;
export type FFLimit = Row<{ budget_id: string, amount: string, currency_code?: Text, start?: string, end?: string, spent?: FFSpent[] | Text, notes?: Text }>;
export type FFAvailable = Row<{ amount: string, currency_code?: Text, start?: string, end?: string }>;
// A charge that paid a bill: amount is in the bill's currency, foreign_amount in the other one
export type FFPaid = { transaction_group_id: string, transaction_journal_id: string, date: string, amount?: Text, currency_code?: Text, foreign_amount?: Text, foreign_currency_code?: Text };
export type FFBill = Row<{
  name: string, amount_min: string, amount_max: string, amount_avg?: Text, currency_code?: Text, date: string, end_date?: Text, extension_date?: Text, repeat_freq: string, skip?: number,
  active?: boolean, notes?: Text, object_group_title?: Text, next_expected_match?: Text, pay_dates?: string[] | null, paid_dates?: FFPaid[] | null,
}>;
export type FFPiggy = Row<{
  name: string, target_amount?: Text, current_amount?: Text, left_to_save?: Text, save_per_month?: Text, start_date?: Text, target_date?: Text, active?: boolean, notes?: Text, object_group_title?: Text, currency_code?: Text,
  accounts?: { id?: string, account_id?: string, name?: string, account_name?: string, current_amount?: Text }[], account_id?: string, account_name?: string,
}>;
export type FFPiggyEvent = Row<{ created_at?: string, date?: string, amount: string, currency_code?: Text, transaction_journal_id?: Text }>;
export type FFTag = Row<{ tag: string, date?: Text, description?: Text }>;
export type FFCurrency = Row<{ code: string, name: string, symbol: string, decimal_places?: number, enabled?: boolean, primary?: boolean, default?: boolean, native?: boolean }>;
export type FFRecurrence = Row<{
  title: string, type: string, description?: Text, active?: boolean, apply_rules?: boolean, notes?: Text, first_date?: string, repeat_until?: Text, nr_of_repetitions?: number | null,
  repetitions?: { type: string, moment: string, skip?: number, weekend?: number, description?: string, occurrences?: string[] }[], transactions?: (Partial<FFSplit> & { id?: string, piggy_bank_id?: string | null })[],
}>;
// One line of a rule: what it looks at, or what it does
export type FFRuleLine = { id?: string, type: string, value: Text, prohibited?: boolean, active?: boolean, stop_processing?: boolean, order?: number };
export type FFRule = Row<{
  title: string, rule_group_id: string, description?: Text, order?: number, active?: boolean, strict?: boolean, stop_processing?: boolean, trigger: string, triggers: FFRuleLine[], actions: FFRuleLine[],
}>;
export type FFRuleGroup = Row<{ title: string, description?: Text, order?: number, active?: boolean }>;
export type FFLinkType = Row<{ name: string, inward: string, outward: string, editable?: boolean }>;
export type FFLink = Row<{ link_type_id: string, inward_id: string, outward_id: string, notes?: Text }>;
export type FFAttachment = Row<{ filename: string, title?: Text, mime?: string, size?: number, notes?: Text, md5?: string, download_url?: string, attachable_type?: string, attachable_id?: string }>;
export type FFWebhook = Row<{ title: string, active?: boolean, url: string, secret?: string, trigger?: string, triggers?: string[], response?: string, responses?: string[], delivery?: string, deliveries?: string[] }>;
export type FFRate = Row<{ rate: string, date: string, from_currency_code?: string, to_currency_code?: string, from?: string, to?: string }>;
export type FFPreference = Row<{ name: string, data: unknown }>;
export type FFAbout = One<{ version: string, api_version?: string, php_version?: string, os?: string, driver?: string }>;
// One line of an /insight/… answer: a total, or what was spent or earned with a payee, in a category… There is one for each currency
export type FFTotal = { difference?: string, difference_float?: number, currency_code?: string };
export type FFInsight = FFTotal & { id: string, name: string };
// The figures of /summary/basic, by name ("net-worth-in-USD")
export type FFSummary = Record<string, { monetary_value: number | string, currency_code?: string }>;

// The rows of each list, by its path
export interface FFLists {
  '/accounts': FFAccount, '/transactions': FFGroup, '/search/transactions': FFGroup, '/categories': FFCategory, '/budgets': FFBudget, '/budget-limits': FFLimit, '/available-budgets': FFAvailable,
  '/bills': FFBill, '/piggy-banks': FFPiggy, '/tags': FFTag, '/currencies': FFCurrency, '/recurrences': FFRecurrence, '/rules': FFRule, '/rule-groups': FFRuleGroup, '/link-types': FFLinkType,
  '/webhooks': FFWebhook, '/exchange-rates': FFRate,
}

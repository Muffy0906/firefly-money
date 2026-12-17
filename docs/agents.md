# AI agent access (optional)

Money can let your own AI agents (Claude, ChatGPT, scripts, anything that speaks MCP or HTTP) read and change your Firefly III data through the same server the app uses. **It is off by default**: until you switch it on in Settings → AI agents, `/agent/*` answers 404 and no token is checked.

## Turn it on

1. Settings → **AI agents** → switch on **Let AI agents use Money**.
2. Open **Tokens**, name the agent, pick **Read only** or **Read and change**, and tap **Make token**. Copy it right away: it is shown once, and Money keeps only a hash of it.
3. Give the agent the address `https://<your-money>/agent/mcp` and the token.

Claude Code:

```bash
claude mcp add --transport http money https://money.example.com/agent/mcp \
  --header "Authorization: Bearer mfa_yourtoken"
```

Any other MCP client that supports HTTP servers takes the same address and an `Authorization: Bearer …` header. The address has to be reachable from where the agent runs: outside your home network, use a VPN or a reverse proxy with HTTPS (tokens travel in a header, so don't use plain HTTP over the internet).

Tokens live in `/data/agent.json` (the volume the compose file mounts), so they survive updates. Changing `DASH_PASSWORD` or `FIREFLY_TOKEN` makes every agent token stop working, like the Apple Pay key.

## What agents can do

Nine MCP tools. A read-only token sees only the first five.

| Tool | Does |
| --- | --- |
| `money_overview` | Firefly's summary for a period plus every asset and liability account with its balance. A good first call. |
| `money_list` | List accounts, transactions, budgets, categories, bills, piggy banks, recurring transactions, rules, rule groups, tags or currencies, with filters (`start`, `end`, `type`, `page`, `limit`). `id` + `sub` reads a list inside one item: an account's transactions, a budget's limits, a piggy bank's events. |
| `money_get` | One item in full. |
| `money_search` | Firefly's transaction search syntax (`category_is:Groceries amount_more:50`). |
| `money_insights` | Totals for a period grouped by category, budget, tag, bill, account or in total, for expenses, income or transfers. |
| `money_add_transaction` | Quick add: amount, description, your account, optional payee, date, category, budget, tags, notes. Rules run on it. |
| `money_create` | Create anything above (and budget limits) in Firefly's own format. |
| `money_update` | Change an item; send only the fields to change. |
| `money_delete` | Delete an item. Needs `confirm: true`, so the agent has to ask you first. |

This covers everything stored in Firefly. Views the app works out in your browser (forecast, scorecard, predictions, Year in Money) aren't tools of their own; an agent gets the data underneath them and can reason over it.

The same resources are available as plain HTTP at `/agent/api/v1/<resource>` (for example `GET /agent/api/v1/accounts/1/transactions?limit=20`), with the same token and the same rules: reads for any token, `POST`/`PUT`/`DELETE` only for read-write tokens.

## Safety

- **Off means off.** Nothing is exposed and no token is looked at until you switch it on; switching it off closes it again at once.
- **Separate credentials.** Agents never get the Firefly token (it stays on the server) or your sign-in. Each agent has its own token, so removing one doesn't affect the others (up to 10).
- **Scopes.** A read-only token can't change anything, over MCP or HTTP.
- **Allowlist.** Only the resources above can be reached. Users, your Firefly profile and API tokens, webhooks and the like are out of reach. Currencies are read-only.
- **Limits.** 2 requests a second per client address (nginx `limit_req`), and at most 30 changes a minute per token.
- **Same code paths as the app.** Every change goes through the same gateway to Firefly as the app's own edits. When an agent changes something, the app notices on its next request (the server sends a counter in `X-Money-Agent`) and refreshes what it had saved, just as after an edit you made yourself.
- **Audit log.** Settings → AI agents → *What agents changed* lists the last 100 changes: which token, which tool, which kind of item and whether Firefly accepted it. Amounts and descriptions are never logged. It is kept in `/data/agent-log.json`.

An agent holding a read-write token can do what you can do in Firefly, including deleting data. Give agents read-only tokens unless they need to change things, and back up Firefly as you would anyway.

## The online demo

The demo shows the same Settings panel on made-up data, and its **Try it** button runs the real tool code on the demo data in your browser. Nothing is exposed: the demo has no server.

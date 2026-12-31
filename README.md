# Money: a modern frontend for Firefly III

[![Latest release](https://img.shields.io/github/v/release/Muffy0906/firefly-money)](https://github.com/Muffy0906/firefly-money/releases)
[![Smoke test](https://github.com/Muffy0906/firefly-money/actions/workflows/smoke-test.yml/badge.svg)](https://github.com/Muffy0906/firefly-money/actions/workflows/smoke-test.yml)
[![Docker image](https://img.shields.io/badge/image-ghcr.io%2Fmuffy0906%2Ffirefly--money-blue?logo=docker&logoColor=white)](https://github.com/Muffy0906/firefly-money/pkgs/container/firefly-money)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

**A fast, phone-first front end for [Firefly III](https://www.firefly-iii.org/).** Add a transaction in one line, log every Apple Pay tap automatically from your iPhone, and see what's safe to spend until payday. It runs beside your existing Firefly, in one small container, and your data never leaves your server.

**[Try the live demo →](https://muffy0906.github.io/firefly-money/)** It runs in your browser with made-up data: nothing to install, no sign-in.

**Quick start**

```bash
mkdir money && cd money
curl -O https://raw.githubusercontent.com/muffy0906/firefly-money/main/docker-compose.yml
curl -o .env https://raw.githubusercontent.com/muffy0906/firefly-money/main/.env.example   # set FIREFLY_URL, FIREFLY_TOKEN, DASH_PASSWORD
docker compose up -d   # then open http://<your-server>:8090
```

**Highlights:** many themes, including a live-sky one · English, Spanish, German, Italian, French and Chinese (Simplified and Traditional) · installable on iPhone and Android · [Apple Pay auto-logging](docs/apple-pay.md) · plain-words quick add · forecast and what-ifs · monthly reports and Year in Money · no database, no AI, no cloud. It doesn't change or replace Firefly; stop using it any time.

It's a small static web app (TypeScript bundled into one script) served by a small Node gateway in one container (`gateway/`, no dependencies). The gateway only signs you in and passes calls to Firefly III; the data stays in Firefly.

![Overview as the demo opens](docs/screenshots/overview.png)

<p>
  <img src="docs/screenshots/overview-charts.png" width="49%" alt="Budgets, upcoming bills, insights and cash flow on the Overview">
  <img src="docs/screenshots/quick-add.png" width="49%" alt="Natural-language quick add">
</p>
<p>
  <img src="docs/screenshots/phone-overview.png" width="24%" alt="Phone overview">
  <img src="docs/screenshots/phone-overview-charts.png" width="24%" alt="Phone overview: spending by category, budgets and upcoming bills">
  <img src="docs/screenshots/phone-transactions.png" width="24%" alt="Phone transactions">
  <img src="docs/screenshots/phone-edit-sheet.png" width="24%" alt="Phone edit sheet">
</p>

*Screenshots use the built-in demo data (all names and amounts are made up), in the theme and layout a fresh install opens in. The [live demo](https://muffy0906.github.io/firefly-money/) shows more of the Overview’s cards and holds thirty years of history.*

### One page in each theme

Press **Change** next to Theme in Settings → Appearance: the app shrinks into a frame with every theme along its bottom edge, plus your own colors, so you can try them on any page. Auto follows your system's light or dark mode. **Interstellar** is a live sky behind dark glass cards: sun, moon, stars, and optionally your local weather. The pages below show a few of them.

| | | |
|:-:|:-:|:-:|
| <img src="docs/screenshots/theme-glass-transactions.png" alt="Transactions in the Liquid glass neon theme"><br>Transactions · Liquid glass neon | <img src="docs/screenshots/theme-light-reports.png" alt="Reports in the Calm light theme"><br>Reports · Calm light | <img src="docs/screenshots/theme-dark-forecast.png" alt="Forecast in the Calm dark theme"><br>Forecast · Calm dark |
| <img src="docs/screenshots/theme-carbon-budgets.png" alt="Budgets in the Carbon neon theme"><br>Budgets · Carbon neon | <img src="docs/screenshots/theme-midnight-bills.png" alt="Bills in the Midnight theme"><br>Bills · Midnight | <img src="docs/screenshots/theme-neon-ask.png" alt="A question answered in the search, in the Neon theme"><br>Ask in the search · Neon |
| <img src="docs/screenshots/theme-ocean-piggy.png" alt="Piggy banks in the Ocean theme"><br>Piggy banks · Ocean | <img src="docs/screenshots/theme-sunrise-scorecard.png" alt="Money scorecard in the Sunrise theme"><br>Money scorecard · Sunrise | <img src="docs/screenshots/theme-forest-year.png" alt="Year in Money in the Forest theme"><br>Year in Money · Forest |
| <img src="docs/screenshots/theme-nord-todo.png" alt="To do in the Nord theme"><br>To do · Nord | <img src="docs/screenshots/theme-rose-categories.png" alt="Categories in the Rosé theme"><br>Categories · Rosé | <img src="docs/screenshots/theme-frosted-accounts.png" alt="Accounts in the Frosted glass theme"><br>Accounts · Frosted glass |

## Why Money?

Firefly III is a great engine for your finances. Money is a faster, friendlier way to use it every day:

- **Built for your phone as much as your desktop:** bottom tabs, swipe gestures, bottom sheets, and installable as an app.
- **Add a transaction in one line:** type `coffee 5.40 amex yesterday` and it fills in the rest, including the category from last time.
- **Answers at a glance:** how much is safe to spend until payday, which categories are running hot this month, and which bills are coming up.
- **Nothing to migrate:** it uses your existing Firefly data and works alongside Firefly's own interface. Stop using it any time.
- **One small container:** no database, and a small server with no dependencies. Your Firefly token stays on the server.

## Features

**Everyday use**
- **Focus mode:** one switch at the top of Settings (or `Focus mode` in the search) pares every page down to its key numbers, their trend and one or two short lists. It works with every theme, stays on this device, and switching it off brings your own layout back as it was.
- **Right-click menus:** right-click (on a phone, touch and hold) a transaction, account, budget, bill, goal or card for its actions. Text fields keep the browser's menu, and Shift + right-click always shows it.
- **Overview:** net worth, spending by category against last month, budgets, balances with 30-day sparklines, loans, upcoming bills, top payees, income sources, piggy banks, cash flow, a daily-spending calendar and a money-flow chart.
- **Money scorecard and Habits:** a personality card and six rating cards for how you handle money, plus a Habits page. Add them from Customize; the scorecard can be shared as an image.
- **Activity in 3D:** tap the activity grid to open it in 3D in a slide-in drawer.
- **Languages:** English by default, plus Spanish, German, Italian, French, and Simplified and Traditional Chinese, picked in Settings → General → Language. Catalogs load only when chosen. Translations are community-contributed (see Contributing).
- **Insight cards:** short notes like "Dining is 46% above usual", "Groceries budget may run out around the 24th" or "Card payment due in 4 days". They compare this month with the same point in each of the last three months.
- **Customizable dashboard:** place cards anywhere as freeform tiles that snap to a fine grid (24 columns) and resize them by the corner, make them full width, or hide them. Start from 1 to 4 columns (or Auto), turn the net-worth summary and alerts on or off. A new Overview starts with six cards (Alerts, Safe to spend, Where it went, Budgets, Coming up, Cash flow); the rest wait under Customize → Add cards: Net worth, balances, loans, Daily spending, Money flow, Top payees, Income sources, Savings goals, Recent transactions, and the charts **Spending pace** (this month's running total against last month, day by day, and where it's heading), **Savings rate** (the share of each month's income you kept) and **Category trends** (your biggest categories month by month, against their usual). Cards that are off aren't fetched, so a calmer Overview also loads faster. Each card has its own settings (⚙): how many recent transactions, categories or payees to show, whether to list closed accounts, paid-off loans or reached goals, how far ahead to look for bills, and how many months the cash-flow chart covers. The layout and settings are saved in Firefly, so it follows you to every device (see **Sync between devices** below).
- **Payees and income sources:** the Accounts tabs show how much went to each payee, or came from each income source, in the month picked at the top (or all time), busiest first. Each payee's page sums up its last twelve months: total, per month, typical charge, how often, a bar per month, its categories and the bill it pays.
- **Logos:** well-known shops, banks and services show their logo (Walmart, Chase, Netflix…) instead of initials. Money has their websites built in, and you can type the website of any other payee in its settings; a payee it doesn’t know is never looked up. Your Money server fetches the logo from DuckDuckGo’s icon service and caches it for a month (`/api/logo/`), so the browser never contacts another site. Turn it off in Settings → Logos.
- **Safe-to-spend forecast:** detects your paydays and subtracts upcoming bills, recurring transactions, card payoffs and loan payments.
- **What-ifs:** try a purchase, a raise or a new subscription (once, monthly or every two weeks) on the Forecast page and see the balance with and without it.
- **Forecast range and accuracy:** look 30 days to a year ahead, with a careful-to-hopeful band (careful: only steady paychecks arrive and bills run 10% higher). Each day the forecast notes the balance it expects 30 days out and later shows how close it came.
- **Months that start on payday:** Settings → Budgets & totals sets the day a month starts (the 1st to the 28th). Budgets, the Overview, insights and reports all use it.
- **Budget pace:** each budget shows where today falls in the month, whether spending is on pace, and when it may run out. The warning level (85% by default) is in Settings.
- **Ask:** type a plain question into the search, like "why did I spend more this month?", "which bills are due before payday?" or "how much did I spend on groceries this year?". It is answered right there from your data, with how it was worked out and links to the transactions. It uses no AI; questions it doesn't know become a search.
- **Bills calendar:** the Bills page can show the month as a calendar, with each bill on the day it was paid or is due, and totals for paid, still due and overdue.
- **Monthly reports:** Reports opens on this month and steps back through the others: a few sentences on what stood out, what came in and went out against a usual month, where the money went (by category, budget, tag or payee) and where it came from, the biggest purchases, new payees, payees you spent more or less at, bills, and the change in net worth. Longer periods work too.
- **Year in Money:** your year as a story of full-screen cards (Reports → Year in Money): what came in and went out, how much of each workday paid for your spending, your top category and places, your biggest month and purchase, days you bought nothing, and your net worth's change. Tap or swipe to move, hold to pause, share a summary at the end. The Overview offers it in December.
- **Time scrubber:** drag along the Net worth card's line and the card goes back to that month: the total, assets, debts and the accounts that moved most since then. Let go and it offers that month's Overview.
- **Hours of work:** Settings → Budgets & totals → Hours of work shows under each purchase how long you worked for it ("1.5 h", "3 d"), from your take-home over the last six months and the hours you work a week, or an hourly rate you set.
- **To do:** everything that needs you in one list. It starts with charges worth a second look: the same amount twice within a day, far more than a merchant usually takes, or a large one at a merchant you haven't used before. Then it asks once per payee instead of once per transaction, with the likeliest categories as buttons (keys `1` to `3`, or a swipe on a phone), and can make a Firefly rule from your answer. It also finds transfers between your accounts that were imported as an expense and an income, and makes each pair one transfer in a tap.
- **Filing by habit:** when the last three from a payee went to the same category, the next one is ready to file in one press. Switch on "File automatically" on the To do page and your Money server does it as transactions arrive, also while the app is closed. It only fills in an empty category (and the budget that usually goes with it). It never changes amounts, and stores whose purchases you split are always asked about. Everything it filed is listed with an Undo. It uses no AI, and the list is kept in your Firefly.
- **Transactions:** the month at a glance (spent, earned, net, and a bar for each day's spending: tap one to jump to that day), search and filters in one row, and a feed with each day as its own card, merchant avatars ringed in their category's colour (the same as in the spending donut) and infinite scroll. You can change a category or budget inline, edit several at once, split a receipt (it shows what's left to assign and shares the sales tax over the parts), search, attach files and link transactions. Duplicate copies a transaction, splits and all, dated today, Add another keeps the form open for the next receipt, and after adding you can view it or undo it. Save as draft keeps a new one on a Drafts list until you add it.
- **Search by amount:** `over:100`, `under:20`, or just `53.02`, with words if you like (`walmart over:50`). Firefly's own search words (`category:Gas`) work too. Save this search keeps one as a chip on the Transactions page, on every device.
- **Refunds:** open an expense and tap Refund. Money fills in an income into the account you paid from, with the same payee and category, tagged `Refund` and linked to the purchase (change the amount if only part came back). Reports, Budgets and the Overview take refunds off spending instead of counting them as income, and the budget comes from the linked purchase. Quick add works too: `amazon refund 42.10 amex`.
- **Quick add in plain words:** type `coffee 5.40 amex yesterday`, `paycheck 2850 chase` or `transfer 400 from checking to savings last friday` and the form fills itself in. Payee memory then fills in the category and budget from the last time.
- **Apple Pay auto-logging:** an iPhone Shortcut sends each Apple Pay tap to Money, which adds it to the card's account with the merchant's recent category, budget and tags. The "Apple Pay" tag is optional in Settings → Apple Pay; location is saved in Firefly's location fields. See [docs/apple-pay.md](docs/apple-pay.md).
- **Map:** Transactions can show the month as a map: purchases that have a place (the Apple Pay shortcut can send your location) as pins, one per merchant and sized by what you spent there. Tap a pin to see its purchases. Your Money server fetches the map pictures from OpenStreetMap and keeps them for a month (`/api/tile/`), so the browser never contacts another site. Purchases whose payee names a chain and store number (`WAL-MART #2460`) get the real store suggested, from stores you confirmed before, the offline lists in `app/assets/stores/` (refreshed weekly by a GitHub Action from [AllThePlaces](https://www.alltheplaces.xyz), plus a public Walmart store-number list geocoded by the US Census), or, if you turn it on, OpenStreetMap through your server (only the chain and store number are sent). Nothing is saved to a purchase until you tap, and **Correct location** on any pin moves its purchases and remembers the fix.
- **Net worth over time:** a card with month-end net worth for the last year (or each quarter for three years), with assets and debts.
- **Repeating charges:** the Bills page lists what repeats every week, month, quarter or year in your past year of spending, what it comes to a month, and what went up, is late or went quiet. Add one as a bill in a tap, with a rule that links its past and future charges, or dismiss the ones you don't want counted (they can be brought back).
- **Savings goal pace:** each piggy bank with a target date shows what to save per month to reach it on time, and whether it's on track or behind an even pace.
- **Auto-budgets:** set a budget to the same amount every week, month, quarter or year, roll over what's left, or adjust for overspending. The budgets page shows what carried over.
- **Sync between devices:** the Overview layout, month start day, drafts, saved reports, dismissed insights, forecast choices and what-ifs, loan plans and what you've reviewed are saved as a Firefly user preference, so every device sees them. Under Settings → Sync & data → What syncs you tick what follows you; theme, text size, Focus mode, currency conversion, hidden amounts, automatic sign-out and haptics are among those that stay per device unless ticked, and **Sync everything** ticks them all. A synced background photo is kept on your Money server (`/data/photo.jpg`), not in Firefly, and is deleted there when you untick it. A change shows on your other open devices within about a second. Sync can also be turned off per device.
- **Most-used pages load ahead:** Money counts which pages you open (a page counts after a few seconds on it) in a small file on the server, so every device you sign in from loads the same top three in the background after the app opens. Only page names and counts are kept, never any Firefly data, and the fetched data stays in the tab's memory. It skips Data Saver and slow or cellular connections, and does nothing in the demo. Turn it off or clear the history in Settings → Sync & data → Most-used pages. The file is `/data/pages.json`; the compose file mounts a `money-data` volume there so it survives updates (without a volume it resets when the container is recreated). On TrueNAS or Unraid, add a storage path mounted at `/data`.
- **Loan payoff planner:** compare snowball, avalanche and no-rollover strategies.
- **Covers most of Firefly:** accounts and reconciliation, budgets and available budget, categories, tags, bills, recurring transactions, piggy banks, the rules editor (with test and run), reports (compare with the period before or last year, save a report, download it as CSV), currencies and exchange rates, CSV exports and webhooks.

**Feel**
- Pages, sheets, menus and lists open, close and make room for each other smoothly in every browser, and simply appear when reduced motion is on.
- Changes show right away and roll back if Firefly refuses them. Deleting has an undo option.
- **Phone:** bottom tab bar, bottom sheets you can drag down to close, swipe a transaction left to categorize or delete it, pull to refresh, and light vibration on supported devices.
- **Keyboard:**
  - `J`/`K` move through transactions and `Enter` opens one.
  - `C` and `B` change the category or budget, and `X` selects.
  - `N` adds a transaction, `/` searches, `⌘/Ctrl-K` opens the command palette, and `P` hides amounts.
  - `?` lists all the shortcuts.
- Themes: Auto, Light and Dark with pastel and bold accents (Butter, Lavender, Mint, Peach, Sakura, Sky, Carbon, Midnight, Neon, Ocean, Sunrise, Forest, Nord, Rosé), a Soft look (rounded neumorphism, light, dark or following your device), glass looks (Frosted, Liquid, Matte, Polar, Spatial) and Interstellar, a **hide amounts** privacy mode and a **compact** density option.
- **Fingerprint or face sign-in** (optional): set it up per device in Settings → Privacy & devices, then sign in with Touch ID, Face ID, Windows Hello or the device's PIN instead of the password. Needs [HTTPS](#running-behind-a-reverse-proxy).
- Installable as an app (PWA). It keeps no copy of your Firefly data on the device: when Firefly III (or the network) can't be reached, it says so instead of showing old numbers, and comes back by itself. A pill in the sidebar (and the phone's More menu) shows whether Firefly is connected.

## How it works

```
Browser ──(session cookie)──▶ Money container ──(your Firefly token)──▶ Firefly III API
          serves the app         checks the session,
                                 adds the token, proxies /api/
```

- The gateway serves the app (`index.html` and its `assets/`) and proxies `/api/*` to Firefly III.
- Your Firefly **access token lives only in the Money container**. It's added on the server side and never sent to the browser.
- Signing in with the **dashboard password** gives the browser a session cookie, signed by the gateway (`gateway/session.ts`). API calls without a valid session get `401`. The cookie is `HttpOnly`, so the page's own scripts can't read it, and the password itself is never stored in the browser.

## Requirements

- A running **Firefly III** (built for 6.x; uses API v1).
- A Firefly **Personal Access Token**: in Firefly go to *Profile → Remote access and tokens* and create a new Personal Access Token.
- Docker (or Node.js 22.18 or newer, to run `node gateway/gateway.ts` yourself). It uses very little memory.

## Quick start (Docker)

On **TrueNAS SCALE**, install **Money** from the app catalog instead, see [TrueNAS SCALE](#truenas-scale) below.

Every push to `main` builds a ready-to-run image, `ghcr.io/muffy0906/firefly-money`, using GitHub Actions (`.github/workflows/docker.yml`). You don't need to download any files, just the compose file:

```bash
mkdir money && cd money
curl -O https://raw.githubusercontent.com/muffy0906/firefly-money/main/docker-compose.yml
curl -o .env https://raw.githubusercontent.com/muffy0906/firefly-money/main/.env.example
# edit .env (the image name in docker-compose.yml already points at this repo's build)
docker compose up -d
```

Open `http://<your-server>:8090` and sign in with your `DASH_PASSWORD`.

| Variable        | What it is |
|-----------------|------------|
| `FIREFLY_URL`   | How the container reaches Firefly, e.g. `http://192.168.1.20:8080` or `http://firefly:8080` (same Docker network). No trailing slash. It's also used for the sidebar's "Open Firefly III" link, so a LAN address works better than a Docker-only hostname if you want that link to work. |
| `FIREFLY_TOKEN` | Your Firefly Personal Access Token. |
| `DASH_PASSWORD` | The password for the Money sign-in screen. Use something long. Changing it signs every device out. |
| `MONEY_PORT`    | Port on the host (default `8090`). |
| `LISTEN_PORT`   | Port inside the container (default `80`). Only needed when you run the container as a non-root user (e.g. `user: "568:568"`) on a host that doesn't let such users use ports below 1024; then set something like `8080` and map the host port to it. |

| `TRUSTED_PROXIES` | Optional. Your reverse proxy's address or range, e.g. `172.18.0.0/16` (several: separate with commas). Money then reads each visitor's own address from `X-Forwarded-For`, so the sign-in limit counts per visitor. See [Running behind a reverse proxy](#running-behind-a-reverse-proxy). |
| `LOG_REQUESTS`  | Optional. `1` logs every request. By default the container's log shows only problems: errors, wrong passwords and answers slower than 3 seconds. Searches, tag names, shops, places and amounts are never logged. |

**Updating:** `docker compose pull && docker compose up -d`. To stay on a fixed version instead of `latest`, use a release tag such as `:1.2.0`. Those images are built when you push a tag like `v1.2.0`.

**Prefer plain files?** Build the scripts with `npm install && npm run build`, then run `FIREFLY_URL=… FIREFLY_TOKEN=… DASH_PASSWORD=… STATIC_ROOT=app node gateway/gateway.ts` (port 8080, or set `LISTEN_PORT`). The comments at the bottom of `docker-compose.yml` show the same with Docker.

### TrueNAS SCALE

Money is in the TrueNAS **community** app catalog, so you install it like any other app:

1. Go to **Apps → Discover Apps** and search for **Money**. If it doesn't show up, click **⋮ → Refresh Catalog** (TrueNAS only syncs the catalog about once a day).
2. Click **Install** and fill in the **Money Configuration** section:
   - **Firefly III URL**: how the NAS reaches Firefly, e.g. `http://192.168.1.20:8080`. No trailing slash.
   - **Firefly III Personal Access Token**: your Firefly token.
   - **Sign-in Password**: the password for the Money sign-in screen. Use something long.
3. Leave the **WebUI Port** at its default, `30530`, unless something else uses it. Click **Install**.
4. When the app is running, click **Web UI** (or open `http://<your-nas>:30530`) and sign in with your password.

**Updating:** new releases reach the catalog a little after they're tagged here. The app then shows **Update available**, and **Update** pulls the new version and restarts it. To check which version is running, open **Settings → About & feedback** in Money.

<details>
<summary><b>Install via YAML instead</b> (older TrueNAS, or to track <code>latest</code> from <code>main</code>)</summary>

**Apps → Discover Apps → ⋮ → Install via YAML**, give it a name like `money`, and paste:

```yaml
services:
  money:
    image: ghcr.io/muffy0906/firefly-money:latest
    pull_policy: always          # fetch the newest image whenever the app is (re)started
    restart: unless-stopped
    ports:
      - "8090:80"
    environment:
      FIREFLY_URL: http://192.168.1.20:8080
      FIREFLY_TOKEN: paste-your-token
      DASH_PASSWORD: choose-a-long-password

# Adds the "Web UI" button to the app in TrueNAS. Keep the port the same as the one above.
x-portals:
  - name: Web UI
    scheme: http
    host: 0.0.0.0
    port: 8090
    path: /
```

`host: 0.0.0.0` means "this NAS's address". To update, **Stop** and **Start** the app: `pull_policy: always` makes it fetch the newest image on start. Apps installed this way have no icon; if you want one, set `icon: https://raw.githubusercontent.com/Muffy0906/firefly-money/main/docs/icon.png` in `/mnt/.ix-apps/app_configs/<app-name>/metadata.yaml` (from **System → Shell**) and refresh the Apps page.

If you switch from a YAML install to the catalog app, delete the old app first so the two don't both run.

</details>

### Unraid

Until Money is in Community Applications, add it from the template in this repo. Open the Unraid terminal (the `>_` icon at the top right) and run:

```bash
wget -O /boot/config/plugins/dockerMan/templates-user/my-firefly-money.xml \
  https://raw.githubusercontent.com/Muffy0906/firefly-money/main/unraid/firefly-money.xml
```

Then go to **Docker → Add Container**, pick **firefly-money** under **Template**, fill in the Firefly URL, token and dashboard password, and click **Apply**. Updates show up on the Docker tab like any other container.

### Running behind a reverse proxy

Point your proxy (Caddy, Traefik, Nginx Proxy Manager, Cloudflare Tunnel…) at the container's port. Four things to know:
- **Use HTTPS** for anything beyond your home network. The session cookie is sent with every request (and marked `Secure` when the proxy says the request came over HTTPS with `X-Forwarded-Proto`).
- Set `TRUSTED_PROXIES` to the proxy's address as Money sees it, so one person guessing passwords can't use up everyone's sign-in attempts. List only the proxy: anyone in that range can claim to be any address.
- Installing as an app and signing in with a fingerprint or face only work over HTTPS (or on `localhost`). The fingerprint or face also needs a name rather than an IP address (`https://money.example.com`) and a certificate the browser trusts.
- Changes reach your other open devices over a connection that stays open (`/api/money-live`). Most proxies pass it on as is. If yours buffers answers, turn that off for this path; without it, settings still sync when you come back to the app.

## Security notes

- Money has **one shared password** and no user accounts. Treat it like the key to your finances. The safest setup is on your LAN or behind a VPN (Tailscale, WireGuard), or behind a reverse proxy that adds its own sign-in (Authelia, Cloudflare Access…).
- Use a long password: 12 characters or more. Settings → Privacy & devices and the container's log say so when it's shorter.
- Sign-in attempts are limited to 6 a minute per address, and API calls to 50 a second with large bursts allowed, which only stops floods. Behind a reverse proxy all visitors share the proxy's address, so someone guessing passwords can briefly lock you out of signing in too (an already signed-in device keeps working). Set `TRUSTED_PROXIES` to avoid that.
- Uploads over 50 MB are refused, and so are more than 256 connections from one address.
- Without signing in, the server gives out only the app's own files. Firefly's address, logos, map pictures, weather and exchange rates need a session too.
- The Firefly token isn't exposed to the browser, but anyone with the dashboard password can do anything the token can (read, edit, delete).
- If you tick *Keep me signed in*, the session lasts 30 days and is renewed while you use the app. Without it, the session ends when the browser closes (or after 12 hours unused). Either way, no Firefly data is kept on the device: it lives only in the open tab. **Sign out** (or any trip back to the sign-in screen) ends the session. Don't tick it on shared computers.
- Sessions are signed with a key made from `DASH_PASSWORD` and `FIREFLY_TOKEN`, so changing either one signs out every device. To sign out just one, such as a lost phone, use **Settings → Privacy & devices**. The list (a browser and device name, when it signed in and was last used; no addresses) is kept in `/data/devices.json`. Keep `/data` on a volume: without that file, a device you signed out could get back in until its session expires.
- Fingerprint or face sign-in uses passkeys. The server keeps only a public key for each (in `/data/passkeys.json`), which can't sign anyone in, and never sees your fingerprint or face. Setting one up asks for the password again. Each works only at the address it was set up at, and changing `DASH_PASSWORD` or `FIREFLY_TOKEN` removes them all. Signing a device out doesn't remove its passkey, so for a lost phone do both. Passkeys may sync between your own devices (iCloud Keychain, Google Password Manager).
- The Apple Pay key (Settings → Apple Pay) can only add expenses, not read anything. It's made from `DASH_PASSWORD` and `FIREFLY_TOKEN` too, so changing either one replaces it. Its endpoint allows 20 payments a minute per address.
- Found a security problem? Please report it privately through this repo's **Security → Report a vulnerability** page rather than a public issue.

## Try it without Firefly (demo mode)

The quickest way is the [online demo](https://muffy0906.github.io/firefly-money/). To run it on your own computer, there is a demo server with the same made-up data:

```bash
npm install && npm run build      # once, and again after changing app/src (or keep npm run watch running)
npm run demo
# open http://127.0.0.1:8765 and sign in with: demo
```

It is Money's real server in front of a pretend Firefly (`dev/mock_server.ts`), and needs Node 22.18 or newer. Only the parts of Firefly's API the app uses are there. What you change is kept until you stop it.

The online demo has the same data (`app/src/demo/mockapi.ts`), answered in the browser by `demo.ts`, so it's plain files on GitHub Pages. `npm run build:demo` builds it into `site/`, and `.github/workflows/pages.yml` publishes it on every push to `main` (one-time setup: **Settings → Pages → Source: GitHub Actions**). If you change the demo data, change both copies. To see how many people visit the demo, set a repository variable `GOATCOUNTER` (**Settings → Secrets and variables → Actions → Variables**) to your [GoatCounter](https://www.goatcounter.com) site code: it counts page views without cookies or personal data, and only the demo has it, never the app you host.

## Development

- The app is HTML, CSS and TypeScript with no framework. [esbuild](https://esbuild.github.io/) bundles the TypeScript into `app/assets/js/`, which isn't kept in git (the Docker build runs it for you):
  - **`app/index.html`**: the page itself (the gateway fills in the version stamp at startup).
  - **`app/assets/money.css`**: all styles and themes.
  - **`app/src/`**: the TypeScript, as ES modules. `boot.ts` runs in `<head>` (shell and theme before first paint) and becomes `boot.js`. `main.ts` imports everything else, in the order it runs, and becomes `app.js`:
    - `core/`: `base` (state and formatting helpers), `helpers`, `api` (requests, caching, the on-device copy), `feed` (transaction rows), `lists` (accounts, categories, budgets…), `dom` (drawer, toasts), `motion` (the moves everything shares: opening, closing, making room), `turn` (from one page to the next), `auth` (sign-in/out), `router`, `login` (sign-in screen, themes, startup) and `events` (attaches the markup's `data-on*` handlers).
    - `pages/`: one module per page (overview, transactions, accounts, budgets, rules, forecast, review, …).
    - `features/`: things used across pages (transaction form, bulk edit, dashboard, charts, quick add, palette, gestures, the iPhone app shell, …).
    - `locales/`: Spanish, German, Italian, French and Chinese translation catalogs, loaded on demand.
    - `demo/`: the online demo only (`npm run build:demo`), not part of the app itself.
  - A module only imports from modules listed above it in `main.ts`, so modules run in a fixed order. Code that needs something from further down calls it through `App` instead.
  - Markup is built with the `html` template tag from `core/html.ts`: ``html`<b>${name}</b>` `` escapes `name`, while nested `html` results (and arrays of them, or `htmlList(…)`) go in as markup. Don't join `html` results with `+`, which turns them back into plain text that gets escaped; put them side by side in a template instead. The smoke test turns on a check that reports both mistakes.
  - Markup handlers are written as `data-onclick="App.name('arg', this.value)"` (also `data-onchange`, `data-onsubmit`, …), never `onclick=`: the Content-Security-Policy blocks inline script, and `events.ts` only runs calls to methods of the global `App` object. Each module adds the methods its markup needs with `Object.assign(App, { … })`.
- **Commands:** `npm run build` builds once, `npm run watch` rebuilds on every save, `npm run check` type-checks with `tsc`, `npm run lint` runs [oxlint](https://oxc.rs/docs/guide/usage/linter), and `npm test` runs the unit tests in `test/` (Vitest). What Firefly answers is typed in `app/src/core/firefly.ts`, so a misspelled field or an amount used as a number stops the check.
- Preferences are stored in `localStorage` under `money.*` / `moneyTheme`. The ones listed in `SYNCED` in `features/sync.ts` (dashboard layout, dismissed insights, forecast, loan plan…) are also saved to the Firefly user preference `money_settings` and pulled in at sign-in, when the app comes back to the foreground, and when the server says another device saved (`gateway/live.ts`); the latest change wins. Theme, text size, privacy and density stay on the device unless ticked under What syncs. Everything else lives in Firefly.
- **Publishing a new version:** push to `main`, and GitHub Actions builds a new `latest` image in a few minutes (see the repo's **Actions** tab). For a numbered release, push a tag: `git tag v1.2.0 && git push --tags`.
- **Unit tests** (`test/*.test.ts`) cover the logic that doesn't need a server: the `data-on*` handler parser, the `html` template tag, date helpers, quick-add date words, the Overview's snap grid, loan payment plans, payee names, subscription detection and savings-goal pace. Pure logic like that lives in modules without side effects (for example `features/grid.ts`, `features/nldate.ts`, `features/subs.ts`, `features/pace.ts`) so it can be tested on its own.
- **Smoke test:** opens every page and every "new …" form on desktop and phone sizes against the demo server, and fails on any JavaScript error:

  ```bash
  npx playwright install chromium
  npm run build
  npm run demo &
  npm run smoke
  # to refresh the README pictures, take them from the online demo:
  pip install playwright && playwright install chromium
  npm run build:demo && python3 -m http.server 8777 -d site &
  BASE=http://127.0.0.1:8777/ python3 dev/smoke_test.py --shots docs/screenshots
  ```

## Browser support

Developed and tested in Chromium-based browsers (Chrome, Edge) on desktop and phone sizes. It uses only standard web features and should work in current Safari and Firefox. Please open an issue if something looks off there. Animated transitions need the View Transitions API (Chrome/Edge 111+, Safari 18+); other browsers switch views instantly instead. Vibration only works in browsers that support it (mainly Chrome on Android).

## Limitations

- Every total is one figure in your Firefly primary currency. Accounts in another currency are converted at today’s rate (your Money server asks Frankfurter, or open.er-api.com as a fallback; no key, only the currency codes are sent), and each account still shows its own currency with the converted figure beside it. Without a rate the amount is left out of totals and flagged. Switch it off in Settings → Currencies.
- Your Firefly profile, 2FA, API tokens and user management aren't available through Firefly's API, so change those in Firefly itself.
- Inline edits and the quick-add box handle single-split transactions. Split transactions open the full editor.

## Disclaimer

**Built with AI assistance.** Most of the code in this project was written with the help of an AI assistant (Claude, by Anthropic), directed, reviewed and tested by a human maintainer. It has been checked with the included smoke test and used against a real Firefly III server, but it hasn't had an independent code review. Read the code before trusting it with your finances, and report anything that looks wrong.

This is an independent project. It is not affiliated with or endorsed by Firefly III or its author. "Firefly III" is used only to describe what this app works with. Use it at your own risk and keep backups of your Firefly database.

## Questions and feedback

Have a question, an idea, or want to show off your setup? Start a thread in [Discussions](https://github.com/Muffy0906/firefly-money/discussions). Use [Issues](https://github.com/Muffy0906/firefly-money/issues) for bugs and concrete feature requests.

## License

[MIT](LICENSE): you may use, change, share and sell Money freely, as long as the copyright notice stays with it. It comes with no warranty.

Contributions are welcome, including new translations (see `app/src/locales/`). Please open an issue or start a [discussion](https://github.com/Muffy0906/firefly-money/discussions) first for anything big.

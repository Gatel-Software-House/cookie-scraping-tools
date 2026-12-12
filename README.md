# Cookie Scraping Tools

A dashboard and worker that sign in to your accounts automatically, store the
session cookies in SQLite, and export them as JSON in the **Cookie-Editor**
extension format, ready to import into a browser.

## Architecture

- **`src/server/worker.ts`** — a separate process. Every `WORKER_TICK_SEC` it
  checks which accounts need to be verified or renewed:
  1. If an account has never signed in, or its session is close to expiring
     (`REFRESH_BEFORE_SEC`), it signs in again (see
     [Why sign-in does not use a browser](#why-sign-in-does-not-use-a-browser-playwright)).
  2. Otherwise, once `CHECK_INTERVAL_SEC` has passed, it first checks that the
     session is still alive (using the stored cookies) before deciding to sign in
     again. This is more accurate than reading the cookie's `expirationDate`,
     because a session can die on the server before the cookie expires.
  3. The new cookie snapshot and the app list are stored in SQLite, with the
     cookie column **encrypted with AES-256-GCM** (key derived from `SECRET_KEY`).
- **`src/server/server.ts`** — Fastify: the React dashboard and its API (sign-in,
  accounts and status, apps per account, `cookies.json` export, logs).
- **SQLite** (`better-sqlite3`, WAL mode) — a single `data/cookies.db` file shared
  by `web` and `worker` (safe because WAL allows many readers and one writer).
- **Frontend**: React + Vite + Tailwind v4, **Dens-UI** theme with a custom palette
  (cool slate neutrals, teal primary, indigo accent, navy sidebar), light and
  dark mode (see `web/src/styles/globals.css`), and the **Geist** typeface.
  Actions report their result as a notification in the top-right corner.

The **app list is dynamic**: the worker upserts the apps it finds on every
sign-in. Apps that no longer appear are marked inactive, not deleted, so their
history stays in SQLite.

## Appearance

The account menu (avatar + username, top right of the header) has a **Light /
Dark / System** switch. The choice is saved per browser (`localStorage`) and
applied before the page paints, so there is no flash of the wrong theme.
"System" follows the OS/browser setting and updates live if it changes.

## Setup (Linux)

```bash
# 1. Node 22+ and Python 3 + curl_cffi
npm install
pip install -r requirements.txt   # or: npm run setup:python

# 2. Configuration
cp .env.example .env
nano .env
#   - SECRET_KEY: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
#   - ADMIN_USERNAME / ADMIN_PASSWORD: credentials of the dashboard admin account (not the source account)
#   - ACCOUNT_1_EMAIL / ACCOUNT_1_PASSWORD, ACCOUNT_2_..., etc. — the accounts to use

# 3. Build
npm run build     # compile the server (tsc) and the UI (vite) -> dist/ and web/dist/

# 4. Run with PM2
npm i -g pm2      # if not installed yet
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup       # follow the instructions so PM2 starts again after a reboot
```

The dashboard listens on `http://<server>:3000` by default. If you serve it over
HTTPS (nginx/caddy reverse proxy), set `COOKIE_SECURE=true` in `.env`.

> **Full hosting guide** (step by step with a check after each step, including
> Nginx, HTTPS, and PM2 auto-start): see [`docs/HOSTING.md`](docs/HOSTING.md). It
> is written so an AI coding agent can take the deployment from zero to live,
> asking only for decisions that really need a human operator (domain, account
> credentials, and so on — see section 1 there).

## Why sign-in does not use a browser (Playwright)

`portal.example.com` sits behind **Cloudflare bot management**, which blocks the
sign-in request (a Next.js Server Action with a `next-action` header) when it
comes from an automated Chromium. This was confirmed by direct testing: both
headless and headed Playwright received a 403 "Just a moment..." on exactly the
sign-in POST, although the login page itself loaded.

The solution is in `scripts/portal_client.py`: sign-in and status checks go
through `curl_cffi`, which imitates a real Chrome TLS/JA3 fingerprint and so does
not carry the automation traits Cloudflare detects. Technical details:

- The `next-action` header hash **changes on every Next.js rebuild**, so it is not
  hard-coded. It is extracted from the live JS bundle (located by the function
  names `loginAction` / `getUserPackages`, not by position).
- Account status (`premiumExpiresAt`, package name) comes from the
  `getUserPackages` action on the site's dashboard page, in the **same
  session/connection** as the sign-in. A fresh session used without a warm-up
  request is rejected with 401 even with a valid token.
- The `accessToken` is a JWT with an `exp` of about 24 hours. The worker uses it
  for a cheap check; a full sign-in only happens when that check fails.

Node has no official TLS impersonation library like `curl_cffi`, so the Node
processes run `scripts/portal_client.py` as a subprocess. Credentials are passed
on stdin, not as CLI arguments, so they don't show up in the process list.

## Per-app cookies (Netflix, Canva, ChatGPT, etc.)

Found by reverse engineering the official browser extension
(`static/background/index.js`, deobfuscated by hand — see the history of
`scripts/apps_client.py`): there is a separate backend,
**`consumer-api.portal.example.com`**, called with
`Authorization: Bearer <accessToken>`:

- `GET /extensions/init/full` — a catalog of about 80 apps and their `items[]`
  (each app has many shared "account slots"; Netflix has 97 items, for example).
- `GET /extensions/get-cookies/{itemId}` — **ready-to-use** cookies in exactly the
  Cookie-Editor format (verified against real Netflix cookies).

**Important safety design**: the worker only syncs the app and item catalog
automatically (metadata only, no quota used). Fetching an item's cookies
(`get-cookies`) is **always manual**, triggered by the **Get** button — never
automatic or in bulk. Some apps have daily limits (the extension's own text says,
for Netflix, that you may only pick 10 accounts in 24 hours), and fetching every
item at once could get the account banned.

Not every app uses `targetType: "cookies"`. There are also `"autofill"` and
`"list"` (see below), and `"link"` — most `"link"` apps are just direct links,
but some (Gemini AI, Vision+) point to `portal.example.com/manual-account/{service}`
and expose every catalog slot's credentials through the consumer-api (see
[Manual accounts](#manual-accounts-gemini-ai-vision)).

In the dashboard: click the app count on an account row → pick an app → pick an
item/slot → click **Get** → click the download icon to export `cookies.json`.

## Account credentials (MediaFire, QuillBot, Gamma, etc.)

Some apps share an account via **username/password** instead of cookies
(`targetType: "autofill"` — the official extension auto-fills the sign-in form
with them). Found the same way as the cookie endpoints, by reverse-engineering
`autofill.<hash>.js` and `static/background/index.js` (handler `detail-account`
→ `services/auto-login.service.ts`):

- `GET /items/creds/single/{itemId}` — `{url, username, password}` for that item.

In the dashboard: pick an app with the **Account credentials** badge → pick an
item → click **Get**. The username/password appear inline, with the password
masked by default (click the eye icon to reveal, or use the copy buttons). If
it looks stale, click **Refresh** to fetch the current value from the provider;
**View** shows the last fetched value again without a new provider call. Same
safety rule as cookies: always manual, never automatic or in bulk. Only the
most recent value is stored (not a history), and it is encrypted the same way
as cookies.

## Shared accounts (Bloomberg, Consensus, Picsart, etc.)

`targetType: "list"` apps share a small pool of accounts for everyone, shown on
portal.example.com itself at `/list-account/{slug}` — a different mechanism from
the extension entirely: it's a Next.js **Server Action** (`getListAccount`),
called the same way the sign-in action is (see
[Why sign-in does not use a browser](#why-sign-in-does-not-use-a-browser-playwright)),
found by reading the JS chunk for that page. Unlike `autofill`, one call can
return **more than one account**:

- `getListAccount({ type: slug })` — `slug` is the last path segment of the
  app's own `url` (e.g. `.../list-account/consensus` → `consensus`) — returns
  every currently-active account for that app: `{itemId, itemName, username,
  password, url, isActive}[]`.

In the dashboard: pick an app with the **Account list** badge → click **Get
accounts**. Every account currently available appears below, each with its own
masked password (eye icon to reveal, copy buttons), the same way as
`autofill`. The provider resets these specific logins **weekly** (and
sometimes at other times too) — if one stops working, click **Refresh
accounts** again. Same storage, encryption, and manual-only rule as the other
two: no automatic or bulk fetching.

## Manual accounts (Gemini AI, Vision+)

Some apps are listed with `targetType: "link"`, but their URL points to
`portal.example.com/manual-account/{service}` (for example Gemini AI and Vision+).
The manual-account page has its own Next.js Server Actions (`useUserAccounts`):

- `getUserAccounts(service)` — returns only the accounts currently assigned to
  the signed-in portal user: `{data:{data:{items:[{_id,itemName,username,password}],
  type:{name,url,logo,_id}}}}`. That is usually just a few accounts.
- `getManualAccountTnc(service)`, `requestManualAccount({type})`, and
  `logManualAccount(...)` are the terms/request/log actions used by the same page.

The **catalog items** of these apps expose every slot through the normal
consumer-api credentials endpoint instead:

```text
GET /items/creds/single/{itemId}
-> { data: { url, username, password } }
```

So the dashboard fetches them **per item**, exactly like an `"autofill"` app:
pick the app → click **Get** (or **Refresh**) on a slot → that slot's
username/password appears (masked, copy buttons, eye toggle). This returns all
catalog slots (Gemini AI: 50), not only the 3 accounts shown on the portal's
manual-account page. The original target URL (for example
`gemini.google.com`) is kept. Always manual, never automatic or in bulk.

A live scan of the catalog shows the same endpoint works for **every
`"link"` app that has items**, not only manual-account pages:

| App | Items |
| --- | ---: |
| Gemini AI | 50 |
| Vision+ | 21 |
| Envato-Elements | 2 |
| IconScout | 2 |
| Dracindo | 1 |
| Magnific (Freepik) | 1 |
| Vecteezy | 1 |
| Komik Klasik | 1 |

`"cookies"` and `"list"` apps answer `400` from that endpoint, so they keep
their own flow (cookies / shared account list). `"link"` apps whose URL is
`portal.example.com/downloader/{service}` use the downloader flow below; plain
info pages such as `info ChatGPT` (`/info/gptnew`) stay direct links.

## Downloader apps (Creative-Fabrica, Pngtree, Slidesdocs, etc.)

Some `"link"` apps point to `portal.example.com/downloader/{service}` and have 0
catalog items. They are not cookie apps: the portal downloads an asset for you.
Reverse-engineered from the page's JS chunks; the page
uses four Next.js Server Actions, all called against
`portal.example.com/downloader/{service}` with the same `accessToken` cookie:

- `getDownloaderServiceAction(service)` -> `{_id, name, url, image, status, limit}`
- `checkDownloaderLimitAction(serviceId)` -> `{used, limit, serviceAvailable}`
- `getDownloaderHistoryAction(service, page, limit)` -> rows
  `{requestUrl, status, method, urlDownload, createdAt}` + `pagination`
- `submitDownloaderAction({requestUrl, service: serviceId})` -> queues the
  download (`status: "processing"`, later `"Done by Admin"`/`"Done by System"`;
  finished rows carry `urlDownload`).

In the dashboard these apps now show the **Downloader** badge/filter instead of
"Links only": pick the app, paste an asset link from that service, press
**Request download**, and the history below polls until the file is ready with
a **Download** button. The daily quota (`used/limit`) and service availability
window (06.00–24.00 WIB) are shown at the top. Requests are always manual. For
downloader apps that also have catalog items (Envato-Elements, IconScout,
Magnific, Vecteezy) the downloader panel appears above the usual per-item
credential list, so both flows stay available.

## Exclusive Disney+ Hotstar and `"local"` apps

Exclusive Disney+ Hotstar is listed with `targetType: "local"` and its app URL
points at `/pages/maintenance`, but its items still answer
`GET /extensions/get-cookies/{itemId}` with normal ready-to-use Disney+ cookies
(verified live). The dashboard therefore treats `"local"` like `"cookies"`:
pick an item, click **Get**, copy/download the cookie JSON. It is also included
in the cookie backup/refresh jobs. `"local"` items do **not** support
`/items/creds/single/{itemId}` (`400`, "Tipe tidak didukung untuk credentials").

## Turnitin / Similarity Checker (Nimbus Extended)

Reverse-engineered from the official similarity-checker extension
(`ppe.portal.example.com/dashboard`, `/tools` -> `Similarity Checker`
`/similarity-checker`) and `portal.example.com/turnitin`:

- `Turnitins.ai` in the app catalog points to `portal.example.com/turnitinsai`,
  and `/items/creds/single/{itemId}` returns only placeholder values
  (`admin@admin.com` / `12345678`).
- The live checker runs on **`https://ppe.portal.example.com/dashboard/similarity-checker`**
  using the same `accessToken` cookie via Next.js Server Actions:
  - `getSimilarityPointsAction()` -> monthly remaining points
  - `listSimilarityHistoryAction({ page, limit })` -> check history & report paths
  - `createSimilarityAction(FormData)` -> `.pdf`/`.docx` upload (`1_file`, `1_mode`,
    `1_includeLogo`, `1_includeQuotes`, `1_includeBilbiograpy`)
  - `getSimilarityProgressAction(id)` -> live percentage & final CDN report (`cdn-ppe.portal.example.com/be/...`)
- Accounts without an active PPE subscription redirect to `/pages/non-subs` and
  automatically fall back to `https://portal.example.com/turnitinsai`
  (`getTurnitinsAIUserQuota`, `getTurnitinsAIDocuments`, `submitTurnitinsAI`),
  which also supports `.doc`, `.ppt`, and `.pptx`.

In the dashboard, selecting **Turnitins.ai** opens the built-in Similarity
Checker panel for that account (quota, upload, live progress polling, and report
download). Upload history and CDN records are visible to admins only (`Logs -> Turnitin CDN`).

## PPE CDN Storage (`/cdn`)

Accessible to both **admin** and **user** roles:

- Shows PPE R2 storage quota (`listStorageAction`); existing CDN asset and storage link
  lists (`listUploadsAction`, `listStorageAction` files) and delete actions are admin-only.
- Uploads permitted media assets (`presignUploadAction` -> R2 `PUT` -> `completeUploadAction`)
  and returns the public `cdn-ppe.portal.example.com` URL (`png`, `jpg`, `webp`, `gif` up to
  10 MB; `mp4`, `webm`, `mov`, `mp3`, `m4a`, `wav`, `ogg` up to 100 MB, enforced by the
  PPE backend).

### CDN prefixes in use

| Prefix | Used for |
| --- | --- |
| `https://cdn-ppe.portal.example.com/be` | PPE generated documents/reports (`NEXT_PUBLIC_CDN_URL`, `PPE_CDN`) |
| `https://cdn-ppe.portal.example.com/be/reports/...` | Similarity-checker report PDFs on PPE |
| `https://cdn-ppe.portal.example.com/similarity-checker/<userId>/<file>.pdf` | Similarity-checker final report PDFs (registered in storage when the worker succeeds, otherwise orphaned) |
| `https://cdn-ppe.portal.example.com/file-translator/<userId>/<file>` | File Translator output documents (always registered in storage with service `translator`, so deletable) |
| `https://cdn-ppe.portal.example.com/presentation/user-uploads/<userId>/<uuid>.<ext>` | PPE presentation/asset uploads (R2 public bucket, **no** `/be`) |
| `https://cdn.portal.example.com/be` | Main portal generated documents/reports (`PP_CDN`) |
| `https://cdn.portal.example.com/be/reports/...` | Turnitins.ai report PDFs |
| `https://cdn.portal.example.com/be/uploads/types/...` | App/catalog logos |
| `https://<account-id>.r2.cloudflarestorage.com/nimbusstorage/...` | Temporary presigned S3/R2 download URL returned by the storage API (not a permanent link) |

### Real server-side delete

The portal has two different delete Server Actions, and only one of them removes
the R2 object:

- `deleteStorageFileAction(id)` removes the storage record **and** the R2 object.
- `deleteUploadAction(id)` only removes the presentation/upload row; the R2
  object stays publicly reachable.

Therefore deleting from the uploads view now maps the upload to its storage
record (same public URL / object name), calls `deleteStorageFileAction` first,
and only then removes the upload row with `deleteUploadAction`. If the matching
storage record cannot be found, the API fails instead of reporting a fake
success and leaving the CDN object behind.

### Prefixes that cannot be deleted through the portal

Live probing of every `createServerReference` action and REST endpoint in both
portals shows only `listStorageAction`/`deleteStorageFileAction` (PPE) and
`listUploadsAction`/`deleteUploadAction` (PPE presentation). Everything else is
read-only:

| Prefix | Why it cannot be deleted |
| --- | --- |
| `cdn-ppe.portal.example.com/be/reports/...`, `cdn-ppe.portal.example.com/similarity-checker/...` | Similarity reports are only exposed by `listSimilarityHistoryAction`/`getSimilarityDetailAction`. Deleting the history row (`deleteHistoryAction`, `deleteBulkHistoryAction`) returns success but the PDF stays reachable (verified with a cache-busted `GET`, still `200`). If the worker also registered the PDF as a storage row (service `similarity-checker`, seen on one of two probes) the normal storage delete removes it; otherwise there is no endpoint. |
| `cdn.portal.example.com/be/reports/...`, `cdn.portal.example.com/be/uploads/tii/final/...` | Turnitins.ai exposes only `isTurnitinAIActive`, `getTurnitinsAIUserQuota`, `getTurnitinsAIDocuments`, `submitTurnitinsAI`. There is no delete action, and a raw `DELETE` on the CDN URL returns S3 `AccessDenied`. |
| `cdn.portal.example.com/be/uploads/types/...` | Static app/catalog logos, not owned by an account and not listed by any API. |
| Main portal (`portal.example.com`) | Has no storage/presentation API at all (`/dashboard/setting` and `/dashboard/presentation` return `404`). |

The `/cdn` page therefore lists only PPE storage files and presentation
uploads, because those are the only records whose R2 objects can actually be
removed. File Translator output is included automatically (storage service
`translator`). Generated reports that the portal never registers in storage stay
orphaned in R2 until the portal ships its own delete endpoint.

Cloudflare's edge cache may keep serving a previously fetched file until its TTL
expires even though the R2 object is already gone. Append a cache-busting query
(e.g. `?v=<timestamp>`) to confirm the origin is deleted; the portal exposes no
cache-purge endpoint.
`getUserAccounts` is still available server-side
(`POST /api/accounts/:id/apps/:appId/list-accounts/fetch`) for apps that only
expose a shared list, but the dashboard uses the per-item endpoint for
link-credential apps.

If an account cannot call `extensions/init/full` itself (for example the portal
answers `NOT_PREMIUM`), the worker copies the catalog from the account with the
most items, because portal item IDs are global and the per-item credentials
endpoint still works with that account's token. That way every dashboard
account can open the same slots. Tokens are also refreshed automatically when
they expire, so **Get** does not fail just because the worker has not run for a
while.

## Dashboard accounts and roles

Sign in with a username and password.

- **admin** — username `ADMIN_USERNAME` (default `pro`), password `ADMIN_PASSWORD` from `.env`. Creates
  users, resets their passwords, and deletes them on the **Users** page.
- **user** — created by the admin. Can view data and fetch cookies, but cannot add
  or manage anything.

| Feature | Admin | User |
|---|---|---|
| Dashboard, Apps, Tutorial | yes | yes |
| Get, view, and download app cookies/credentials | yes | yes |
| AI Tools: Coding Portal (AI Gateway) API keys | yes | no |
| Refresh / Refresh All (sign in again to the source account) | yes | no |
| Add/edit/enable/disable source accounts, Backup app cookies | yes | no |
| Export the source account's session cookie | yes | no |
| Logs (system activity, access history with IPs) | yes | no |
| Users (add, reset password, delete) | yes | no |

The server enforces these rules: an API route is admin-only unless it is
explicitly opened to users in `src/server/server.ts`. Deleting a user or changing
a password ends that account's existing sessions immediately. User passwords are
stored as salted scrypt hashes. Usernames are 3-32 characters (letters, numbers,
`.`, `_`, `-`), passwords at least 8 characters.

Note that each **Get** by any user counts against the provider's daily limits.

### Session lifetime

Logins expire on their own — **15 minutes** by default — and only **one session
per account is ever valid at a time**:

- The session cookie is a signed, tamper-proof token that carries its own
  expiry; it is rejected the moment that time passes, with no server-side state
  to clean up.
- Signing in again (same account, any device/tab/browser) immediately
  invalidates the previous session, even if it hasn't expired yet — there is no
  way to keep an old, possibly-leaked session alive by not touching it.
- When a session ends, the dashboard notices on its own — it doesn't wait for
  you to click something — and returns to the sign-in page with a notice.
- The admin can change the default lifetime (1–1440 minutes) on the **Users**
  page, under **Session security**; this only affects logins made after the
  change.
- The admin can also give any specific user their own lifetime (**Session**
  button next to that user, same 1–1440-minute range) — different users can
  have different lifetimes — or reset them back to the default (**Use
  default**).
- The admin can also force any specific user to sign out immediately (**Sign
  out** button next to that user), without resetting their password.

### Account validity (subscriptions)

Besides *how long a login lasts*, each user can also have an expiry date for
the account itself — e.g. a 7-day subscription — after which that username and
password stop working entirely, not just the current session:

- Set it when adding a user (**Expires on**, optional) or any time after, with
  the **Validity** button next to that user. Leave it empty / click **No
  expiry** for an account that never expires.
- Once that date passes, the account is marked **Inactive** on the Users page,
  sign-in is refused with "This account has expired. Contact the admin.", and
  any session that was already open for it is invalidated immediately — it
  doesn't wait for that session to expire on its own.
- Setting the date to the past deactivates the account right away (same effect
  as "suspend now" without deleting it or changing its password); setting it
  to the future (or clearing it) reactivates the account again.

## Adding or changing source accounts

Accounts can be managed in two ways:

- **From the dashboard (recommended, admin only).** On the **Dashboard**, use
  **Add account** to create as many login accounts as needed. The password is
  stored encrypted (AES-256-GCM) in SQLite, and the worker picks the account up
  on its next tick — no `.env` edit or restart. Use the switch on each row to
  **enable/disable** an account; disabled accounts stay in the list (with their
  history) but are skipped by the worker and by backups. Accounts created this
  way can be edited or deleted from the same row.
- **From `.env`.** Add `ACCOUNT_N_LABEL` / `ACCOUNT_N_EMAIL` /
  `ACCOUNT_N_PASSWORD` lines, then:

```bash
pm2 restart cookie-vault-worker cookie-vault-web
```

.env accounts are marked **source: env** and their credentials are managed in
`.env` (they can only be enabled/disabled in the dashboard). Accounts removed
from `.env` are deactivated in the dashboard; their data is not deleted.

Passwords may contain `#`, `!`, `$` and similar characters. Do not put a comment
after a password on the same line.

## Backup all app cookies

The admin Dashboard has a **Backup app cookies** button. It goes through every
**enabled** account's app catalog (Netflix, Canva, ChatGPT, …) and:

- reuses items that already have saved cookies — no provider call, no quota used;
- fetches missing items **one at a time, never in parallel**, with a configurable
  delay between requests (default `BACKUP_DELAY_SEC=30`, allowed 5–900 seconds);
- stops fetching an app once its 24-hour cap is reached (default
  `BACKUP_APP_DAILY_CAP=10` per account+app). Manual **Get** clicks count toward
  the same cap, because providers count every attempt (Netflix limits to 10
  accounts per 24 hours).

Progress is shown live and can be cancelled after the item currently being
fetched finishes.

**Download bundle** saves one JSON file (`cookie-backup-apps-<timestamp>.json`,
format `cookie-vault-apps/v1`) grouped by account → app → item, where each item
has `itemId`, `itemName`, `url`, `capturedAt`, `cookieCount`, and the
Cookie-Editor-format `cookies[]`. You can download the bundle at any time without
starting a new crawl; only saved items are included.

## Exporting cookies

In the dashboard, click **Export cookie.json** on an account whose status is
`Active` or `Expired`. The downloaded file has the same format as Cookie-Editor's
**Export → JSON**, so you can **Import** it directly.

## Access history

The **Logs** page shows 10 entries per page, newest first, in three tabs:

- **Sign-ins** — successful sign-ins, failed attempts, and sign-outs, with time,
  username, IP, and device.
- **Cookies** — cookie and credential fetches/views/downloads: who and from
  which IP, app, item, account, and cookie count. Click an IP to filter.
  Cookie values and passwords are never logged.
- **System** — worker sign-ins, session checks, and catalog syncs.

At most 10,000 sign-in entries and 10,000 cookie entries are kept; the oldest are
removed first.

The IP is taken from `X-Forwarded-For` only when the request comes from a trusted
proxy (`TRUST_PROXY`, default `loopback` = Nginx on the same server). If another
proxy sits in front (such as Cloudflare), configure Nginx to forward the real IP
(`real_ip_header`), otherwise that proxy's IP is recorded.

## Search engines and link previews

The server adds the title, description, Open Graph and Twitter tags, and
schema.org data that search engines and chat apps read, and serves:

| Address | Content |
|---|---|
| `/` | Landing page (features, dashboard preview, FAQ), readable without JavaScript. Signed-in users still see it, with buttons pointing to `/dashboard` |
| `/dashboard` | Main dashboard after sign-in (not indexed) |
| `/login` | Sign-in page of the dashboard (not indexed) |
| `/about` | Old address, redirects to `/` |
| `/robots.txt` | Allows crawling, except `/api/` |
| `/sitemap.xml` | `/` |
| `/llms.txt` | Summary for AI assistants |
| `/og-image.png` | Preview image shown when the link is shared |
| `/favicon.ico`, `/favicon.svg` | Icon shown in browsers and search results |

Set `PUBLIC_URL=https://your-domain.com` in `.env`. Pages inside the app are
marked `noindex`. The shared texts are in `src/server/seo.ts` and the landing
page is in `src/server/landing.ts`. With `npm run dev`, the Vite server on
port 5173 always shows the app; open port 3000 to see the landing page.

Being indexed, ranked, or recommended by a search engine or AI assistant is
decided by them and cannot be guaranteed. To get started: serve the site over
HTTPS, then submit the sitemap in Google Search Console and Bing Webmaster Tools.

## Security

- All cookies in SQLite are encrypted (AES-256-GCM) with `SECRET_KEY`; so are
  the passwords of source accounts created from the dashboard.
- After 5 failed sign-ins from one IP (one /64 for IPv6), further attempts from
  it are refused with `429` for the rest of a 15-minute window, even with the
  right password. The count is kept in memory, so `pm2 restart cookie-vault-web`
  clears it. Behind a proxy such as Cloudflare, make sure the real visitor IP
  reaches the app (see [Access history](#access-history)), otherwise visitors
  share one limit.
- Flood protection, all in memory and per IP (one /64 for IPv6), answered with
  `429` and a `Retry-After` header:
  - 600 requests per minute to any address (pages, files, API);
  - 240 requests per minute to `/api/*`; normal dashboard use needs a few dozen.
- Password checks (scrypt) are CPU-heavy, so at most 2 run at the same time and
  20 more may wait. Beyond that, sign-ins get `503` ("server busy") right away
  without being counted as failed attempts. This keeps the server responsive
  when a sign-in flood comes from many IPs at once. Sign-ins with a username
  over 64 or a password over 256 characters are refused without hashing.
- Request bodies over 16 KB are refused with `413`, and clients that take more
  than 30 seconds to send a request are disconnected.
- Every response carries security headers (`X-Content-Type-Options`,
  `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`,
  `Cross-Origin-Opener-Policy`, and `Strict-Transport-Security` when
  `COOKIE_SECURE=true`). HTML pages also get a Content-Security-Policy that
  allows inline scripts only by their SHA-256 hash, so injected markup (such as
  an app note from the provider) cannot run scripts (`src/server/security.ts`).
- Every `/api/*` endpoint except `/api/login` requires a signed-in session, and
  is admin-only unless explicitly opened to users.
- Sessions are short-lived (15 minutes by default, admin-configurable, see
  [Session lifetime](#session-lifetime)) and single-use per account: a new sign-in
  always invalidates whatever session that account had before, and the admin can
  force any user to sign out on demand.
- Users can also have an expiry date (see [Account validity](#account-validity-subscriptions)):
  past it, sign-in is refused and any session already open for that account is
  cut off immediately, not just at its next natural expiry.
- `.env` holds account credentials — never commit it (it is in `.gitignore`).
- Make sure automated sign-in and scraping comply with the terms of service of
  the site involved.

## Development (Windows, local)

```bash
npm run dev     # web + worker + UI together (uses concurrently, already installed)
```

or run them separately to get separate logs:

```bash
npm run dev:web      # Fastify + API, port 3000
npm run dev:ui       # Vite dev server (proxies /api to :3000), port 5173
npm run dev:worker   # worker (signs in via scripts/portal_client.py)
```

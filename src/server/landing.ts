// Landing page publik di "/" (tetap bisa diakses setelah login; tombol CTA
// otomatis mengarah ke /dashboard). Dibuat di server sebagai HTML biasa: cepat,
// terbaca crawler tanpa JavaScript, dan gayanya mengikuti halaman login (latar
// beranimasi, kartu kaca, font Geist). JavaScript di bawah hanya untuk animasi
// muncul saat digulir dan navbar; tanpa JS semua konten tetap tampil.
import { DESCRIPTION, FAQ, NAME, esc, headTags, jsonLd } from "./seo.js";

export interface LandingFonts {
  sans?: string;
  mono?: string;
}

// ---------- ikon (lucide, garis 2px) ----------

const PATHS = {
  zap: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
  refresh:
    '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>',
  shield:
    '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  users:
    '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  scroll:
    '<path d="M15 12h-5"/><path d="M15 8h-5"/><path d="M19 17V5a2 2 0 0 0-2-2H4"/><path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  phone: '<rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/>',
  timer: '<line x1="10" x2="14" y1="2" y2="2"/><line x1="12" x2="15" y1="14" y2="11"/><circle cx="12" cy="14" r="8"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  arrow: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  login:
    '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" x2="3" y1="12" y2="12"/>',
  dashboard:
    '<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
  book: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
  circleCheck: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  key: '<path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"/><circle cx="16.5" cy="7.5" r=".5" fill="currentColor"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  cookie:
    '<path d="M12 2a10 10 0 1 0 10 10 4 4 0 0 1-5-5 4 4 0 0 1-5-5"/><path d="M8.5 8.5v.01"/><path d="M16 15.5v.01"/><path d="M12 12v.01"/><path d="M11 17v.01"/><path d="M7 14v.01"/>',
  hardDrive:
    '<line x1="22" x2="2" y1="12" y2="12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><line x1="6" x2="6.01" y1="16" y2="16"/><line x1="10" x2="10.01" y1="16" y2="16"/>',
  sparkles:
    '<path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/><path d="M5 3v4"/><path d="M19 17v4"/><path d="M3 5h4"/><path d="M17 19h4"/>',
  chat:
    '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  code:
    '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
  image:
    '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
  sigma:
    '<path d="M18 7V5a1 1 0 0 0-1-1H6.5a.5.5 0 0 0-.4.8l4.5 6a2 2 0 0 1 0 2.4l-4.5 6a.5.5 0 0 0 .4.8H17a1 1 0 0 0 1-1v-2"/>',
} as const;

const icon = (name: keyof typeof PATHS, size = 20) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;
const appFavicon = (domain: string) =>
  `<img src="https://www.google.com/s2/favicons?sz=64&domain=${domain}" alt="" loading="lazy" />`;


/** Logo aplikasi -- sama dengan web/src/components/Logo.tsx. `id` harus unik per halaman. */
const logo = (id: string, size: number) => `<svg viewBox="0 0 40 40" width="${size}" height="${size}" aria-hidden="true">
  <defs>
    <linearGradient id="${id}bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3ccf9f"/><stop offset=".55" stop-color="#0a7a5d"/><stop offset="1" stop-color="#4a2d7a"/></linearGradient>
    <mask id="${id}m"><rect width="40" height="40" fill="#fff"/><circle cx="29.5" cy="13.5" r="5.5" fill="#000"/><circle cx="23" cy="8.5" r="3.5" fill="#000"/></mask>
  </defs>
  <rect width="40" height="40" rx="11" fill="url(#${id}bg)"/>
  <circle cx="19" cy="21" r="12" fill="#fff" mask="url(#${id}m)"/>
  <g fill="#2a1840"><circle cx="14.5" cy="17" r="2.1"/><circle cx="20.5" cy="22.5" r="2.4"/><circle cx="14" cy="26" r="1.6"/><circle cx="24.5" cy="28" r="1.4"/></g>
  <g fill="#fff"><rect x="29.5" y="8" width="3.6" height="3.6" rx="1"/><rect x="34" y="14" width="2.4" height="2.4" rx=".7" opacity=".75"/><rect x="31" y="4" width="2" height="2" rx=".6" opacity=".55"/></g>
</svg>`;

// ---------- isi ----------

const NAV = [
  ["#preview", "Preview"],
  ["#features", "Features"],
  ["#how", "How it works"],
  ["#security", "Security"],
  ["#faq", "FAQ"],
] as const;

const STATIC_FACTS: [value: string, label: string][] = [
  ["24/7", "Background worker keeps sessions alive"],
  ["1 click", "Copy Cookie-Editor JSON to clipboard"],
  ["AES-256", "GCM encryption for every cookie"],
];

const STEPS: [title: string, text: string][] = [
  ["Admin connects accounts", "The provider accounts are added once by the administrator."],
  ["Worker scrapes cookies", "Each account is signed in and its session cookies are scraped and encrypted."],
  ["You pick and copy", "Open an account or app in the dashboard and click Copy JSON to copy to your clipboard."],
  ["Paste and go", "Open Cookie-Editor on the target website, paste the JSON from your clipboard, and reload."],
];

const PAGES: [icon: keyof typeof PATHS, title: string, text: string][] = [
  ["dashboard", "Dashboard", "Active sessions at a glance: expiry runway, status, pagination, and one-click JSON copy."],
  ["key", "Accounts", "Manage accounts, bulk import username|password, toggle status, and run session checks."],
  ["grid", "Apps", "Search accounts with a compact dropdown, browse app catalogs, and fetch cookies per item."],
  ["sparkles", "AI Tools", "Nine in-dashboard assistants: chat with images, grammar, paraphrase, research citations, translation, and admin-only gateway keys."],
  ["hardDrive", "CDN storage", "Upload and manage images, video, and audio assets linked to each portal account."],
  ["scroll", "Logs", "Sign-ins, cookie access, and worker activity, filterable by IP address."],
  ["users", "Users", "Create users with an optional expiry date and set how long a session lasts."],
  ["book", "Tutorial", "A step-by-step guide to pasting copied cookies into Cookie-Editor."],
];

const SECURITY = [
  "Cookies are encrypted with AES-256-GCM before they touch the database",
  "Signed, httpOnly session cookies that expire on their own",
  "Session lifetime is adjustable from 1 to 1,440 minutes",
  "Signing in again ends the previous session immediately",
  "Five failed sign-ins lock that IP address for 15 minutes",
  "Every sign-in and cookie access is logged with IP and device",
];

const MINI_FEATURES: [icon: keyof typeof PATHS, title: string, text: string][] = [
  ["timer", "Automatic sign-out", "Users are signed out the moment their session ends."],
  ["key", "One active session", "A new sign-in replaces the old one everywhere."],
  ["phone", "Any screen", "Built for phones, tablets, and wide monitors."],
  ["moon", "Light and dark", "Follows your system theme, or pick your own."],
  ["chat", "Paste, drag, send", "Attach screenshots with Ctrl+V or drop files straight into the chat."],
  ["code", "Coding Portal, admin-only", "Issue one multi-model API key and watch usage per model."],
];

// ---------- potongan HTML ----------

/** Tiruan aplikasi interaktif di landing page: sidebar & tab mobile bisa diklik pindah antar menu. */
function dashboardMock(): string {
  const menu: [id: string, ic: keyof typeof PATHS, label: string][] = [
    ["dashboard", "dashboard", "Dashboard"],
    ["accounts", "key", "Accounts"],
    ["apps", "grid", "Apps"],
    ["tools", "sparkles", "AI Tools"],
    ["cdn", "hardDrive", "CDN storage"],
    ["logs", "scroll", "Logs"],
    ["users", "users", "Users"],
    ["tutorial", "book", "Tutorial"],
  ];
  const activeRows: [string, string, string, string, string][] = [
    ["Account 1", "primary", "2m ago", "61d left", "79"],
    ["Account 2", "", "4m ago", "7d left", "79"],
    ["Account 3", "", "6m ago", "28d left", "64"],
  ];
  const allRows: [string, string, string, string, string][] = [
    ["Account 1", "ok", "Active", "2m ago", "61d left"],
    ["Account 2", "ok", "Active", "4m ago", "7d left"],
    ["Account 3", "warn", "Not checked", "—", "—"],
    ["Account 4", "err", "Sign-in failed", "9m ago", "—"],
  ];
  const activity: [boolean, string, string, string][] = [
    [true, "acc-1", "login — 2 cookies, refreshed", "2m"],
    [true, "acc-2", "apps-sync — 79 apps, 437 items", "4m"],
    [true, "acc-1", "item-fetch — cookie JSON copied", "5m"],
  ];
  const head = (title: string, sub: string, btn: string) => `<div class="m-head">
    <div><b>${title}</b><small>${sub}</small></div>
    <div class="m-head-r">${btn ? `<span class="m-btn">${btn}</span>` : ""}<span class="m-avatar">AD</span></div>
  </div>`;
  const mobileTabs = `<div class="m-tabs" role="tablist" aria-label="Preview pages">${menu
    .map(([id, , label], i) => `<button type="button" class="m-tab${i === 0 ? " active" : ""}" data-mock-tab="${id}" data-mock-title="${label}">${label}</button>`)
    .join("")}</div>`;

  return `<div class="screen">
    <aside class="m-side">
      <div class="m-brand">${logo("mk", 28)}<div><b>Cookie Scraping</b><small>Tools</small></div></div>
      <div class="m-label">Pages</div>
      ${menu
        .map(
          ([id, ic, label], i) =>
            `<button type="button" class="m-nav${i === 0 ? " active" : ""}" data-mock-tab="${id}" data-mock-title="${label}">${icon(ic, 14)}<span>${label}</span></button>`,
        )
        .join("")}
      <div class="m-user"><b>admin</b><small>Administrator</small></div>
    </aside>
    <div class="m-main">
      ${mobileTabs}
      <div class="m-pane active" data-mock-pane="dashboard">
        ${head("Dashboard", "Live, updated 4s ago", `${icon("refresh", 12)}<span>Refresh all</span>`)}
        <div class="m-body">
          <div class="m-kpi-strip">
            <div class="m-kpi"><small>Accounts</small><b>14</b><span>2 disabled</span></div>
            <div class="m-kpi"><small>Active sessions</small><b>11 <i>/ 12</i></b><span>Next expiry in 4h</span><div class="m-kpi-bar"><i style="width:92%"></i></div></div>
            <div class="m-kpi"><small>Needs attention</small><b class="err">1</b><span>Expired or sign-in failed</span></div>
            <div class="m-kpi"><small>Worker runs, 24h</small><b>186</b><span>All successful</span></div>
          </div>

          <div class="m-card">
            <div class="m-card-h"><b>Session expiry</b><span class="m-muted">Soonest first</span></div>
            <div class="m-runway-scale"><span></span><div><b class="now">Now</b><span>+20d</span><span>+40d</span><span>+60d</span><span>+80d</span></div><span></span></div>
            <div class="m-runway-row"><span class="m-runway-lbl"><b>Account 4</b><small>user4@portal.id</small></span><span class="m-runway-track"><i class="soon" style="width:8%"></i></span><b class="m-runway-left soon">4h</b></div>
            <div class="m-runway-row"><span class="m-runway-lbl"><b>Account 2</b><small>user2@portal.id</small></span><span class="m-runway-track"><i style="width:18%"></i></span><b class="m-runway-left">7d</b></div>
            <div class="m-runway-row"><span class="m-runway-lbl"><b>Account 1 <em class="m-tag">Primary</em></b><small>user1@portal.id</small></span><span class="m-runway-track"><i style="width:78%"></i></span><b class="m-runway-left">61d</b></div>
          </div>

          <div class="m-card">
            <div class="m-card-h">
              <b>Active accounts</b>
              <div class="m-card-tools"><span class="m-search">${icon("search", 11)}Search name or email</span><span class="m-btn-brand">Manage accounts</span></div>
            </div>
            <div class="m-table">
              <div class="m-tr m-th"><span>Account</span><span>Status</span><span class="m-hide">Checked</span><span class="m-hide">Session</span><span class="m-hide">Apps</span><span class="m-right">Actions</span></div>
              ${activeRows
                .map(
                  ([name, tag, checked, ends, apps]) => `<div class="m-tr">
                <span><b>${name}</b>${tag ? '<i class="m-tag">Primary</i>' : ""}</span>
                <span><span class="m-badge ok">Active</span></span>
                <span class="m-hide m-muted">${checked}</span>
                <span class="m-hide m-muted">${ends}</span>
                <span class="m-hide">${apps} apps</span>
                <span class="m-right"><i class="m-mini">${icon("refresh", 10)}</i><i class="m-export">Copy JSON</i></span>
              </div>`,
                )
                .join("")}
            </div>
            <div class="m-pag"><span>1–10 of 11 accounts</span><span><i class="on">1</i><i>2</i></span></div>
          </div>

          <div class="m-dash-bottom m-activity">
            <div class="m-card">
              <div class="m-card-h"><b>Worker activity</b><div class="m-pills"><i class="on">24h</i><i>7d</i></div></div>
              <div class="m-chart">
                ${[
                  [45, 0], [65, 0], [38, 12], [52, 0], [74, 0], [42, 0], [68, 0], [88, 0],
                  [54, 10], [60, 0], [72, 0], [48, 0], [82, 0], [70, 0], [92, 0], [64, 0],
                ]
                  .map(
                    ([ok, fail]) =>
                      `<span class="m-col">${fail > 0 ? `<i class="fail" style="height:${fail}%"></i>` : ""}<i class="ok" style="height:${ok}%"></i></span>`,
                  )
                  .join("")}
              </div>
              <div class="m-chart-leg"><span><i class="ok"></i>Successful</span><span><i class="fail"></i>Failed</span><span class="m-time">Now</span></div>
            </div>
            <div class="m-card">
              <div class="m-card-h"><b>Recent runs</b><span class="m-link">Open logs</span></div>
              ${activity
                .map(
                  ([ok, acc, msg, t]) =>
                    `<div class="m-run-row"><span class="m-ic-sm ${ok ? "ok" : "err"}">${icon(ok ? "circleCheck" : "alert", 11)}</span><div><b>${acc}</b><span class="m-muted">${msg}</span></div><span class="m-time">${t} ago</span></div>`,
                )
                .join("")}
            </div>
          </div>
        </div>
      </div>

      <div class="m-pane" data-mock-pane="accounts" hidden>
        ${head("Accounts", "11 active · 2 attention · 1 pending", `${icon("key", 12)}<span>Bulk add</span>`)}
        <div class="m-body">
          <div class="m-card">
            <div class="m-card-h">
              <div class="m-pills"><i class="on">All 14</i><i>Active 11</i><i>Attention 2</i><i>Pending 1</i></div>
              <span class="m-search">${icon("search", 11)}username|password</span>
            </div>
            <div class="m-table">
              <div class="m-tr m-th"><span>Account</span><span>Status</span><span class="m-hide">Checked</span><span class="m-hide">Session</span><span class="m-hide">Mode</span><span class="m-right">Actions</span></div>
              ${allRows
                .map(
                  ([name, tone, label, checked, ends]) => `<div class="m-tr">
                <span><b>${name}</b></span>
                <span><span class="m-badge ${tone}">${label}</span></span>
                <span class="m-hide m-muted">${checked}</span>
                <span class="m-hide m-muted">${ends}</span>
                <span class="m-hide m-muted">Enabled</span>
                <span class="m-right"><i class="m-mini">${icon("refresh", 10)}</i><i class="m-export">Check</i></span>
              </div>`,
                )
                .join("")}
            </div>
            <div class="m-pag"><span>1–10 of 14 accounts</span><span><i class="on">1</i><i>2</i></span></div>
          </div>
        </div>
      </div>

      <div class="m-pane" data-mock-pane="apps" hidden>
        ${head("Apps", "Fetch cookies or login details from any account", "")}
        <div class="m-body">
          <div class="m-picker"><span class="m-dot ok"></span><b>Account 1</b><i class="m-tag">Primary</i><span class="m-muted">14 accounts</span><span class="m-link">Search &amp; switch ▾</span></div>
          <div class="m-card">
            <div class="m-card-h">
              <div class="m-pills"><i class="on">All 79</i><i>Cookies 62</i><i>Credentials 12</i><i>Turnitin 1</i></div>
              <span class="m-search">${icon("search", 11)}Search apps, e.g. Netflix or ChatGPT</span>
            </div>
            <div class="m-apps">
              ${[
                ["netflix.com", "Netflix", "Cookies, 12 items"],
                ["chatgpt.com", "ChatGPT", "Cookies, 8 items"],
                ["canva.com", "Canva", "Cookies, 5 items"],
                ["turnitin.com", "Turnitin", "Similarity checker"],
                ["spotify.com", "Spotify", "Cookies, 6 items"],
                ["capcut.com", "CapCut", "Credentials, 4 items"],
                ["grammarly.com", "Grammarly", "Cookies, 4 items"],
                ["claude.ai", "Claude", "Cookies, 3 items"],
                ["perplexity.ai", "Perplexity", "Credentials, 3 items"],
              ]
                .map(
                  ([domain, name, meta]) =>
                    `<div class="m-app"><span class="m-app-ic">${appFavicon(domain)}</span><div class="m-app-meta"><b>${name}</b><small>${meta}</small></div><span class="m-app-chev">›</span></div>`,
                )
                .join("")}
            </div>
          </div>
        </div>
      </div>

      <div class="m-pane" data-mock-pane="tools" hidden>
        ${head("AI Tools", "Chat, coding keys, grammar, research, translation", `${icon("sparkles", 12)}<span>Open on PPE</span>`)}
        <div class="m-body">
          <div class="m-tools">
            ${(
              [
                ["chat", "AI Chat", "Streaming answers, images & files", true],
                ["code", "Coding Portal", "API keys and usage (admin)", false],
                ["sigma", "Grammar & Paraphrase", "Fix or rewrite any text", false],
              ] as [keyof typeof PATHS, string, string, boolean][]
            )
              .map(
                ([ic, name, meta, on]) =>
                  `<div class="m-tool${on ? " on" : ""}"><span class="m-tool-ic">${icon(ic, 13)}</span><div><b>${name}</b><small>${meta}</small></div></div>`,
              )
              .join("")}
          </div>
          <div class="m-card m-chat">
            <div class="m-card-h"><b>AI Chat Assistant</b><span class="m-muted">Typing…</span></div>
            <div class="m-bubble user">Explain the Euler identity with a formula.</div>
            <div class="m-bubble ai">
              <p>Euler's identity ties five constants together:</p>
              <div class="m-math">e<sup>iπ</sup> + 1 = 0</div>
              <div class="m-files"><span>${icon("image", 11)}screenshot.png</span><span>${icon("download", 11)}notes.md</span></div>
            </div>
            <div class="m-composer">${icon("image", 11)}<span>Ctrl+V to paste a screenshot, drag files here…</span>${icon("arrow", 11)}</div>
          </div>
        </div>
      </div>

      <div class="m-pane" data-mock-pane="cdn" hidden>
        ${head("CDN storage", "Upload and manage images, video, and audio", `${icon("refresh", 12)}<span>Reload</span>`)}
        <div class="m-body">
          <div class="m-card">
            <div class="m-card-h"><b>Storage used</b><span class="m-muted">142.4 MB of 1.0 GB</span></div>
            <div class="m-meter"><i style="width:28%"></i></div>
          </div>
          <div class="m-card">
            <div class="m-card-h"><b>Uploaded files</b><span class="m-search">${icon("search", 11)}Filter media…</span></div>
            <div class="m-act"><span class="m-dot ok"></span><b>hero-banner.webp</b><span class="m-muted">Image · 1.8 MB</span><i class="m-export">Copy URL</i></div>
            <div class="m-act"><span class="m-dot ok"></span><b>demo-clip.mp4</b><span class="m-muted">Video · 24.5 MB</span><i class="m-export">Copy URL</i></div>
            <div class="m-act"><span class="m-dot ok"></span><b>intro-audio.mp3</b><span class="m-muted">Audio · 4.2 MB</span><i class="m-export">Copy URL</i></div>
          </div>
        </div>
      </div>

      <div class="m-pane" data-mock-pane="logs" hidden>
        ${head("Logs", "Sign-ins, cookie access, and worker runs", "")}
        <div class="m-body">
          <div class="m-card">
            <div class="m-card-h"><div class="m-pills"><i class="on">Sign-ins</i><i>Cookie access</i><i>Worker</i></div><span class="m-search">Filter IP…</span></div>
            <div class="m-act"><span class="m-dot ok"></span><b>admin</b><span class="m-muted">Signed in · 10.0.14.•</span><span class="m-time">1m ago</span></div>
            <div class="m-act"><span class="m-dot ok"></span><b>member1</b><span class="m-muted">Copied Streaming cookie JSON · 10.0.22.•</span><span class="m-time">4m ago</span></div>
            <div class="m-act"><span class="m-dot err"></span><b>unknown</b><span class="m-muted">Failed sign-in · 192.168.•.•</span><span class="m-time">11m ago</span></div>
          </div>
        </div>
      </div>

      <div class="m-pane" data-mock-pane="users" hidden>
        ${head("Users", "Dashboard accounts, expiry dates, and session TTL", `${icon("users", 12)}<span>Add user</span>`)}
        <div class="m-body">
          <div class="m-card">
            <div class="m-card-h"><b>Users &amp; session security</b><span class="m-muted">Default TTL: 15 min</span></div>
            <div class="m-act"><span class="m-dot ok"></span><b>pro</b><span class="m-muted">Administrator · Never expires</span><span class="m-badge ok">Active</span></div>
            <div class="m-act"><span class="m-dot ok"></span><b>member1</b><span class="m-muted">User · Expires in 28 days</span><span class="m-badge ok">Active</span></div>
            <div class="m-act"><span class="m-dot err"></span><b>trial2</b><span class="m-muted">User · Expired 2 days ago</span><span class="m-badge err">Expired</span></div>
          </div>
        </div>
      </div>

      <div class="m-pane" data-mock-pane="tutorial" hidden>
        ${head("Tutorial", "Import cookies into your browser in 3 steps", "")}
        <div class="m-body">
          <div class="m-grid2">
            <div class="m-card"><b>1. Install Cookie-Editor</b><span class="m-muted">Available for Chrome, Edge, and Firefox.</span></div>
            <div class="m-card"><b>2. Copy JSON</b><span class="m-muted">Pick an active account or app slot and click Copy JSON to copy to clipboard.</span></div>
            <div class="m-card"><b>3. Paste &amp; reload</b><span class="m-muted">Open the target site, paste JSON into Cookie-Editor, and refresh.</span></div>
            <div class="m-card"><b>4. Always fresh</b><span class="m-muted">Background worker re-authenticates before expiry.</span></div>
          </div>
        </div>
      </div>
    </div>
  </div>`;
}

const JSON_SNIPPET = `<span class="p">[</span>
  <span class="p">{</span>
    <span class="k">"domain"</span>: <span class="s">".example.com"</span>,
    <span class="k">"name"</span>: <span class="s">"session_id"</span>,
    <span class="k">"value"</span>: <span class="s">"a91f…c07e"</span>,
    <span class="k">"httpOnly"</span>: <span class="b">true</span>,
    <span class="k">"secure"</span>: <span class="b">true</span>,
    <span class="k">"expirationDate"</span>: <span class="n">1798000000</span>
  <span class="p">}</span>
<span class="p">]</span>`;

function features(): string {
  const sessionRows: [string, number, string][] = [
    ["Account 1", 92, "61d left"],
    ["Account 2", 64, "7d left"],
    ["Account 3", 80, "28d left"],
    ["Account 4", 41, "3d left"],
  ];
  const apps: [string, string, string, string][] = [
    ["netflix.com", "Netflix", "12 items", "Cookies"],
    ["chatgpt.com", "ChatGPT", "8 items", "Cookies"],
    ["canva.com", "Canva", "5 items", "Credentials"],
    ["turnitin.com", "Turnitin", "PPE & AI", "Similarity"],
  ];
  const logs: [string, string, string, boolean][] = [
    ["Sign-in", "admin · Chrome on Windows", "just now", true],
    ["Cookie copy", "user1 · Account 1", "3m ago", true],
    ["Sign-in", "unknown · wrong password", "12m ago", false],
  ];
  return `<div class="bento">
    <article class="card wide reveal">
      <span class="ficon">${icon("zap")}</span>
      <h3>Always-fresh sessions</h3>
      <p>A background worker checks every account and signs in again before its session expires, so the cookies you copy are never stale.</p>
      <div class="viz sessions">
        ${sessionRows
          .map(
            ([n, pct, left], i) =>
              `<div class="srow"><span>${n}</span><div class="sbar"><i style="--w:${pct}%;--d:${i * 120}ms"></i></div><em>${left}</em></div>`,
          )
          .join("")}
        <div class="slegend"><span class="pulse-dot"></span>Re-login scheduled before expiry<span class="snext">Next check in 4m</span></div>
      </div>
    </article>
    <article class="card reveal" style="--d:80ms">
      <span class="ficon">${icon("download")}</span>
      <h3>One-click JSON copy</h3>
      <p>Copy cookies as Cookie-Editor JSON straight to your clipboard, or download cookie.json.</p>
      <pre class="code" aria-label="Example Cookie-Editor JSON">${JSON_SNIPPET}</pre>
    </article>
    <article class="card reveal">
      <span class="ficon">${icon("grid")}</span>
      <h3>Full app catalog</h3>
      <p>Every app the provider offers, with the fetch method for each.</p>
      <ul class="viz apps">
        ${apps
          .map(
            ([domain, n, c, t]) =>
              `<li><span class="alogo">${appFavicon(domain)}</span><span class="aname"><b>${n}</b><small>${c}</small></span><span class="abadge">${t}</span></li>`,
          )
          .join("")}
      </ul>
    </article>
    <article class="card reveal" style="--d:80ms">
      <span class="ficon">${icon("lock")}</span>
      <h3>Encrypted at rest</h3>
      <p>Cookies are sealed with AES-256-GCM before they are stored.</p>
      <div class="viz cipher">
        <div class="cline"><span>session_id</span><b>a91f…c07e</b></div>
        <div class="carrow">${icon("lock", 14)} AES-256-GCM</div>
        <div class="cline enc"><span>stored</span><b>9f3a7be1d0c4…</b></div>
      </div>
    </article>
    <article class="card reveal" style="--d:160ms">
      <span class="ficon">${icon("users")}</span>
      <h3>Roles that make sense</h3>
      <p>Admins manage everything. Users view accounts and fetch cookies.</p>
      <div class="viz roles">
        <div class="role admin"><b>Admin</b><span>Accounts · Users · Logs · Settings</span></div>
        <div class="role"><b>User</b><span>View accounts · Fetch cookies</span></div>
      </div>
    </article>
    <article class="card wide reveal" style="--d:80ms">
      <span class="ficon">${icon("sparkles")}</span>
      <h3>AI tools built into the dashboard</h3>
      <p>Chat with pasted screenshots, check grammar, paraphrase, research citations, and translate files — the same provider accounts, no extra sign-in.</p>
      <div class="viz chatviz">
        <div class="cv-row user"><span>Explain the Euler identity with a formula.</span></div>
        <div class="cv-row ai">
          <span class="cv-text">Euler's identity ties five constants together:</span>
          <span class="cv-math">e<sup>iπ</sup>&nbsp;+&nbsp;1&nbsp;=&nbsp;0</span>
          <span class="cv-files"><i>${icon("image", 11)}screenshot.png</i><i>${icon("download", 11)}notes.md</i></span>
        </div>
        <div class="cv-strip"><span class="cv-chip">${icon("chat", 11)}Chat</span><span class="cv-chip">${icon("sigma", 11)}Grammar</span><span class="cv-chip">${icon("code", 11)}Gateway keys</span><span class="cv-typing">Typing<i></i><i></i><i></i></span></div>
      </div>
    </article>
    <article class="card wide reveal">
      <span class="ficon">${icon("scroll")}</span>
      <h3>Complete access history</h3>
      <p>Know who signed in and who copied or downloaded what, with time, IP address, and device.</p>
      <ul class="viz logs">
        ${logs
          .map(
            ([ev, who, t, ok]) =>
              `<li><span class="ldot ${ok ? "ok" : "err"}"></span><b>${ev}</b><span class="lwho">${who}</span><span class="lip">10.0.•.•</span><em>${t}</em></li>`,
          )
          .join("")}
      </ul>
    </article>
    <article class="card reveal" style="--d:80ms">
      <span class="ficon">${icon("shield")}</span>
      <h3>Brute-force protection</h3>
      <p>After five wrong passwords, that IP address waits 15 minutes before it can try again.</p>
      <div class="viz attempts">${Array.from({ length: 5 }, (_, i) => `<i style="--d:${i * 90}ms"></i>`).join("")}<span>15:00</span></div>
    </article>
  </div>
  <ul class="minis">
    ${MINI_FEATURES.map(
      ([ic, t, d], i) =>
        `<li class="reveal" style="--d:${i * 70}ms"><span class="ficon sm">${icon(ic, 18)}</span><div><b>${esc(t)}</b><span>${esc(d)}</span></div></li>`,
    ).join("")}
  </ul>`;
}

// ---------- gaya ----------

const CSS = `
*,*::before,*::after{box-sizing:border-box}
*{scrollbar-width:thin;scrollbar-color:rgb(214 207 226/.07) transparent}
@supports not (scrollbar-color:auto){::-webkit-scrollbar{width:6px;height:6px}::-webkit-scrollbar-track{background:transparent}::-webkit-scrollbar-thumb{background:rgb(214 207 226/.07);border-radius:999px}::-webkit-scrollbar-thumb:hover{background:rgb(214 207 226/.16)}}
html{color-scheme:dark;scroll-behavior:smooth;scroll-padding-top:5rem;-webkit-text-size-adjust:100%;overflow-x:clip}
body{margin:0;min-height:100vh;color:#efeaf6;background:#120c1c;font:16px/1.65 "Geist Variable","Geist",ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;overflow-x:clip}
a{color:inherit}
:focus-visible{outline:2px solid #7fe7c3;outline-offset:3px;border-radius:6px}
.mono,code,pre{font-family:"Geist Mono Variable","Geist Mono",ui-monospace,SFMono-Regular,Menlo,monospace}
.skip{position:absolute;left:1rem;top:-3rem;z-index:100;padding:.5rem 1rem;border-radius:.5rem;background:#3ccf9f;color:#052a1f;font-weight:600}
.skip:focus{top:1rem}

/* Latar "aurora": dua cahaya lembut yang bergeser sangat pelan + grid tipis. */
.scene{position:fixed;inset:0;z-index:-1;overflow:hidden;pointer-events:none;contain:strict}
.aurora{position:absolute;border-radius:50%;will-change:transform}
.aurora.a{width:76rem;height:48rem;left:-20rem;top:-26rem;background:radial-gradient(closest-side,rgb(60 207 159/.32),transparent);animation:au-a 40s ease-in-out infinite alternate}
.aurora.b{width:70rem;height:46rem;right:-24rem;top:30%;background:radial-gradient(closest-side,rgb(123 92 214/.26),transparent);animation:au-b 48s ease-in-out infinite alternate}
@keyframes au-a{to{transform:translate3d(12rem,5rem,0) scale(1.08)}}
@keyframes au-b{to{transform:translate3d(-12rem,-6rem,0) scale(1.06)}}
.grid{position:absolute;inset:0;background-image:linear-gradient(rgb(255 255 255/.04) 1px,transparent 1px),linear-gradient(90deg,rgb(255 255 255/.04) 1px,transparent 1px);background-size:56px 56px;mask-image:radial-gradient(ellipse 80% 50% at 50% 0%,#000 20%,transparent 75%)}

.wrap{width:100%;max-width:74rem;margin:0 auto;padding:0 1.25rem}
@media (min-width:640px){.wrap{padding:0 2rem}}

/* Navbar */
.nav{position:sticky;top:0;z-index:50;transition:background-color .3s,border-color .3s,backdrop-filter .3s;border-bottom:1px solid transparent}
.nav.scrolled{background:rgb(18 12 28/.72);backdrop-filter:blur(14px) saturate(1.4);-webkit-backdrop-filter:blur(14px) saturate(1.4);border-color:rgb(255 255 255/.07)}
.nav .wrap{display:flex;align-items:center;justify-content:space-between;gap:1rem;height:4.25rem}
.brand{display:flex;align-items:center;gap:.7rem;text-decoration:none}
.brand svg{filter:drop-shadow(0 6px 14px rgb(0 0 0/.35))}
.brand b{display:block;font-size:15px;letter-spacing:-.01em;line-height:1.15}
.brand small{display:block;font-size:10.5px;font-weight:500;letter-spacing:.22em;text-transform:uppercase;color:rgb(255 255 255/.55)}
.links{display:none;gap:.25rem}
.links a{padding:.45rem .8rem;border-radius:999px;font-size:14px;font-weight:500;color:rgb(255 255 255/.7);text-decoration:none;transition:color .2s,background-color .2s}
.links a:hover{color:#fff;background:rgb(255 255 255/.07)}
@media (min-width:900px){.links{display:flex}}

.btn{display:inline-flex;align-items:center;justify-content:center;gap:.5rem;padding:.8rem 1.5rem;border-radius:999px;color:#fff;font-weight:600;font-size:15px;text-decoration:none;white-space:nowrap;transition:transform .2s,background-color .2s,box-shadow .2s}
.btn.primary{background:linear-gradient(135deg,#45d8a8,#0a7a5d);box-shadow:0 10px 30px -10px rgb(60 207 159/.75),inset 0 1px 0 rgb(255 255 255/.2)}
.btn.primary:hover{transform:translateY(-1px);box-shadow:0 16px 36px -10px rgb(60 207 159/.9),inset 0 1px 0 rgb(255 255 255/.2)}
.btn.ghost{border:1px solid rgb(255 255 255/.16);background:rgb(255 255 255/.06)}
.btn.ghost:hover{background:rgb(255 255 255/.12)}
.btn.sm{padding:.55rem 1.1rem;font-size:14px}
.btn svg{transition:transform .2s}
.btn:hover svg{transform:translateX(2px)}

/* Hero */
.hero{text-align:center;padding-top:4.5rem}
h1{margin:0 auto;max-width:54rem;font-size:clamp(2.3rem,6.4vw,4.6rem);line-height:1.04;letter-spacing:-.035em;font-weight:650;text-wrap:balance;color:#fff}
.shine{background:linear-gradient(100deg,#7fe7c3,#c3b0ff);-webkit-background-clip:text;background-clip:text;color:transparent}
.lead{margin:1.4rem auto 0;max-width:40rem;font-size:clamp(1.02rem,2.2vw,1.2rem);color:rgb(239 234 246/.72);text-wrap:pretty}
.cta{display:flex;flex-wrap:wrap;justify-content:center;gap:.75rem;margin-top:2.1rem}
.ticks{display:flex;flex-wrap:wrap;justify-content:center;gap:.5rem 1.4rem;margin:1.6rem 0 0;padding:0;list-style:none;font-size:14px;color:rgb(239 234 246/.65)}
.ticks li{display:flex;align-items:center;gap:.4rem}
.ticks svg{color:#7fe7c3}

/* Pratinjau dashboard */
.preview{position:relative;margin:4rem auto 0;max-width:68rem;perspective:1800px}
.frame{position:relative;border-radius:1.1rem;padding:.55rem;background:linear-gradient(180deg,rgb(255 255 255/.14),rgb(255 255 255/.04));box-shadow:0 40px 120px -30px rgb(60 207 159/.35),0 30px 80px -40px rgb(0 0 0/.9);transform-origin:50% 0}
.js .frame{transform:rotateX(14deg) scale(.96);opacity:0;transition:transform 1.2s cubic-bezier(.16,1,.3,1),opacity .9s ease}
.js .preview.in .frame{transform:none;opacity:1}
.chrome{display:flex;align-items:center;gap:.4rem;padding:.35rem .5rem .6rem}
.chrome i{width:.65rem;height:.65rem;border-radius:50%;background:rgb(255 255 255/.18)}
.chrome i:nth-child(1){background:#f87171}.chrome i:nth-child(2){background:#f6c453}.chrome i:nth-child(3){background:#5fe0b5}
.chrome span{margin-left:.8rem;padding:.15rem 1rem;border-radius:999px;background:rgb(255 255 255/.07);font-size:12px;color:rgb(255 255 255/.55)}
.mock{container-type:inline-size;border-radius:.7rem;overflow:hidden}

.screen{--bg:#110d18;--card:#1a1426;--line:#2e2542;--muted:#a89fba;--brand:#5fe0b5;display:grid;grid-template-columns:12.5em 1fr;font-size:1.45cqw;line-height:1.45;background:var(--bg);color:#ece7f4;text-align:left}
.screen svg{width:1.1em;height:1.1em;flex:none}
.m-side{display:flex;flex-direction:column;gap:.2em;padding:1em .8em;background:#0d0a13;border-right:1px solid #231b33}
.m-brand{display:flex;align-items:center;gap:.6em;margin-bottom:1em;padding:0 .3em}
.m-brand svg{width:2.2em;height:2.2em}
.m-brand b{display:block;font-size:.85em}.m-brand small{display:block;font-size:.6em;letter-spacing:.2em;text-transform:uppercase;color:var(--muted)}
.m-label{padding:0 .6em;font-size:.6em;font-weight:600;letter-spacing:.18em;text-transform:uppercase;color:var(--muted)}
.m-nav{display:flex;align-items:center;gap:.6em;width:100%;border:0;background:transparent;padding:.5em .6em;border-radius:.5em;font:inherit;font-size:.82em;color:rgb(236 231 244/.78);cursor:pointer;text-align:left;transition:background-color .15s,color .15s}
.m-nav:hover{background:rgb(255 255 255/.06);color:#fff}
.m-nav.active{background:#221a32;color:#fff;font-weight:600}.m-nav.active svg{color:var(--brand)}
.m-user{margin-top:auto;padding:.8em .6em 0;border-top:1px solid #231b33}
.m-user b{display:block;font-size:.8em}.m-user small{font-size:.6em;letter-spacing:.15em;text-transform:uppercase;color:var(--muted)}
.m-main{min-width:0}
.m-head{display:flex;align-items:center;justify-content:space-between;gap:1em;padding:.9em 1.4em;border-bottom:1px solid var(--line);background:rgb(26 20 38/.6)}
.m-head b{display:block;font-size:1.05em}.m-head small{display:block;font-size:.7em;color:var(--muted)}
.m-head-r{display:flex;align-items:center;gap:.7em}
.m-btn{display:inline-flex;align-items:center;gap:.4em;padding:.45em .9em;border-radius:999px;background:#271f36;font-size:.72em;font-weight:600}
.m-avatar{display:grid;place-content:center;width:2em;height:2em;border-radius:50%;background:var(--brand);color:#052a1f;font-size:.65em;font-weight:700}
.m-body{display:grid;gap:1em;padding:1.3em 1.4em 1.5em}
.m-kpi-strip{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));overflow:hidden;border-radius:.8em;background:var(--card);border:1px solid var(--line)}
.m-kpi{display:flex;flex-direction:column;gap:.2em;padding:.75em .9em;border-left:1px solid var(--line)}
.m-kpi:first-child{border-left:0}
.m-kpi small{font-size:.66em;color:var(--muted)}
.m-kpi b{font-size:1.35em;letter-spacing:-.02em;line-height:1.15}
.m-kpi b i{font-style:normal;font-size:.62em;font-weight:500;color:var(--muted)}
.m-kpi b.err{color:#ff8399}
.m-kpi span{font-size:.62em;color:var(--muted)}
.m-kpi-bar{height:.28em;border-radius:999px;background:#271f36;overflow:hidden;margin-top:.15em}
.m-kpi-bar i{display:block;height:100%;border-radius:inherit;background:var(--brand)}
.m-runway-scale{display:grid;grid-template-columns:9.5em 1fr 2.8em;gap:.7em;align-items:center;font-size:.6em;color:var(--muted);margin-bottom:.3em}
.m-runway-scale div{display:flex;justify-content:space-between}.m-runway-scale .now{color:var(--brand)}
.m-runway-row{display:grid;grid-template-columns:9.5em 1fr 2.8em;gap:.7em;align-items:center;padding:.3em 0}
.m-runway-lbl{min-width:0}.m-runway-lbl b{display:flex;align-items:center;gap:.3em;font-size:.72em;white-space:nowrap}.m-runway-lbl em{font-style:normal}.m-runway-lbl small{display:block;font-size:.6em;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.m-runway-track{position:relative;display:flex;align-items:center;height:1.15em;border-left:2px solid var(--brand);background:repeating-linear-gradient(90deg,transparent 0 24.8%,rgb(255 255 255/.06) 24.8% 25%)}
.m-runway-track i{display:block;height:.55em;border-radius:0 999px 999px 0;background:var(--brand)}
.m-runway-track i.soon{background:#f6c453}
.m-runway-left{text-align:right;font-size:.72em;font-variant-numeric:tabular-nums}.m-runway-left.soon{color:#f6c453}
.m-card-tools{display:flex;align-items:center;gap:.45em}
.m-btn-brand{padding:.35em .75em;border-radius:.45em;background:var(--brand);color:#052a1f;font-size:.65em;font-weight:700;white-space:nowrap}
.m-dash-bottom{display:grid;grid-template-columns:1.1fr 1fr;gap:.9em;align-items:start}
.m-chart{display:grid;grid-template-columns:repeat(16,minmax(0,1fr));gap:.25em;align-items:end;height:5.4em;padding:.4em 0;border-bottom:1px solid var(--line)}
.m-col{display:flex;flex-direction:column;justify-content:flex-end;height:100%;gap:1px}
.m-col i{display:block;width:100%;border-radius:2px 2px 0 0}
.m-col i.ok{background:var(--brand)}.m-col i.fail{background:#ff8399;border-radius:2px 2px 0 0}
.m-chart-leg{display:flex;align-items:center;gap:.8em;margin-top:.55em;font-size:.62em;color:var(--muted)}
.m-chart-leg span{display:inline-flex;align-items:center;gap:.35em}
.m-chart-leg i{display:inline-block;width:.65em;height:.65em;border-radius:2px}
.m-chart-leg i.ok{background:var(--brand)}.m-chart-leg i.fail{background:#ff8399}.m-chart-leg .m-time{margin-left:auto}
.m-ic-sm{display:grid;place-content:center;width:1.9em;height:1.9em;border-radius:.45em;flex:none}
.m-ic-sm.ok{background:#133a2e;color:#8de6c1}.m-ic-sm.err{background:rgb(255 131 153/.14);color:#ff8399}
.m-run-row{display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:.6em;padding:.45em 0;border-top:1px solid rgb(46 37 66/.7);font-size:.7em}
.m-run-row:first-of-type{border-top:0}
.m-run-row b{display:block}.m-run-row .m-muted{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.m-card{padding:1em 1.1em;border-radius:.8em;background:var(--card);border:1px solid var(--line)}
.m-card-h{display:flex;align-items:center;justify-content:space-between;gap:1em;margin-bottom:.6em}
.m-card-h b{font-size:.85em}
.m-search{display:inline-flex;align-items:center;gap:.4em;padding:.35em .8em;border:1px solid #3c3155;border-radius:.5em;font-size:.65em;color:var(--muted)}
.m-link{font-size:.7em;font-weight:600}
.m-tr{display:grid;grid-template-columns:1.4fr 1.1fr .8fr .9fr .7fr 1.6fr;align-items:center;gap:.6em;padding:.55em 0;border-top:1px solid rgb(46 37 66/.7);font-size:.72em}
.m-th{border-top:0;font-size:.58em;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.m-tr b{font-weight:600}.m-muted{color:var(--muted)}
.m-tag{margin-left:.4em;padding:.1em .5em;border-radius:999px;background:#271f36;font-size:.8em;font-style:normal}
.m-badge{display:inline-block;padding:.15em .6em;border-radius:999px;font-size:.88em;font-weight:600}
.m-badge.ok{background:#133a2e;color:#8de6c1}.m-badge.warn{background:#3f2d0b;color:#f6cf6b}.m-badge.err{background:rgb(255 131 153/.14);color:#ff8399}
.m-right{display:flex;justify-content:flex-end;align-items:center;gap:.4em}
.m-mini{display:grid;place-content:center;width:2em;height:2em;border:1px solid #3c3155;border-radius:999px}
.m-export{padding:.35em .8em;border-radius:999px;background:#271f36;font-style:normal;font-weight:600;white-space:nowrap}
.m-export.off{opacity:.45}
.m-act{display:grid;grid-template-columns:auto auto 1fr auto;align-items:center;gap:.6em;padding:.45em 0;border-top:1px solid rgb(46 37 66/.7);font-size:.7em}
.m-act:first-of-type{border-top:0}
.m-act .m-muted{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.m-dot{width:.55em;height:.55em;border-radius:50%}.m-dot.ok{background:#5fe0b5}.m-dot.err{background:#ff8399}
.m-time{color:var(--muted)}
.m-tabs{display:none;gap:.35em;overflow-x:auto;padding:.6em .9em;border-bottom:1px solid var(--line);background:#0d0a13}
.m-tab{border:1px solid #2e2542;background:transparent;color:var(--muted);padding:.3em .65em;border-radius:999px;font:inherit;font-size:.72em;white-space:nowrap;cursor:pointer}
.m-tab.active{background:#221a32;border-color:var(--brand);color:#fff;font-weight:600}
.m-pane[hidden]{display:none}
.m-pag{display:flex;align-items:center;justify-content:space-between;margin-top:.7em;padding-top:.6em;border-top:1px solid rgb(46 37 66/.5);font-size:.66em;color:var(--muted)}
.m-pag i{display:inline-block;margin-left:.25em;padding:.15em .55em;border-radius:.35em;font-style:normal}
.m-pag i.on{background:var(--brand);color:#052a1f;font-weight:700}
.m-pills{display:flex;flex-wrap:wrap;gap:.3em}
.m-pills i{padding:.2em .55em;border-radius:.4em;background:#211a2e;font-style:normal;font-size:.66em;color:var(--muted)}
.m-pills i.on{background:#2d2342;color:#fff;font-weight:600}
.m-picker{display:flex;align-items:center;gap:.55em;padding:.65em .9em;border-radius:.7em;background:var(--card);border:1px solid var(--line);font-size:.76em}
.m-picker .m-link{margin-left:auto;color:var(--brand)}
.m-grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.75em}
.m-grid2 .m-card{display:flex;flex-direction:column;gap:.35em;font-size:.76em}
.m-apps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.55em;margin-top:.5em}
.m-app{display:flex;align-items:center;gap:.6em;padding:.55em .7em;border-radius:.65em;border:1px solid var(--line);background:rgb(255 255 255/.025);min-width:0}
.m-app-ic{display:flex;align-items:center;justify-content:center;width:2.1em;height:2.1em;border-radius:.45em;background:#271f36;overflow:hidden;flex:none}
.m-app-ic img{width:100%;height:100%;object-fit:contain;padding:.22em}
.m-app-meta{min-width:0;flex:1}.m-app-meta b{display:block;font-size:.78em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.m-app-meta small{display:block;font-size:.64em;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.m-app-chev{color:var(--muted);font-size:1em;flex:none}
.m-card-f{display:flex;align-items:center;justify-content:space-between;margin-top:.4em}
.m-meter{height:.45em;border-radius:999px;background:#271f36;overflow:hidden}
.m-meter i{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,#3ccf9f,#7fe7c3)}
.m-tools{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.55em}
.m-tool{display:flex;align-items:center;gap:.55em;min-width:0;padding:.55em .7em;border-radius:.65em;border:1px solid var(--line);background:rgb(255 255 255/.025)}
.m-tool.on{border-color:rgb(95 224 181/.45);background:rgb(60 207 159/.09)}
.m-tool-ic{display:grid;place-content:center;width:2.1em;height:2.1em;border-radius:.45em;background:#271f36;color:var(--brand);flex:none}
.m-tool b{display:block;font-size:.74em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.m-tool small{display:block;font-size:.6em;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.m-chat{display:flex;flex-direction:column;gap:.55em;font-size:.8em}
.m-bubble{max-width:88%;padding:.55em .8em;border-radius:.8em;font-size:.92em;line-height:1.45}
.m-bubble.user{align-self:flex-end;background:linear-gradient(135deg,#2f9f78,#1c6b4f);color:#eafff5}
.m-bubble.ai{align-self:flex-start;background:rgb(255 255 255/.05);border:1px solid var(--line)}
.m-bubble p{margin:0 0 .3em}
.m-math{display:inline-block;padding:.25em .6em;border-radius:.4em;background:#09060e;border:1px solid rgb(255 255 255/.09);font-family:"Geist Mono Variable","Geist Mono",ui-monospace,monospace;font-size:1.05em;color:#c3b0ff}
.m-math sup{font-size:.62em}
.m-files{display:flex;flex-wrap:wrap;gap:.4em;margin-top:.45em}
.m-files span{display:inline-flex;align-items:center;gap:.35em;padding:.2em .55em;border-radius:999px;background:rgb(255 255 255/.05);border:1px solid var(--line);font-size:.72em;color:var(--muted)}
.m-files span svg{color:var(--brand)}
.m-composer{display:flex;align-items:center;gap:.5em;padding:.5em .8em;border-radius:.7em;border:1px solid var(--line);background:rgb(255 255 255/.03);color:var(--muted);font-size:.74em}
.m-composer span{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.m-composer svg:last-child{color:var(--brand)}
@container (max-width:640px){
  .screen{grid-template-columns:1fr;font-size:3cqw}
  .m-side{display:none}
  .m-tabs{display:flex}
  .m-hide,.m-btn-brand{display:none}
  .m-kpi-strip{grid-template-columns:repeat(2,minmax(0,1fr))}
  .m-kpi:nth-child(3){border-left:0;border-top:1px solid var(--line)}
  .m-kpi:nth-child(4){border-top:1px solid var(--line)}
  .m-runway-scale{display:none}
  .m-runway-row{grid-template-columns:1fr auto}
  .m-runway-track{grid-column:1 / -1;grid-row:2}
  .m-tr{grid-template-columns:1.3fr 1fr 1.4fr}
  .m-grid2,.m-apps,.m-dash-bottom{grid-template-columns:1fr}
  .m-activity{display:none}
  .m-btn span{display:none}
}

/* Section umum */
section.block{padding-top:6rem}
.eyebrow{display:block;margin-bottom:.8rem;font-size:13px;font-weight:600;letter-spacing:.16em;text-transform:uppercase;color:#7fe7c3;text-align:center}
h2{margin:0 auto;max-width:44rem;font-size:clamp(1.8rem,4vw,2.75rem);line-height:1.12;letter-spacing:-.03em;font-weight:650;text-align:center;text-wrap:balance;color:#fff}
.sub{margin:1rem auto 3rem;max-width:38rem;text-align:center;color:rgb(239 234 246/.66);text-wrap:pretty}

/* Fakta singkat */
.facts{display:grid;grid-template-columns:repeat(2,1fr);gap:1rem;margin:5rem 0 0;padding:0;list-style:none}
@media (min-width:860px){.facts{grid-template-columns:repeat(4,1fr)}}
.facts li{padding:1.4rem 1.2rem;border-radius:1rem;text-align:center;background:#150f1f;border:1px solid rgb(255 255 255/.07)}
.facts b{display:block;font-size:clamp(1.6rem,3.5vw,2.2rem);letter-spacing:-.03em;background:linear-gradient(135deg,#fff,#b5f0dc);-webkit-background-clip:text;background-clip:text;color:transparent}
.facts span{font-size:14px;color:rgb(239 234 246/.6)}

/* Kartu */
.card{position:relative;padding:1.6rem;border-radius:1.25rem;background:linear-gradient(180deg,#1a1426,#150f1f);border:1px solid rgb(255 255 255/.08);box-shadow:0 24px 60px -32px rgb(0 0 0/.8);overflow:hidden;transition:border-color .3s,transform .3s}
.card::before{content:"";position:absolute;inset:0;border-radius:inherit;background:radial-gradient(28rem 14rem at 0% 0%,rgb(60 207 159/.1),transparent 60%);pointer-events:none}
.card:hover{border-color:rgb(127 231 195/.3);transform:translateY(-3px)}
.card h3{margin:1rem 0 .35rem;font-size:1.12rem;letter-spacing:-.01em;color:#fff}
.card p{margin:0;font-size:.95rem;color:rgb(239 234 246/.66)}
.ficon{display:inline-grid;place-content:center;width:2.75rem;height:2.75rem;border-radius:.8rem;border:1px solid rgb(127 231 195/.25);background:rgb(60 207 159/.12);color:#7fe7c3}
.ficon.sm{width:2.4rem;height:2.4rem;border-radius:.7rem}

.bento{display:grid;gap:1rem}
@media (min-width:760px){.bento{grid-template-columns:repeat(2,1fr)}}
@media (min-width:1040px){.bento{grid-template-columns:repeat(3,1fr)}.bento .wide{grid-column:span 2}}
.viz{margin-top:1.4rem}

.sessions{display:grid;gap:.95rem}
.srow{display:grid;grid-template-columns:5.5rem 1fr 4.2rem;align-items:center;gap:.8rem;font-size:13px}
.srow em{font-style:normal;color:rgb(239 234 246/.55);text-align:right}
.sbar{height:.55rem;border-radius:999px;background:rgb(255 255 255/.07);overflow:hidden}
.sbar i{display:block;width:var(--w);height:100%;border-radius:inherit;background:linear-gradient(90deg,#3ccf9f,#7fe7c3);transform-origin:0 50%}
.js .sbar i{transform:scaleX(0);transition:transform 1.4s cubic-bezier(.16,1,.3,1) var(--d,0ms)}
.js .in .sbar i{transform:none}
.slegend{display:flex;align-items:center;gap:.5rem;margin-top:.5rem;padding-top:.9rem;border-top:1px solid rgb(255 255 255/.06);font-size:13px;color:rgb(239 234 246/.55)}
.snext{margin-left:auto;white-space:nowrap;padding:.15rem .6rem;border-radius:999px;background:rgb(60 207 159/.12);color:#7fe7c3;font-size:12px;font-weight:600}
.pulse-dot{position:relative;width:.5rem;height:.5rem;border-radius:50%;background:#5fe0b5}
.pulse-dot{box-shadow:0 0 0 3px rgb(95 224 181/.18)}

.code{margin:1.3rem 0 0;padding:1rem 1.1rem;border-radius:.8rem;background:#09060e;border:1px solid rgb(255 255 255/.07);font-size:12.5px;line-height:1.6;color:#d6cfe2;overflow-x:auto}
.code .k{color:#c3b0ff}.code .s{color:#7fe7c3}.code .b{color:#f6c453}.code .n{color:#f9a8d4}.code .p{color:#6b6279}

.apps{display:grid;gap:.5rem;margin:1.3rem 0 0;padding:0;list-style:none}
.apps li{display:flex;align-items:center;gap:.7rem;padding:.55rem .7rem;border-radius:.7rem;background:rgb(255 255 255/.035);border:1px solid rgb(255 255 255/.06);font-size:13px}
.alogo{display:flex;align-items:center;justify-content:center;width:1.9rem;height:1.9rem;border-radius:.5rem;background:#271f36;overflow:hidden;flex:none}
.alogo img{width:100%;height:100%;object-fit:contain;padding:.25rem}
.aname{flex:1;min-width:0}.aname b{display:block;font-weight:600}.aname small{color:rgb(239 234 246/.5)}
.abadge{padding:.15rem .55rem;border-radius:999px;background:#133a2e;color:#8de6c1;font-size:11.5px;font-weight:600;white-space:nowrap}

.cipher{display:grid;gap:.5rem}
.cline{display:flex;justify-content:space-between;gap:1rem;padding:.6rem .8rem;border-radius:.6rem;background:rgb(255 255 255/.04);font-size:12.5px;font-family:"Geist Mono Variable","Geist Mono",ui-monospace,monospace}
.cline span{color:rgb(239 234 246/.5)}.cline.enc b{color:#c3b0ff}
.carrow{display:flex;align-items:center;justify-content:center;gap:.4rem;font-size:12px;font-weight:600;color:#7fe7c3}

.roles{display:grid;gap:.5rem}
.role{padding:.7rem .9rem;border-radius:.7rem;background:rgb(255 255 255/.04);border:1px solid rgb(255 255 255/.06)}
.role b{display:block;font-size:14px}.role span{font-size:12.5px;color:rgb(239 234 246/.55)}
.role.admin{border-color:rgb(195 176 255/.3);background:rgb(123 92 214/.1)}.role.admin b{color:#ddd0ff}

.logs{display:grid;gap:.45rem;margin:1.4rem 0 0;padding:0;list-style:none}
.logs li{display:grid;grid-template-columns:auto 8rem 1fr auto auto;align-items:center;gap:.8rem;padding:.6rem .8rem;border-radius:.7rem;background:rgb(255 255 255/.035);font-size:13px}
.ldot{width:.5rem;height:.5rem;border-radius:50%}.ldot.ok{background:#5fe0b5}.ldot.err{background:#ff8399}
.lwho{color:rgb(239 234 246/.6);overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.lip{font-family:"Geist Mono Variable","Geist Mono",ui-monospace,monospace;color:#7fe7c3;font-size:12px}
.logs em{font-style:normal;color:rgb(239 234 246/.45);font-size:12px}
@media (max-width:560px){.logs li{grid-template-columns:auto 1fr auto}.lwho,.lip{display:none}}

.attempts{display:flex;align-items:center;gap:.45rem}
.attempts i{width:1.6rem;height:.5rem;border-radius:999px;background:#ff8399}
.js .attempts i{opacity:.15;transition:opacity .4s ease var(--d)}
.js .in .attempts i{opacity:1}
.attempts span{margin-left:auto;padding:.2rem .6rem;border-radius:999px;background:rgb(255 131 153/.12);color:#fca5a5;font:600 12.5px "Geist Mono Variable","Geist Mono",ui-monospace,monospace}
.chatviz{display:grid;gap:.55rem;margin:1.4rem 0 0}
.cv-row{display:flex}
.cv-row span{max-width:80%;padding:.5rem .8rem;border-radius:.8rem;font-size:13.5px;line-height:1.5}
.cv-row.user{justify-content:flex-end}
.cv-row.user span{background:linear-gradient(135deg,#2f9f78,#1c6b4f);color:#eafff5}
.cv-row.ai{justify-content:flex-start}
.cv-row.ai span{background:rgb(255 255 255/.045);border:1px solid rgb(255 255 255/.07)}
.cv-row.ai span+span{margin-top:.4rem;max-width:80%}
.cv-text{display:block}
.cv-math{display:inline-block;align-self:baseline;padding:.15rem .55rem;border-radius:.45rem;background:#09060e;border:1px solid rgb(255 255 255/.09);font-family:"Geist Mono Variable","Geist Mono",ui-monospace,monospace;color:#c3b0ff}
.cv-math sup{font-size:.7em}
.cv-files{display:flex;flex-wrap:wrap;gap:.4rem}
.cv-files i{display:inline-flex;align-items:center;gap:.3rem;padding:.2rem .6rem;border-radius:999px;background:rgb(255 255 255/.05);border:1px solid rgb(255 255 255/.08);font-size:12px;font-style:normal;color:rgb(239 234 246/.65)}
.cv-files svg{color:#7fe7c3}
.cv-strip{display:flex;flex-wrap:wrap;align-items:center;gap:.4rem;margin-top:.35rem;padding-top:.8rem;border-top:1px solid rgb(255 255 255/.06)}
.cv-chip{display:inline-flex;align-items:center;gap:.35rem;padding:.25rem .7rem;border-radius:999px;border:1px solid rgb(255 255 255/.1);background:rgb(255 255 255/.04);font-size:12.5px}
.cv-chip svg{color:#7fe7c3}
.cv-typing{display:inline-flex;align-items:center;gap:.15rem;margin-left:auto;padding:.25rem .7rem;border-radius:999px;background:rgb(60 207 159/.1);color:#7fe7c3;font-size:12.5px;font-weight:600}
.cv-typing i{width:.3rem;height:.3rem;border-radius:50%;background:#7fe7c3;animation:cv-blink 1.2s infinite}
.cv-typing i:nth-child(2){animation-delay:.2s}
.cv-typing i:nth-child(3){animation-delay:.4s}
@keyframes cv-blink{0%,100%{opacity:.25}50%{opacity:1}}
@media (prefers-reduced-motion:reduce){.cv-typing i{animation:none}}

.minis{display:grid;gap:1rem;margin:1rem 0 0;padding:0;list-style:none}
@media (min-width:640px){.minis{grid-template-columns:repeat(2,1fr)}}
@media (min-width:1040px){.minis{grid-template-columns:repeat(4,1fr)}}
.minis li{display:flex;gap:.85rem;align-items:flex-start;padding:1.1rem;border-radius:1rem;background:#0d0a13;border:1px solid rgb(255 255 255/.07)}
.minis b{display:block;font-size:15px;color:#fff}.minis span{font-size:13.5px;color:rgb(239 234 246/.6)}

/* Halaman di dalam aplikasi */
.pages{display:grid;gap:1rem;margin:0;padding:0;list-style:none}
@media (min-width:640px){.pages{grid-template-columns:repeat(2,1fr)}}
@media (min-width:1040px){.pages{grid-template-columns:repeat(4,1fr)}}
.pages li{padding:1.3rem}
.pages h3{margin-top:.9rem}

/* Langkah */
.steps{position:relative;display:grid;gap:1rem;margin:0;padding:0;list-style:none;counter-reset:s}
@media (min-width:760px){.steps{grid-template-columns:repeat(2,1fr)}}
@media (min-width:1040px){.steps{grid-template-columns:repeat(4,1fr)}.steps::before{content:"";position:absolute;left:12%;right:12%;top:2.95rem;height:1px;background:linear-gradient(90deg,transparent,rgb(127 231 195/.45),rgb(195 176 255/.45),transparent)}}
.steps li{text-align:center}
.num{position:relative;display:inline-grid;place-content:center;width:2.9rem;height:2.9rem;border-radius:50%;font-weight:700;color:#fff;background:linear-gradient(135deg,#3ccf9f,#7b5cd6);box-shadow:0 0 0 6px #120d1a,0 10px 28px -8px rgb(60 207 159/.8)}

/* Keamanan */
.sec{display:grid;gap:2.5rem;align-items:center}
@media (min-width:900px){.sec{grid-template-columns:1.1fr 1fr}}
.sec h2,.sec .eyebrow,.sec .sub{text-align:left;margin-left:0}
.sec .sub{margin-bottom:1.6rem}
.checks{display:grid;gap:.8rem;margin:0;padding:0;list-style:none}
.checks li{display:flex;gap:.75rem;align-items:flex-start;color:rgb(239 234 246/.82)}
.checks svg{flex:none;margin-top:.2rem;padding:.2rem;width:1.3rem;height:1.3rem;border-radius:50%;background:rgb(60 207 159/.18);color:#7fe7c3}
.vault{position:relative;display:grid;place-items:center;aspect-ratio:1/1;max-width:26rem;width:100%;margin:0 auto;overflow:hidden;border-radius:50%;contain:paint}
.ring{position:absolute;inset:8px;border-radius:50%;border:1px dashed rgb(127 231 195/.22);animation:spin 90s linear infinite}
.ring.r2{inset:12%;border-style:solid;border-color:rgb(195 176 255/.16);animation:none}
.ring.r3{inset:24%;border-color:rgb(127 231 195/.15)}
@keyframes spin{to{transform:rotate(360deg)}}
.vault-core{position:relative;display:grid;place-content:center;justify-items:center;gap:.5rem;width:42%;aspect-ratio:1/1;border-radius:2rem;background:linear-gradient(145deg,#3ccf9f,#4a2d7a);box-shadow:0 30px 80px -20px rgb(60 207 159/.6),inset 0 1px 0 rgb(255 255 255/.25);color:#fff;text-align:center}
.vault-core svg{width:38%;height:auto}
.vault-core b{font:600 12px "Geist Mono Variable","Geist Mono",ui-monospace,monospace;letter-spacing:.04em}

/* FAQ */
.faq{max-width:50rem;margin:0 auto;display:grid;gap:.75rem}
.faq details{border-radius:1rem;background:#0d0a13;border:1px solid rgb(255 255 255/.08);transition:border-color .2s,background-color .2s}
.faq details[open]{background:#1b1428;border-color:rgb(127 231 195/.25)}
.faq summary{display:flex;align-items:center;justify-content:space-between;gap:1rem;padding:1.1rem 1.35rem;cursor:pointer;font-weight:600;color:#fff;list-style:none}
.faq summary::-webkit-details-marker{display:none}
.faq summary::after{content:"";flex:none;width:.55rem;height:.55rem;margin:-.2rem .2rem 0 0;border-right:2px solid #7fe7c3;border-bottom:2px solid #7fe7c3;transform:rotate(45deg);transition:transform .25s}
.faq details[open] summary::after{transform:rotate(-135deg);margin-top:.25rem}
.faq details p{margin:0;padding:0 1.35rem 1.2rem;color:rgb(239 234 246/.7)}

/* Penutup */
.final{position:relative;margin:6rem 0 0;padding:4rem 1.5rem;border-radius:1.75rem;text-align:center;overflow:hidden;background:linear-gradient(135deg,rgb(60 207 159/.22),rgb(123 92 214/.22));border:1px solid rgb(255 255 255/.1)}
.final::before{content:"";position:absolute;inset:0;background:radial-gradient(40rem 20rem at 50% 120%,rgb(127 231 195/.25),transparent 60%);pointer-events:none}
.final h2{position:relative}
.final p{position:relative;margin:1rem auto 2rem;max-width:34rem;color:rgb(239 234 246/.75)}
.final .cta{position:relative;margin:0}
.note{margin:2rem auto 0;max-width:42rem;text-align:center;font-size:14px;color:rgb(239 234 246/.5)}
footer{margin-top:4rem;border-top:1px solid rgb(255 255 255/.07)}
footer .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:1rem;padding-top:1.75rem;padding-bottom:2rem;font-size:13px;color:rgb(239 234 246/.5)}
footer nav{display:flex;flex-wrap:wrap;gap:1.2rem}
footer a{text-decoration:none}footer a:hover{color:#fff}

/* Animasi muncul: hanya opacity + transform (murah untuk GPU). Tanpa JS semua tampil. */
.js .reveal{opacity:0;transform:translate3d(0,22px,0);transition:opacity .8s ease var(--d,0ms),transform .8s cubic-bezier(.16,1,.3,1) var(--d,0ms)}
.js .reveal.in{opacity:1;transform:none}
.js .card.reveal.in:hover{transform:translateY(-3px);transition-delay:0ms}
.hero-in{animation:up .9s cubic-bezier(.16,1,.3,1) both}
.hero-in.d1{animation-delay:.08s}.hero-in.d2{animation-delay:.16s}.hero-in.d3{animation-delay:.24s}
@keyframes up{from{opacity:0;transform:translate3d(0,18px,0)}}

@media (max-width:640px){
  .hero{padding-top:2.5rem}
  .cta .btn{flex:1 1 100%}
  .final .cta .btn{flex:1 1 100%}
  section.block{padding-top:4.5rem}
  .aurora.a{width:38rem;height:26rem;left:-14rem;top:-10rem}
  .aurora.b{width:34rem;height:24rem;right:-14rem}
}
@media (prefers-reduced-motion:reduce){
  *,*::before,*::after{animation:none!important;transition:none!important}
  html{scroll-behavior:auto}
}`;

const SCRIPT = `(function(){
  var reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var els = document.querySelectorAll(".reveal");
  if (reduce || !("IntersectionObserver" in window)) {
    els.forEach(function (e) { e.classList.add("in"); });
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });
    els.forEach(function (e) { io.observe(e); });
  }
  var nav = document.querySelector(".nav"), ticking = false;
  function onScroll() { nav.classList.toggle("scrolled", window.scrollY > 8); ticking = false; }
  addEventListener("scroll", function () { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  onScroll();
  var preview = document.getElementById("preview");
  if (preview) {
    var titleEl = preview.querySelector(".chrome span");
    var tabs = preview.querySelectorAll("[data-mock-tab]");
    var panes = preview.querySelectorAll("[data-mock-pane]");
    tabs.forEach(function (btn) {
      btn.addEventListener("click", function () {
        var id = btn.getAttribute("data-mock-tab");
        var title = btn.getAttribute("data-mock-title");
        tabs.forEach(function (t) { t.classList.toggle("active", t.getAttribute("data-mock-tab") === id); });
        panes.forEach(function (p) {
          var on = p.getAttribute("data-mock-pane") === id;
          p.classList.toggle("active", on);
          p.hidden = !on;
        });
        if (titleEl && title) titleEl.textContent = title;
      });
    });
  }
})();`;

// ---------- halaman ----------

export function renderLanding(base: string, fonts: LandingFonts = {}, signedIn = false, userCount = 0): string {
  const facts: [value: string, label: string][] = [
    ...STATIC_FACTS,
    [userCount.toLocaleString("en-US"), userCount === 1 ? "User account created by admins" : "User accounts created by admins"],
  ];
  const faqLd = jsonLd({
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQ.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
  });
  const howToLd = jsonLd({
    "@context": "https://schema.org",
    "@type": "HowTo",
    name: "How to scrape and import session cookies with Cookie Scraping Tools",
    description: DESCRIPTION,
    step: STEPS.map(([name, text], i) => ({
      "@type": "HowToStep",
      position: i + 1,
      name,
      text,
    })),
  });
  const fontFace = (family: string, url?: string) =>
    url
      ? `@font-face{font-family:"${family}";font-style:normal;font-display:swap;font-weight:100 900;src:url("${esc(url)}") format("woff2")}`
      : "";
  const preload = (url?: string) =>
    url ? `<link rel="preload" href="${esc(url)}" as="font" type="font/woff2" crossorigin />` : "";

  const navCta = signedIn
    ? `<a class="btn ghost sm" href="/dashboard">${icon("dashboard", 16)}Dashboard</a>`
    : `<a class="btn ghost sm" href="/login">${icon("login", 16)}Sign in</a>`;
  const heroCta = signedIn
    ? `<a class="btn primary" href="/dashboard">Dashboard ${icon("arrow", 18)}</a>`
    : `<a class="btn primary" href="/login">Open the dashboard ${icon("arrow", 18)}</a>`;
  const finalCta = signedIn
    ? `<a class="btn primary" href="/dashboard">Dashboard ${icon("arrow", 18)}</a>`
    : `<a class="btn primary" href="/login">Sign in ${icon("arrow", 18)}</a>`;
  const footerCta = signedIn ? `<a href="/dashboard">Dashboard</a>` : `<a href="/login">Sign in</a>`;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#120c1c" />
    <meta name="color-scheme" content="dark" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <script>document.documentElement.classList.add("js")</script>
    ${headTags(base, "/")}
    ${howToLd}
    ${faqLd}
    ${preload(fonts.sans)}
    <style>${fontFace("Geist Variable", fonts.sans)}${fontFace("Geist Mono Variable", fonts.mono)}${CSS}</style>
  </head>
  <body>
    <a class="skip" href="#main">Skip to content</a>
    <div class="scene" aria-hidden="true">
      <div class="aurora a"></div><div class="aurora b"></div>
      <div class="grid"></div>
    </div>

    <header class="nav">
      <div class="wrap">
        <a class="brand" href="/" aria-label="${esc(NAME)} home">${logo("nv", 38)}<span><b>Cookie Scraping</b><small>Tools</small></span></a>
        <nav class="links" aria-label="Sections">${NAV.map(([href, label]) => `<a href="${href}">${label}</a>`).join("")}</nav>
        ${navCta}
      </div>
    </header>

    <main id="main">
      <section class="hero wrap">
        <h1 class="hero-in">Automated <span class="shine">Cookie Scraping,</span> ready to paste.</h1>
        <p class="lead hero-in d1">${esc(DESCRIPTION)}</p>
        <div class="cta hero-in d2">
          ${heroCta}
          <a class="btn ghost" href="#features">Explore features</a>
        </div>
        <ul class="ticks hero-in d3">
          <li>${icon("check", 16)}Automatic re-login</li>
          <li>${icon("check", 16)}1-click Copy JSON</li>
          <li>${icon("check", 16)}AES-256-GCM encryption</li>
        </ul>

        <div class="preview reveal" id="preview">
          <div class="frame">
            <div class="chrome" aria-hidden="true"><i></i><i></i><i></i><span>Dashboard</span></div>
            <div class="mock" role="region" aria-label="Interactive preview of the application pages">${dashboardMock()}</div>
          </div>
        </div>

        <ul class="facts">
          ${facts.map(([v, l], i) => `<li class="reveal" style="--d:${i * 80}ms"><b>${esc(v)}</b><span>${esc(l)}</span></li>`).join("")}
        </ul>
      </section>

      <section class="block wrap" id="features" aria-labelledby="features-h">
        <span class="eyebrow reveal">Features</span>
        <h2 id="features-h" class="reveal">Everything you need for automated cookie scraping</h2>
        <p class="sub reveal">The worker handles cookie scraping in the background. You open the dashboard and copy.</p>
        ${features()}
      </section>

      <section class="block wrap" aria-labelledby="pages-h">
        <span class="eyebrow reveal">Inside the app</span>
        <h2 id="pages-h" class="reveal">Eight pages, zero clutter</h2>
        <p class="sub reveal">Each page does one job well, on desktop and on your phone.</p>
        <ul class="pages">
          ${PAGES.map(
            ([ic, t, d], i) =>
              `<li class="card reveal" style="--d:${i * 70}ms"><span class="ficon">${icon(ic)}</span><h3>${esc(t)}</h3><p>${esc(d)}</p></li>`,
          ).join("")}
        </ul>
      </section>

      <section class="block wrap" id="how" aria-labelledby="how-h">
        <span class="eyebrow reveal">How it works</span>
        <h2 id="how-h" class="reveal">How cookie scraping works in four steps</h2>
        <p class="sub reveal">Set up once. After that, fresh cookies are always one click away.</p>
        <ol class="steps">
          ${STEPS.map(
            ([t, d], i) =>
              `<li class="card reveal" style="--d:${i * 90}ms"><span class="num">${i + 1}</span><h3>${esc(t)}</h3><p>${esc(d)}</p></li>`,
          ).join("")}
        </ol>
      </section>

      <section class="block wrap" id="security" aria-labelledby="security-h">
        <div class="sec">
          <div>
            <span class="eyebrow reveal">Security</span>
            <h2 id="security-h" class="reveal">Built to protect every session</h2>
            <p class="sub reveal">Session cookies are as sensitive as passwords, so they are treated that way.</p>
            <ul class="checks">
              ${SECURITY.map((s, i) => `<li class="reveal" style="--d:${i * 60}ms">${icon("check", 14)}<span>${esc(s)}</span></li>`).join("")}
            </ul>
          </div>
          <div class="vault reveal" aria-hidden="true">
            <div class="ring"></div>
            <div class="ring r2"></div>
            <div class="ring r3"></div>
            <div class="vault-core">${icon("shield", 64)}<b>AES-256-GCM</b></div>
          </div>
        </div>
      </section>

      <section class="block wrap" id="faq" aria-labelledby="faq-h">
        <span class="eyebrow reveal">FAQ</span>
        <h2 id="faq-h" class="reveal">Questions and answers</h2>
        <p class="sub reveal">Short answers to what people ask most.</p>
        <div class="faq">
          ${FAQ.map(
            ([q, a], i) =>
              `<details class="reveal" style="--d:${Math.min(i, 5) * 50}ms"${i === 0 ? " open" : ""}><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`,
          ).join("")}
        </div>
      </section>

      <section class="wrap">
        <div class="final reveal">
          <h2>Ready for fresh cookies?</h2>
          <p>Sign in with the account your administrator gave you and copy your first Cookie-Editor JSON in seconds.</p>
          <div class="cta">
            ${finalCta}
            <a class="btn ghost" href="#how">See how it works</a>
          </div>
        </div>
        <p class="note">Use it only with accounts you are allowed to use, and follow the terms of service of the provider.</p>
      </section>
    </main>

    <footer>
      <div class="wrap">
        <a class="brand" href="/" aria-label="${esc(NAME)} home">${logo("ft", 30)}<span><b>Cookie Scraping</b><small>Tools</small></span></a>
        <nav aria-label="Footer">${NAV.map(([href, label]) => `<a href="${href}">${label}</a>`).join("")}${footerCta}</nav>
        <span>© ${new Date().getFullYear()} ${esc(NAME)}</span>
      </div>
    </footer>
    <script>${SCRIPT}</script>
  </body>
</html>
`;
}


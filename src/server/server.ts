import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import fastifyStatic from "@fastify/static";
import fastifyCookie from "@fastify/cookie";
import { mkdir, readFile, readdir, unlink, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { basename, dirname, extname, join, resolve } from "node:path";
import { assertServerConfig, config } from "./config.js";
import { renderLanding } from "./landing.js";
import { makeSession, verifySession } from "./crypto.js";
import {
  authenticate,
  countUsers,
  createUser,
  deleteUser,
  listUsers,
  normalizeUsername,
  passwordProblem,
  principalFor,
  setPassword,
  setUserExpiry,
  setUserSessionTtl,
  signOutUser,
  usernameProblem,
  type Principal,
} from "./users.js";
import {
  ACCOUNT_CHECK_MAX_SEC,
  ACCOUNT_CHECK_MIN_SEC,
  FETCH_DELAY_MAX_SEC,
  FETCH_DELAY_MIN_SEC,
  SESSION_TTL_MAX_SEC,
  SESSION_TTL_MIN_SEC,
  getAccountCheckIntervalSec,
  getFetchDelaySec,
  getSessionTtlSec,
  setAccountCheckIntervalSec,
  setFetchDelaySec,
  setSessionTtlSec,
} from "./settings.js";
import {
  MAX_ACCOUNTS,
  accountByEmail,
  countAccounts,
  createAccount,
  createAccountsBulk,
  deleteAccount,
  getAccount,
  listAccounts,
  listAllAccounts,
  listPortalApps,
  listPortalItems,
  getPortalApp,
  getPortalItem,
  ensurePortalItem,
  markItemFetch,
  markItemCredsFetch,
  saveItemCookies,
  saveItemCreds,
  latestItemCookies,
  latestItemCreds,
  latestCookies,
  recentRuns,
  latestItemSnapshot,
  searchAppsAcrossAccounts,
  recordItemFetch,
  syncAccountsFromEnv,
  updateAccount,
  type AccountRow,
} from "./accounts.js";
import {
  deleteCdnFileLive,
  fetchCdnListLive,
  fetchAppLogoLive,
  fetchItemCookiesLive,
  fetchItemCredsLive,
  fetchListAccountsLive,
  fetchManualAccountsLive,
  fetchDownloaderStatusLive,
  fetchAttachmentLive,
  submitDownloaderRequestLive,
  fetchSimilarityAllLive,
  fetchSimilarityProgressLive,
  fetchSimilarityStatusLive,
  runPpeToolLive,
  runPythonLines,
  submitSimilarityCheckLive,
  uploadCdnAssetLive,
} from "./portal.js";
import { refreshAccountLocked } from "./refresh.js";
import { buildAppsBundle, cancelBackup, defaultDailyCap, defaultDelaySec, getBackupJob, getBackupPreview, startBackup } from "./backup.js";
import { logRun } from "./db.js";
import { KEEP_ACCESS_LOGS, listAccessLogs, listTurnitinAccessLogs, logAccess } from "./access.js";
import { BusyError, apiLimiter, passwordGate, refundAttempt, requestLimiter, takeAttempt } from "./ratelimit.js";
import { contentSecurityPolicy } from "./security.js";
import { renderIndex, renderLlms, renderRobots, renderSitemap, siteUrl } from "./seo.js";

declare module "fastify" {
  interface FastifyRequest {
    user: Principal | null;
    /** exp (unix seconds) sesi yang sedang dipakai, buat frontend menjadwalkan auto-logout. */
    sessionExpiresAt: number | null;
  }
  interface FastifyContextConfig {
    /** Tanpa nilai ini sebuah rute /api HANYA untuk admin. */
    access?: "public" | "user";
  }
}

assertServerConfig();
syncAccountsFromEnv();

const __dirname = dirname(fileURLToPath(import.meta.url));
const uiDist = join(__dirname, "../../web/dist");

const app = Fastify({
  logger: { level: process.env.LOG_LEVEL ?? "info" },
  trustProxy: config.trustProxy || false,
  // Semua body API kecil (login, user, pengaturan): tolak yang besar sebelum dibaca.
  bodyLimit: 16 * 1024,
  // Klien yang mengirim request sangat pelan (slowloris) diputus setelah 30 detik.
  // Hanya berlaku untuk MENERIMA request, jadi refresh yang lama tetap aman.
  requestTimeout: 30_000,
});

// Lapisan pertama: batas request per IP untuk semua alamat, lalu yang lebih
// ketat untuk /api. Didaftarkan sebelum hook lain supaya banjir request
// berhenti di sini, sebelum cek sesi atau database.
app.addHook("onRequest", async (req, reply) => {
  const isApi = req.url.startsWith("/api/");
  const wait = requestLimiter.hit(req.ip) || (isApi ? apiLimiter.hit(req.ip) : 0);
  if (!wait) return;
  reply.code(429).header("Retry-After", wait);
  return isApi
    ? reply.send({ error: `Too many requests. Try again in ${plural(wait, "second")}.` })
    : reply.type("text/plain; charset=utf-8").send("Too many requests. Please slow down.");
});

// Header keamanan di setiap respons; CSP hanya untuk halaman HTML.
app.addHook("onSend", async (req, reply, payload) => {
  reply
    .header("X-Content-Type-Options", "nosniff")
    .header("X-Frame-Options", "DENY")
    .header("Referrer-Policy", "strict-origin-when-cross-origin")
    .header("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()")
    .header("Cross-Origin-Opener-Policy", "same-origin");
  if (config.secureCookie) reply.header("Strict-Transport-Security", "max-age=31536000");
  if (typeof payload === "string" && String(reply.getHeader("content-type")).startsWith("text/html")) {
    reply.header("Content-Security-Policy", contentSecurityPolicy(payload));
  }
  return payload;
});

await app.register(fastifyCookie);
// wildcard:true (default) -- melayani file di web/dist per-request (bukan daftar
// rute statis yang di-scan sekali saat startup), supaya build UI baru (hash file
// berubah) langsung kebaca tanpa perlu restart proses web.
await app.register(fastifyStatic, { root: uiDist });

const COOKIE_NAME = "cv_session";
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
/** null/undefined -> tidak pernah kedaluwarsa. undefined (hasil) berarti nilainya tidak valid.
 * Boleh berupa waktu yang sudah lewat (admin memang bisa langsung menonaktifkan akun). */
function parseExpiresAt(raw: unknown): number | null | undefined {
  if (raw === null || raw === undefined) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : undefined;
}
/** Rute yang juga boleh diakses role "user": melihat data dan mengambil cookie. */
const USER = { config: { access: "user" as const } };

app.decorateRequest("user", null);
app.decorateRequest("sessionExpiresAt", null);

app.addHook("onRequest", async (req, reply) => {
  // Cek pola rute yang BENAR-BENAR dicocokkan router, bukan req.url mentah: router
  // men-decode URL, jadi "/%61pi/accounts" tetap masuk ke "/api/accounts".
  if (!req.routeOptions.url?.startsWith("/api/")) return;
  const { access } = req.routeOptions.config;
  if (access === "public") return;
  const session = verifySession(req.cookies[COOKIE_NAME]);
  req.user = principalFor(session);
  req.sessionExpiresAt = req.user ? (session!.exp ?? null) : null;
  if (!req.user) return reply.code(401).send({ error: "Not signed in" });
  if (access !== "user" && req.user.role !== "admin") return reply.code(403).send({ error: "Admin access required" });
});

app.post<{ Body: { username?: unknown; password?: unknown } }>("/api/login", { config: { access: "public" } }, async (req, reply) => {
  const username = normalizeUsername(req.body?.username);
  const password = req.body?.password;
  // Username/password yang mustahil valid ditolak tanpa hashing (scrypt mahal
  // untuk input panjang) -- tetap dihitung sebagai percobaan di bawah.
  const plausible = username.length > 0 && username.length <= 64 && typeof password === "string" && password.length <= 256;
  const { retryAfterSec, firstBlock } = takeAttempt(req.ip);
  if (retryAfterSec) {
    const message = `Too many failed attempts. Try again in ${plural(Math.ceil(retryAfterSec / 60), "minute")}.`;
    if (firstBlock) logAccess(req, "login", { ok: false, username, message: "Blocked: too many failed attempts" });
    reply.code(429).header("Retry-After", retryAfterSec);
    return { error: message };
  }
  let auth: Awaited<ReturnType<typeof authenticate>>;
  try {
    auth = plausible ? await passwordGate(() => authenticate(username, password as string)) : { ok: false, reason: "invalid" };
  } catch (e) {
    if (!(e instanceof BusyError)) throw e;
    // Terlalu banyak login sekaligus (kemungkinan serangan dari banyak IP):
    // tolak tanpa menyentuh CPU, dan jangan hitung sebagai percobaan gagal.
    refundAttempt(req.ip);
    reply.code(503).header("Retry-After", 5);
    return { error: "The server is busy. Try again in a few seconds." };
  }
  if (!auth.ok) {
    const message = auth.reason === "expired" ? "This account has expired. Contact the admin." : "Wrong username or password";
    logAccess(req, "login", { ok: false, username, message });
    reply.code(auth.reason === "expired" ? 403 : 401);
    return { error: message };
  }
  const user = auth.principal;
  refundAttempt(req.ip);
  logAccess(req, "login", { ok: true, username: user.username });
  const ttlSec = user.sessionTtlSec ?? getSessionTtlSec();
  const token = makeSession(user, ttlSec);
  reply.setCookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: config.secureCookie,
    path: "/",
    maxAge: ttlSec,
  });
  return { username: user.username, role: user.role, expiresAt: verifySession(token)?.exp ?? null };
});

app.get("/api/me", USER, async (req) => ({
  username: req.user!.username,
  role: req.user!.role,
  expiresAt: req.sessionExpiresAt,
}));

// ---------- keamanan sesi (khusus admin) ----------

app.get("/api/settings/session", async () => ({
  ttlSec: getSessionTtlSec(),
  minSec: SESSION_TTL_MIN_SEC,
  maxSec: SESSION_TTL_MAX_SEC,
}));

app.put<{ Body: { ttlSec?: unknown } }>("/api/settings/session", async (req, reply) => {
  const raw = Number(req.body?.ttlSec);
  if (!Number.isFinite(raw) || raw < SESSION_TTL_MIN_SEC || raw > SESSION_TTL_MAX_SEC) {
    reply.code(400);
    return { error: `Session lifetime must be between ${SESSION_TTL_MIN_SEC} and ${SESSION_TTL_MAX_SEC} seconds` };
  }
  const ttlSec = setSessionTtlSec(raw);
  logAccess(req, "settings-change", { ok: true, message: `Session lifetime changed to ${ttlSec}s (new logins only)` });
  return { ttlSec };
});

app.get("/api/settings/worker", async () => ({
  checkIntervalSec: getAccountCheckIntervalSec(),
  minSec: ACCOUNT_CHECK_MIN_SEC,
  maxSec: ACCOUNT_CHECK_MAX_SEC,
  fetchDelaySec: getFetchDelaySec(),
  minFetchDelaySec: FETCH_DELAY_MIN_SEC,
  maxFetchDelaySec: FETCH_DELAY_MAX_SEC,
}));

app.put<{ Body: { checkIntervalSec?: unknown; fetchDelaySec?: unknown } }>("/api/settings/worker", async (req, reply) => {
  const hasCheck = req.body?.checkIntervalSec !== undefined;
  const hasDelay = req.body?.fetchDelaySec !== undefined;
  if (!hasCheck && !hasDelay) {
    reply.code(400);
    return { error: "Provide checkIntervalSec or fetchDelaySec" };
  }
  let checkIntervalSec = getAccountCheckIntervalSec();
  let fetchDelaySec = getFetchDelaySec();
  if (hasCheck) {
    const raw = Number(req.body?.checkIntervalSec);
    if (!Number.isFinite(raw) || raw < ACCOUNT_CHECK_MIN_SEC || raw > ACCOUNT_CHECK_MAX_SEC) {
      reply.code(400);
      return { error: `Check interval must be between ${ACCOUNT_CHECK_MIN_SEC} and ${ACCOUNT_CHECK_MAX_SEC} seconds` };
    }
    checkIntervalSec = setAccountCheckIntervalSec(raw);
    logAccess(req, "settings-change", { ok: true, message: `Auto-check interval changed to ${Math.round(checkIntervalSec / 60)}m` });
  }
  if (hasDelay) {
    const raw = Number(req.body?.fetchDelaySec);
    if (!Number.isFinite(raw) || raw < FETCH_DELAY_MIN_SEC || raw > FETCH_DELAY_MAX_SEC) {
      reply.code(400);
      return { error: `Fetch-all delay must be between ${FETCH_DELAY_MIN_SEC} and ${FETCH_DELAY_MAX_SEC} seconds` };
    }
    fetchDelaySec = setFetchDelaySec(raw);
    logAccess(req, "settings-change", { ok: true, message: `Fetch-all worker delay changed to ${fetchDelaySec}s` });
  }
  return { checkIntervalSec, fetchDelaySec };
});

// ---------- manajemen user (khusus admin) ----------

app.get("/api/users", async () => listUsers());

app.post<{ Body: { username?: unknown; password?: unknown; expiresAt?: unknown } }>("/api/users", async (req, reply) => {
  const username = normalizeUsername(req.body?.username);
  const problem = usernameProblem(username) ?? passwordProblem(req.body?.password);
  if (problem) {
    reply.code(400);
    return { error: problem };
  }
  const expiresAt = parseExpiresAt(req.body?.expiresAt);
  if (expiresAt === undefined) {
    reply.code(400);
    return { error: "Invalid expiry date" };
  }
  if (!(await createUser(username, req.body.password as string, expiresAt))) {
    reply.code(409);
    return { error: "Username already exists" };
  }
  reply.code(201);
  return { ok: true };
});

app.put<{ Params: { id: string }; Body: { password?: unknown } }>("/api/users/:id/password", async (req, reply) => {
  const problem = passwordProblem(req.body?.password);
  if (problem) {
    reply.code(400);
    return { error: problem };
  }
  if (!(await setPassword(Number(req.params.id), req.body.password as string))) {
    reply.code(404);
    return { error: "User not found" };
  }
  return { ok: true };
});

app.delete<{ Params: { id: string } }>("/api/users/:id", async (req, reply) => {
  if (!deleteUser(Number(req.params.id))) {
    reply.code(404);
    return { error: "User not found" };
  }
  return { ok: true };
});

/** Tanggal akun ini berhenti berlaku (mis. langganan N hari) -- expiresAt null berarti tidak
 * pernah kedaluwarsa. Ditegakkan baik di login (authenticate()) maupun sesi yang sedang
 * berjalan (principalFor()), jadi begitu lewat, user ini langsung tidak bisa login/dipakai lagi. */
app.put<{ Params: { id: string }; Body: { expiresAt?: unknown } }>("/api/users/:id/expiry", async (req, reply) => {
  const expiresAt = parseExpiresAt(req.body?.expiresAt);
  if (expiresAt === undefined) {
    reply.code(400);
    return { error: "Invalid expiry date" };
  }
  if (!setUserExpiry(Number(req.params.id), expiresAt)) {
    reply.code(404);
    return { error: "User not found" };
  }
  return { expiresAt };
});

/** Masa berlaku sesi KHUSUS user ini -- ttlSec null berarti kembali pakai default global. */
app.put<{ Params: { id: string }; Body: { ttlSec?: unknown } }>("/api/users/:id/session", async (req, reply) => {
  const id = Number(req.params.id);
  const raw = req.body?.ttlSec;
  let ttlSec: number | null;
  if (raw === null) {
    ttlSec = null;
  } else {
    const n = Number(raw);
    if (!Number.isFinite(n) || n < SESSION_TTL_MIN_SEC || n > SESSION_TTL_MAX_SEC) {
      reply.code(400);
      return { error: `Session lifetime must be between ${SESSION_TTL_MIN_SEC} and ${SESSION_TTL_MAX_SEC} seconds` };
    }
    ttlSec = n;
  }
  if (!setUserSessionTtl(id, ttlSec)) {
    reply.code(404);
    return { error: "User not found" };
  }
  logAccess(req, "settings-change", {
    ok: true,
    message: ttlSec === null ? `Session lifetime for user #${id} reset to default` : `Session lifetime for user #${id} set to ${ttlSec}s`,
  });
  return { ttlSec };
});

/** Membatalkan semua sesi aktif user ini seketika (tanpa harus mengganti password-nya). */
app.post<{ Params: { id: string } }>("/api/users/:id/sign-out", async (req, reply) => {
  const id = Number(req.params.id);
  if (!signOutUser(id)) {
    reply.code(404);
    return { error: "User not found" };
  }
  logAccess(req, "force-logout", { ok: true, message: `Forced sign-out of user #${id}` });
  return { ok: true };
});

app.post("/api/logout", USER, async (req, reply) => {
  reply.clearCookie(COOKIE_NAME, { path: "/" });
  logAccess(req, "logout", { ok: true });
  return { ok: true };
});

// ---------- akun login otomatis (sumber cookie) ----------

const primaryAccountId = () => listAccounts()[0]?.id ?? null;

function accountDto(a: AccountRow, primaryId: string | null) {
  return {
    id: a.id,
    label: a.label,
    email: a.email,
    status: a.status,
    lastCheckedAt: a.last_checked_at,
    lastRefreshedAt: a.last_refreshed_at,
    expiresAt: a.expires_at,
    lastError: a.last_error,
    appCount: listPortalApps(a.id).length,
    isPrimary: a.id === primaryId,
    /** false = dinonaktifkan admin; worker melewatinya dan Refresh ditolak. */
    enabled: !!a.active,
    /** "env" = dari .env (password dikelola di sana), "ui" = dibuat dari dashboard. */
    source: a.source,
  };
}

const hasControlChars = (s: string) => /[\u0000-\u001f\u007f]/.test(s);
const validLogin = (s: string) => s.length >= 1 && s.length <= 200 && !/\s/.test(s) && !hasControlChars(s);
const validLabel = (s: string) => s.length >= 1 && s.length <= 100 && !hasControlChars(s);
const validPassword = (s: string) => s.length >= 1 && s.length <= 500 && !/[\u0000\r\n]/.test(s);

app.get("/api/accounts", USER, async (req) => {
  // Admin melihat akun yang dinonaktifkan juga (supaya bisa diaktifkan lagi);
  // role user hanya melihat akun aktif.
  const accounts = req.user!.role === "admin" ? listAllAccounts() : listAccounts();
  const primaryId = primaryAccountId();
  return accounts.map((a) => accountDto(a, primaryId));
});

app.get<{ Params: { id: string } }>("/api/accounts/:id", USER, async (req, reply) => {
  const a = getAccount(req.params.id);
  if (!a || (!a.active && req.user!.role !== "admin")) {
    reply.code(404);
    return { error: "Account not found" };
  }
  return accountDto(a, primaryAccountId());
});

/** Tambah akun login otomatis dari dashboard (tanpa edit .env / restart worker). */
app.post<{ Body: { label?: unknown; email?: unknown; password?: unknown; active?: unknown } }>(
  "/api/accounts",
  async (req, reply) => {
    if (countAccounts() >= MAX_ACCOUNTS) {
      reply.code(409);
      return { error: `Account limit reached (${MAX_ACCOUNTS}). Delete an unused account first.` };
    }
    const email = typeof req.body?.email === "string" ? req.body.email.trim() : "";
    const labelRaw = typeof req.body?.label === "string" ? req.body.label.trim() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const label = labelRaw || email;
    if (!validLogin(email)) {
      reply.code(400);
      return { error: "Enter a valid username or email (no spaces)" };
    }
    if (!validLabel(label)) {
      reply.code(400);
      return { error: "Label must be 1-100 characters" };
    }
    if (!validPassword(password)) {
      reply.code(400);
      return { error: "Password must be 1-500 characters" };
    }
    if (accountByEmail(email)) {
      reply.code(409);
      return { error: "An account with this email already exists" };
    }
    if (req.body?.active !== undefined && typeof req.body.active !== "boolean") {
      reply.code(400);
      return { error: "active must be true or false" };
    }
    const row = createAccount({ label, email, password, active: req.body?.active !== false });
    logAccess(req, "account-change", {
      ok: true,
      accountId: row.id,
      message: `Added account ${row.label} (${row.source})`,
    });
    reply.code(201);
    return accountDto(row, primaryAccountId());
  },
);

/** Tambah banyak akun sekaligus dari input baris username|password. */
app.post<{ Body: { lines?: unknown; active?: unknown } }>("/api/accounts/bulk", async (req, reply) => {
  if (typeof req.body?.lines !== "string") {
    reply.code(400);
    return { error: "lines must be a string" };
  }
  if (req.body?.active !== undefined && typeof req.body.active !== "boolean") {
    reply.code(400);
    return { error: "active must be true or false" };
  }
  const active = req.body?.active !== false;
  const existing = new Set(listAllAccounts().map((a) => a.email.toLowerCase()));
  const seen = new Set<string>();
  const remaining = Math.max(0, MAX_ACCOUNTS - existing.size);

  const toCreate: { label: string; email: string; password: string; active: boolean }[] = [];
  const skipped: { line: number; username: string; reason: string }[] = [];
  const errors: { line: number; username: string; reason: string }[] = [];
  let nonEmpty = 0;

  const rawLines = req.body.lines.split(/\r?\n/);
  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i]!;
    if (!raw.trim()) continue;
    nonEmpty++;
    const line = i + 1;
    const sep = raw.indexOf("|");
    if (sep === -1) {
      errors.push({ line, username: "", reason: "Missing '|' separator (expected username|password)" });
      continue;
    }
    const username = raw.slice(0, sep).trim();
    const password = raw.slice(sep + 1);
    if (!validLogin(username)) {
      errors.push({ line, username: username.slice(0, 60), reason: "Username/email must be 1-200 chars without spaces" });
      continue;
    }
    if (!validPassword(password)) {
      errors.push({ line, username, reason: "Password must be 1-500 characters" });
      continue;
    }
    const key = username.toLowerCase();
    if (seen.has(key)) {
      skipped.push({ line, username, reason: "Duplicate in input" });
      continue;
    }
    if (existing.has(key)) {
      skipped.push({ line, username, reason: "Already exists" });
      continue;
    }
    if (toCreate.length >= remaining) {
      errors.push({ line, username, reason: `Account limit reached (${MAX_ACCOUNTS})` });
      continue;
    }
    seen.add(key);
    toCreate.push({ label: username.slice(0, 100), email: username, password, active });
  }

  if (nonEmpty === 0) {
    reply.code(400);
    return { error: "Enter at least one username|password line" };
  }

  const rows = createAccountsBulk(toCreate);
  if (rows.length > 0) {
    logAccess(req, "account-change", {
      ok: true,
      message: `Bulk added ${plural(rows.length, "account")}`,
    });
  }
  if (rows.length === 0 && errors.length > 0 && skipped.length === 0) {
    reply.code(400);
    return { error: errors[0]!.reason, created: [], skipped, errors };
  }
  const primaryId = primaryAccountId();
  reply.code(rows.length > 0 ? 201 : 200);
  return {
    created: rows.map((r) => accountDto(r, primaryId)),
    skipped,
    errors,
  };
});

/**
 * Ubah akun: label/email/password (khusus akun buatan dashboard) dan
 * enable/disable (semua akun). Akun .env hanya bisa di-enable/disable di sini;
 * kredensialnya tetap dikelola di .env supaya tidak tertimpa saat restart.
 */
app.put<{ Params: { id: string }; Body: { label?: unknown; email?: unknown; password?: unknown; active?: unknown } }>(
  "/api/accounts/:id",
  async (req, reply) => {
    const a = getAccount(req.params.id);
    if (!a) {
      reply.code(404);
      return { error: "Account not found" };
    }
    const patch: { label?: string; email?: string; password?: string; active?: boolean } = {};
    const touchesCreds = req.body?.label !== undefined || req.body?.email !== undefined || req.body?.password !== undefined;
    if (touchesCreds && a.source === "env") {
      reply.code(400);
      return { error: "This account comes from .env. Edit its credentials there; only enable/disable is allowed here." };
    }
    if (req.body?.label !== undefined) {
      const label = typeof req.body.label === "string" ? req.body.label.trim() : "";
      if (!validLabel(label)) {
        reply.code(400);
        return { error: "Label must be 1-100 characters" };
      }
      patch.label = label;
    }
    if (req.body?.email !== undefined) {
      const email = typeof req.body.email === "string" ? req.body.email.trim() : "";
      if (!validLogin(email)) {
        reply.code(400);
        return { error: "Enter a valid username or email (no spaces)" };
      }
      const other = accountByEmail(email);
      if (other && other.id !== a.id) {
        reply.code(409);
        return { error: "An account with this email already exists" };
      }
      patch.email = email;
    }
    if (req.body?.password !== undefined) {
      const password = typeof req.body.password === "string" ? req.body.password : "";
      if (!validPassword(password)) {
        reply.code(400);
        return { error: "Password must be 1-500 characters" };
      }
      patch.password = password;
    }
    if (req.body?.active !== undefined) {
      if (typeof req.body.active !== "boolean") {
        reply.code(400);
        return { error: "active must be true or false" };
      }
      patch.active = req.body.active;
    }
    if (patch.active === true && a.source === "env" && !config.accounts.some((x) => x.id === a.id)) {
      reply.code(400);
      return { error: "This account was removed from .env. Add its ACCOUNT_n_* lines back before enabling it." };
    }
    if (!Object.keys(patch).length) {
      reply.code(400);
      return { error: "Nothing to update" };
    }
    const row = updateAccount(a.id, patch)!;
    const changes = [
      patch.active !== undefined ? (patch.active ? "enabled" : "disabled") : null,
      patch.label !== undefined ? "label" : null,
      patch.email !== undefined ? "email" : null,
      patch.password !== undefined ? "password" : null,
    ].filter(Boolean);
    logAccess(req, "account-change", {
      ok: true,
      accountId: a.id,
      message: `Updated account ${row.label}: ${changes.join(", ")}`,
    });
    return accountDto(row, primaryAccountId());
  },
);

/** Hapus akun buatan dashboard beserta snapshot/cookie itemnya. Akun .env tidak bisa dihapus di sini. */
app.delete<{ Params: { id: string } }>("/api/accounts/:id", async (req, reply) => {
  const a = getAccount(req.params.id);
  if (!a) {
    reply.code(404);
    return { error: "Account not found" };
  }
  if (a.source === "env") {
    reply.code(400);
    return { error: "Accounts from .env cannot be deleted here. Disable it instead, or remove its ACCOUNT_n_* lines from .env." };
  }
  if (!deleteAccount(a.id)) {
    reply.code(500);
    return { error: "Could not delete account" };
  }
  logAccess(req, "account-change", { ok: true, message: `Deleted account ${a.label} (${a.email})` });
  return { ok: true };
});


/** Katalog app (Netflix, Canva, dst). Disinkron otomatis oleh worker, murni metadata. */
app.get<{ Params: { id: string }; Querystring: { source?: string } }>("/api/accounts/:id/apps", USER, async (req) => {
  const source = req.query.source === "backup" ? "backup" : "live";
  const apps = listPortalApps(req.params.id, source);
  return apps.map((a) => ({
    appId: a.app_id,
    name: a.name,
    category: a.category,
    targetType: a.target_type,
    logo: a.logo,
    url: a.url,
    note: a.note,
    isDesktopOnly: !!a.is_desktop_only,
    itemCount: listPortalItems(req.params.id, a.app_id, source).length,
    hiddenInLive: !!a.hidden_in_live,
  }));
});

/** Cari app lintas semua akun aktif, termasuk filter slot yang sudah siap pakai. */
app.get<{ Querystring: { q?: string; onlyFetched?: string; limit?: string } }>("/api/apps/search", USER, async (req) => {
  const q = typeof req.query.q === "string" ? req.query.q : "";
  const onlyFetched = req.query.onlyFetched === "1" || req.query.onlyFetched === "true";
  const limit = readInt(req.query.limit, 60) ?? 60;
  return searchAppsAcrossAccounts({ q, onlyFetched, limit });
});

const LOGO_FILE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,120}\.(png|jpe?g|webp|svg|gif)$/i;
const LOGO_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".gif": "image/gif",
};
const LOGO_CACHE_DIR = join(dirname(resolve(config.dbPath)), "app-logos");
const inFlightLogos = new Map<string, Promise<Buffer | null>>();
const logoQueue: (() => void)[] = [];
let activeLogoFetches = 0;

async function runLogoFetch<T>(fn: () => Promise<T>): Promise<T> {
  if (activeLogoFetches >= 6) {
    await new Promise<void>((resolve) => logoQueue.push(resolve));
  }
  activeLogoFetches++;
  try {
    return await fn();
  } finally {
    activeLogoFetches--;
    logoQueue.shift()?.();
  }
}

/** Proxy + cache logo app dari CDN provider agar tidak kena Cloudflare 403 di browser. */
app.get<{ Params: { file: string } }>("/api/app-logo/:file", USER, async (req, reply) => {
  const { file } = req.params;
  if (!LOGO_FILE_RE.test(file)) {
    reply.code(400);
    return { error: "Invalid logo filename" };
  }
  const cachedPath = join(LOGO_CACHE_DIR, file);
  const mime = LOGO_MIME[extname(file).toLowerCase()] ?? "application/octet-stream";
  const sendImage = (buf: Buffer) =>
    reply
      .type(mime)
      .header("Cache-Control", "public, max-age=604800, immutable")
      .header("X-Content-Type-Options", "nosniff")
      .header("Content-Security-Policy", "sandbox")
      .send(buf);

  try {
    return sendImage(await readFile(cachedPath));
  } catch {
    // cache miss -> fetch once via curl_cffi
  }

  let pending = inFlightLogos.get(file);
  if (!pending) {
    pending = runLogoFetch(async () => {
      const res = await fetchAppLogoLive(file);
      if (!res.ok) return null;
      const buf = Buffer.from(res.data, "base64");
      await mkdir(LOGO_CACHE_DIR, { recursive: true });
      await writeFile(cachedPath, buf).catch(() => {});
      return buf;
    }).finally(() => inFlightLogos.delete(file));
    inFlightLogos.set(file, pending);
  }

  const buf = await pending;
  if (!buf) {
    reply.code(404);
    return { error: "Logo not found" };
  }
  return sendImage(buf);
});

/** Item/slot akun di dalam 1 app. */
app.get<{ Params: { id: string; appId: string }; Querystring: { source?: string } }>(
  "/api/accounts/:id/apps/:appId/items",
  USER,
  async (req) => {
    const source = req.query.source === "backup" ? "backup" : "live";
    return listPortalItems(req.params.id, req.params.appId, source).map((it) => ({
      itemId: it.item_id,
      itemName: it.item_name,
      url: it.url,
      lastFetchedAt: it.last_fetched_at,
      lastCookieCount: it.last_cookie_count,
      lastError: it.last_error,
      lastCredsFetchedAt: it.last_creds_fetched_at,
      lastCredsError: it.last_creds_error,
      hasCreds: !!it.has_creds,
      hiddenInLive: !!it.hidden_in_live,
    }));
  },
);

/** Trigger login ulang manual untuk 1 akun (tombol "Refresh" di dashboard). */
app.post<{ Params: { id: string } }>("/api/accounts/:id/refresh", async (req, reply) => {
  const res = await refreshAccountLocked(req.params.id, "manual");
  if (!res.ok) {
    const conflict = res.error?.includes("already being refreshed") || res.error?.includes("disabled");
    reply.code(res.rateLimited ? 429 : conflict ? 409 : 502);
    return { error: res.error };
  }
  return { ok: true, cookieCount: res.cookieCount };
});

/**
 * Trigger login ulang untuk SEMUA akun aktif, satu per satu dengan jeda di
 * refreshAccount (untuk menghindari rate limit 429). Jika portal membalas 429,
 * hentikan sisa antrean agar worker melanjutkan otomatis setelah cooldown.
 */
app.post("/api/accounts/refresh-all", async () => {
  const accounts = listAccounts();
  const results: { id: string; ok: boolean; error?: string; cookieCount?: number; rateLimited?: boolean }[] = [];
  for (let i = 0; i < accounts.length; i++) {
    const a = accounts[i]!;
    const res = await refreshAccountLocked(a.id, "manual");
    results.push({ id: a.id, ...res });
    if (res.rateLimited) {
      for (const rest of accounts.slice(i + 1)) {
        results.push({ id: rest.id, ok: false, rateLimited: true, error: "Paused due to HTTP 429 cooldown; worker will resume." });
      }
      break;
    }
  }
  return { results };
});

// ---------- backup cookie APP (admin) ----------
//
// Berbeda dari tombol "Get" per item: job ini memindai katalog app tiap akun,
// mengambil cookie item yang belum punya snapshot satu per satu dengan jeda,
// berhenti di batas harian per app, lalu menyiapkan satu bundel unduhan.
// Berjalan di latar belakang supaya request HTTP tidak menggantung.

/** Angka bulat dari body/query, atau null kalau bukan angka. */
function readInt(value: unknown, fallback: number): number | null {
  if (value === undefined || value === null || value === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.floor(n);
}

app.post<{ Body: { delaySec?: unknown; dailyCap?: unknown } }>("/api/backup/apps/start", async (req, reply) => {
  const delaySec = readInt(req.body?.delaySec, defaultDelaySec());
  if (delaySec === null || delaySec < config.backup.minDelaySec || delaySec > config.backup.maxDelaySec) {
    reply.code(400);
    return { error: `Delay must be between ${config.backup.minDelaySec} and ${config.backup.maxDelaySec} seconds` };
  }
  const dailyCap = readInt(req.body?.dailyCap, defaultDailyCap());
  if (dailyCap === null || dailyCap < config.backup.minAppDailyCap || dailyCap > config.backup.maxAppDailyCap) {
    reply.code(400);
    return {
      error: `Daily cap must be between ${config.backup.minAppDailyCap} and ${config.backup.maxAppDailyCap} per app per 24 hours`,
    };
  }
  const res = startBackup({ delaySec, dailyCap });
  if (!res.ok) {
    reply.code(409);
    return { error: res.error };
  }
  logAccess(req, "backup", {
    ok: true,
    message: `App cookie backup started: ${res.job.totalItems} item(s), ${delaySec}s delay, cap ${dailyCap}/app/24h`,
  });
  return { ok: true, job: res.job };
});

app.get<{ Querystring: { delaySec?: string; dailyCap?: string } }>("/api/backup/apps/status", async (req) => {
  const job = getBackupJob();
  const rawDelay = readInt(req.query.delaySec, job?.delaySec ?? defaultDelaySec()) ?? defaultDelaySec();
  const rawCap = readInt(req.query.dailyCap, job?.dailyCap ?? defaultDailyCap()) ?? defaultDailyCap();
  const delaySec = Math.min(Math.max(rawDelay, config.backup.minDelaySec), config.backup.maxDelaySec);
  const dailyCap = Math.min(Math.max(rawCap, config.backup.minAppDailyCap), config.backup.maxAppDailyCap);
  return {
    job,
    defaultDelaySec: defaultDelaySec(),
    minDelaySec: config.backup.minDelaySec,
    maxDelaySec: config.backup.maxDelaySec,
    defaultDailyCap: defaultDailyCap(),
    minDailyCap: config.backup.minAppDailyCap,
    maxDailyCap: config.backup.maxAppDailyCap,
    preview: getBackupPreview(delaySec, dailyCap),
  };
});

app.post("/api/backup/apps/cancel", async (req, reply) => {
  if (!cancelBackup()) {
    reply.code(409);
    return { error: "No backup is running" };
  }
  logAccess(req, "backup", { ok: true, message: "App cookie backup cancelled by admin" });
  return { ok: true };
});

// ---------- background fetch-all job per akun/app (USER) ----------

app.get<{ Params: { id: string } }>("/api/accounts/:id/fetch-job", USER, async (req) => ({
  job: getBackupJob(),
  delaySec: defaultDelaySec(),
  minDelaySec: config.backup.minDelaySec,
  maxDelaySec: config.backup.maxDelaySec,
  dailyCap: defaultDailyCap(),
}));

app.post<{
  Params: { id: string };
  Body: { appId?: unknown; source?: unknown; kind?: unknown; refresh?: unknown; delaySec?: unknown; dailyCap?: unknown };
}>("/api/accounts/:id/fetch-job/start", USER, async (req, reply) => {
  const accountId = req.params.id;
  const appId = typeof req.body?.appId === "string" && req.body.appId.trim() ? req.body.appId.trim() : undefined;
  const source = req.body?.source === "backup" ? "backup" : "live";
  const kind = req.body?.kind === "creds" ? "creds" : "cookies";
  const refresh = req.body?.refresh === true;
  const delaySec = readInt(req.body?.delaySec, defaultDelaySec());
  if (delaySec === null || delaySec < config.backup.minDelaySec || delaySec > config.backup.maxDelaySec) {
    reply.code(400);
    return { error: `Delay must be between ${config.backup.minDelaySec} and ${config.backup.maxDelaySec} seconds` };
  }
  const dailyCap = readInt(req.body?.dailyCap, defaultDailyCap());
  if (dailyCap === null || dailyCap < config.backup.minAppDailyCap || dailyCap > config.backup.maxAppDailyCap) {
    reply.code(400);
    return {
      error: `Daily cap must be between ${config.backup.minAppDailyCap} and ${config.backup.maxAppDailyCap} per app per 24 hours`,
    };
  }
  const res = startBackup({ accountId, appId, source, kind, refresh, delaySec, dailyCap });
  if (!res.ok) {
    reply.code(res.error.includes("already running") ? 409 : 400);
    return { error: res.error };
  }
  logAccess(req, "backup", {
    ok: true,
    accountId,
    itemId: appId,
    message: `${refresh ? "Refresh-all" : "Fetch-all"} (${kind}, ${source}) started: ${res.job.totalItems} item(s), ${delaySec}s delay`,
  });
  return { ok: true, job: res.job };
});

app.post<{ Params: { id: string } }>("/api/accounts/:id/fetch-job/cancel", USER, async (req, reply) => {
  const current = getBackupJob();
  if (!current || current.status !== "running") {
    reply.code(409);
    return { error: "No fetch job is running" };
  }
  if (req.user!.role !== "admin" && current.scopeAccountId && current.scopeAccountId !== req.params.id) {
    reply.code(403);
    return { error: "Cannot cancel a job for another account" };
  }
  if (req.user!.role !== "admin" && !current.scopeAccountId) {
    reply.code(403);
    return { error: "Admin access required to cancel a global backup job" };
  }
  cancelBackup();
  logAccess(req, "backup", { ok: true, accountId: req.params.id, message: "Fetch-all worker job cancelled" });
  return { ok: true };
});

/** Unduh bundel semua cookie app yang sudah tersimpan (tanpa memanggil provider). */
app.get("/api/backup/apps.json", async (req, reply) => {
  const bundle = buildAppsBundle();
  logAccess(req, "backup", {
    ok: true,
    cookieCount: bundle.cookieCount,
    message: `Downloaded app cookie bundle (${bundle.accountCount} account(s), ${bundle.itemCount} item(s))`,
  });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  reply.header("Cache-Control", "no-store");
  reply.header("Content-Disposition", `attachment; filename="cookie-backup-apps-${stamp}.json"`);
  return bundle;
});

/**
 * Token Bearer untuk consumer-api. Snapshot cookie bisa saja sudah kedaluwarsa
 * (mis. worker sedang berhenti), jadi kalau token tidak ada atau JWT-nya sudah
 * lewat masa berlaku, login ulang dulu supaya tombol "Get" tetap bekerja.
 */
async function portalAccessToken(accountId: string): Promise<string | null> {
  const read = () => latestCookies(accountId)?.find((c) => c.name === "accessToken")?.value ?? null;
  const usable = (token: string | null) => {
    if (!token) return false;
    try {
      const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"));
      // Sisakan 1 menit supaya request tidak keburu kedaluwarsa di tengah jalan.
      return typeof payload.exp === "number" ? payload.exp * 1000 > Date.now() + 60_000 : true;
    } catch {
      return true; // bentuk token tidak dikenal -> biarkan API yang memutuskan
    }
  };
  const current = read();
  if (usable(current)) return current;
  const refreshed = await refreshAccountLocked(accountId, "manual");
  if (!refreshed.ok) return null;
  return read();
}

/**
 * Beberapa endpoint portal membalas 401/403 kalau token sesi sudah tidak
 * berlaku lagi (mis. akun yang sama login di tempat lain sehingga token lama
 * di-invalidate). Coba sekali lagi dengan token hasil login ulang.
 */
async function retryOnAuthError<T extends { ok: boolean; error?: string }>(
  accountId: string,
  token: string,
  run: (token: string) => Promise<T>,
): Promise<T> {
  let res = await run(token);
  if (!res.ok && /\bstatus 401\b|token.*expired|invalid.*token/i.test(res.error ?? "")) {
    const refreshed = await refreshAccountLocked(accountId, "manual");
    if (refreshed.ok) {
      const next = latestCookies(accountId)?.find((c) => c.name === "accessToken")?.value;
      if (next && next !== token) res = await run(next);
    }
  }
  return res;
}

function upstreamErrorStatus(err?: string): number {
  if (!err) return 502;
  if (/\bstatus 429\b|rate.?limit|too many/i.test(err)) return 429;
  if (/\bstatus 405\b/i.test(err)) return 405;
  if (/\bstatus 403\b/i.test(err)) return 403;
  if (/\bstatus 400\b/i.test(err)) return 400;
  return 502;
}

/**
 * Ambil cookie untuk 1 item. Dipicu tombol "Get" manual di dashboard ATAU job
 * "Backup app cookies" (yang berjalan berurutan dengan jeda + batas harian per
 * app). Beberapa app (mis. Netflix) punya limit harian di sisi portal; endpoint
 * ini tidak boleh dipanggil paralel atau tanpa batas.
 */
app.post<{ Params: { id: string; itemId: string } }>("/api/accounts/:id/items/:itemId/fetch", USER, async (req, reply) => {
  const { id: accountId, itemId } = req.params;
  const t0 = Date.now();
  const item = getPortalItem(accountId, itemId);
  const itemLabel = item?.item_name ?? itemId;
  const logGet = (ok: boolean, message?: string, cookieCount?: number) =>
    logAccess(req, "cookie-get", { ok, accountId, itemId, message, cookieCount });
  if (!item) {
    logGet(false, "Item not found");
    reply.code(404);
    return { error: "Item not found. Refresh the app catalog first." };
  }
  const accessToken = await portalAccessToken(accountId);
  if (!accessToken) {
    logRun(accountId, "item-fetch", false, `${itemLabel}: no valid login session yet`, Date.now() - t0);
    logGet(false, "No valid login session yet");
    reply.code(409);
    return { error: "No valid login session for this account yet. Wait for the worker to sign in." };
  }
  const res = await retryOnAuthError(accountId, accessToken, (t) => fetchItemCookiesLive(t, itemId));
  // Percobaan manual ikut dihitung ke batas harian per app, sama seperti backup.
  recordItemFetch(accountId, item.app_id, itemId, res.ok);
  if (!res.ok) {
    markItemFetch(accountId, itemId, { error: res.error });
    logRun(accountId, "item-fetch", false, `${itemLabel}: ${res.error}`, Date.now() - t0);
    logGet(false, res.error);
    reply.code(upstreamErrorStatus(res.error));
    return { error: res.error };
  }
  saveItemCookies(accountId, itemId, res.cookies);
  markItemFetch(accountId, itemId, { cookieCount: res.cookies.length, error: null });
  logRun(accountId, "item-fetch", true, `${itemLabel}: user fetched ${res.cookies.length} cookies`, Date.now() - t0);
  logGet(true, undefined, res.cookies.length);
  return { ok: true, cookieCount: res.cookies.length };
});

/**
 * Ambil username/password untuk 1 item bertipe "autofill" (mis. MediaFire,
 * QuillBot, Bloomberg) -- SELALU manual (tombol "Get"/"Refresh"), sama seperti
 * fetch cookie. Mengembalikan kredensial langsung (bukan file unduhan),
 * karena dipakai untuk ditampilkan di layar, bukan di-import ke ekstensi.
 */
app.post<{ Params: { id: string; itemId: string } }>("/api/accounts/:id/items/:itemId/creds/fetch", USER, async (req, reply) => {
  const { id: accountId, itemId } = req.params;
  const t0 = Date.now();
  const item = getPortalItem(accountId, itemId);
  const itemLabel = item?.item_name ?? itemId;
  const logGet = (ok: boolean, message?: string) => logAccess(req, "creds-get", { ok, accountId, itemId, message });
  if (!item) {
    logGet(false, "Item not found");
    reply.code(404);
    return { error: "Item not found. Refresh the app catalog first." };
  }
  const accessToken = await portalAccessToken(accountId);
  if (!accessToken) {
    logRun(accountId, "item-fetch", false, `${itemLabel}: no valid login session yet`, Date.now() - t0);
    logGet(false, "No valid login session yet");
    reply.code(409);
    return { error: "No valid login session for this account yet. Wait for the worker to sign in." };
  }
  const res = await retryOnAuthError(accountId, accessToken, (t) => fetchItemCredsLive(t, itemId));
  if (!res.ok) {
    markItemCredsFetch(accountId, itemId, { error: res.error });
    logRun(accountId, "item-fetch", false, `${itemLabel}: ${res.error}`, Date.now() - t0);
    logGet(false, res.error);
    reply.code(upstreamErrorStatus(res.error));
    return { error: res.error };
  }
  saveItemCreds(accountId, itemId, { url: res.url, username: res.username, password: res.password });
  markItemCredsFetch(accountId, itemId, { error: null });
  logRun(accountId, "item-fetch", true, `${itemLabel}: user fetched credentials`, Date.now() - t0);
  logGet(true);
  return { ok: true, url: res.url, username: res.username, password: res.password };
});

/** Kredensial tersimpan untuk 1 item, tanpa memanggil provider lagi (lihat juga .../creds/fetch). */
app.get<{ Params: { id: string; itemId: string } }>("/api/accounts/:id/items/:itemId/creds", USER, async (req, reply) => {
  const creds = latestItemCreds(req.params.id, req.params.itemId);
  if (!creds) {
    reply.code(404);
    return { error: "No credentials for this item yet. Click 'Get' in the dashboard first." };
  }
  logAccess(req, "creds-view", { ok: true, accountId: req.params.id, itemId: req.params.itemId });
  return creds;
});

/**
 * App "link" yang halaman tujuannya /manual-account/{service} (mis. Gemini AI,
 * Vision+) memakai Server Action getUserAccounts, bukan consumer-api. Deteksi
 * dari URL app supaya app "link" lain (downloader, Google Drive, dll) tetap
 * tidak dianggap punya akun.
 */
function manualAccountService(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (!/(^|\.)premiumportal\.id$/i.test(u.hostname)) return null;
    const parts = u.pathname.split("/").filter(Boolean);
    if (parts[0] === "manual-account" && parts.length > 1) {
      return decodeURIComponent(parts.slice(1).join("/"));
    }
  } catch {
    // URL tidak valid -> bukan manual-account
  }
  return null;
}

/**
 * App bertipe "list" (mis. Bloomberg, Consensus) atau "link" manual-account
 * (mis. Gemini AI, Vision+): beberapa item membagikan 1 kumpulan akun yang
 * sama -- SELALU manual (tombol "Get accounts"/"Refresh"), sama seperti
 * cookie/kredensial lain. Satu panggilan bisa mengembalikan beberapa akun
 * sekaligus (satu per item aktif).
 */
app.post<{ Params: { id: string; appId: string } }>("/api/accounts/:id/apps/:appId/list-accounts/fetch", USER, async (req, reply) => {
  const { id: accountId, appId } = req.params;
  const t0 = Date.now();
  const app_ = getPortalApp(accountId, appId);
  const appLabel = app_?.name ?? appId;
  const manualService = manualAccountService(app_?.url ?? null);
  const logGet = (ok: boolean, message?: string) => logAccess(req, "creds-get", { ok, accountId, message });
  if (!app_?.url || (app_.target_type !== "list" && !manualService)) {
    logGet(false, "App not found or is not an account-list app");
    reply.code(404);
    return { error: "App not found or this app does not expose an account list." };
  }
  let typeSlug: string | null = manualService;
  if (!typeSlug) {
    try {
      typeSlug = decodeURIComponent(new URL(app_.url).pathname.split("/").filter(Boolean).pop()!);
    } catch {
      logGet(false, "Could not read the app's list-account URL");
      reply.code(500);
      return { error: "Could not read this app's list-account URL." };
    }
  }
  const accessToken = await portalAccessToken(accountId);
  if (!accessToken) {
    logRun(accountId, "item-fetch", false, `${appLabel}: no valid login session yet`, Date.now() - t0);
    logGet(false, "No valid login session yet");
    reply.code(409);
    return { error: "No valid login session for this account yet. Wait for the worker to sign in." };
  }
  const res = await retryOnAuthError(accountId, accessToken, (t) =>
    manualService ? fetchManualAccountsLive(t, manualService) : fetchListAccountsLive(t, typeSlug),
  );
  if (!res.ok) {
    logRun(accountId, "item-fetch", false, `${appLabel}: ${res.error}`, Date.now() - t0);
    logGet(false, res.error);
    reply.code(502);
    return { error: res.error };
  }
  // Manual-account mengembalikan ID akun, bukan ID item katalog. Cocokkan lewat
  // itemName supaya baris katalog yang sudah ada dipakai ulang (tidak dobel)
  // dan URL tujuan asli (mis. gemini.google.com) tidak hilang.
  const catalogItems = manualService ? listPortalItems(accountId, appId) : [];
  const accounts = res.accounts.map((a) => {
    const match = manualService ? catalogItems.find((it) => it.item_name === a.itemName) : undefined;
    return {
      ...a,
      itemId: match?.item_id ?? a.itemId,
      url: a.url ?? match?.url ?? app_.url,
    };
  });
  for (const a of accounts) {
    ensurePortalItem(accountId, appId, { itemId: a.itemId, itemName: a.itemName, url: a.url });
    saveItemCreds(accountId, a.itemId, { url: a.url, username: a.username, password: a.password });
    markItemCredsFetch(accountId, a.itemId, { error: null });
  }
  logRun(accountId, "item-fetch", true, `${appLabel}: user fetched ${accounts.length} account(s)`, Date.now() - t0);
  logGet(true, `${accounts.length} account(s) for ${appLabel}`);
  return { ok: true, accounts };
});

/**
 * App "link" yang halaman tujuannya /downloader/{service} (Creative-Fabrica,
 * Pngtree, Slidesdocs, Envato-Elements, IconScout, Magnific, Vecteezy). Bukan
 * cookie/kredensial: pengguna mengirim tautan aset, provider memprosesnya,
 * hasilnya berupa tautan unduhan di riwayat. Service name = potongan path
 * terakhir dari URL app.
 */
function downloaderService(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (!/(^|\.)premiumportal\.id$/i.test(u.hostname)) return null;
    const parts = u.pathname.split("/").filter(Boolean);
    if (parts[0] === "downloader" && parts.length > 1) {
      return decodeURIComponent(parts.slice(1).join("/"));
    }
  } catch {
    // URL tidak valid -> bukan halaman downloader
  }
  return null;
}

/** Status layanan downloader + kuota harian + riwayat unduhan (read-only, aman dipanggil kapan saja). */
app.get<{ Params: { id: string; appId: string }; Querystring: { page?: string; limit?: string } }>(
  "/api/accounts/:id/apps/:appId/downloader",
  USER,
  async (req, reply) => {
    const { id: accountId, appId } = req.params;
    const portalApp = getPortalApp(accountId, appId);
    const service = downloaderService(portalApp?.url ?? null);
    if (!portalApp || !service) {
      reply.code(404);
      return { error: "App not found or this app is not a downloader service." };
    }
    const page = Math.max(1, readInt(req.query.page, 1) ?? 1);
    const limit = Math.min(50, Math.max(1, readInt(req.query.limit, 10) ?? 10));
    const accessToken = await portalAccessToken(accountId);
    if (!accessToken) {
      reply.code(409);
      return { error: "No valid login session for this account yet. Wait for the worker to sign in." };
    }
    const res = await retryOnAuthError(accountId, accessToken, (t) => fetchDownloaderStatusLive(t, service, page, limit));
    if (!res.ok) {
      reply.code(upstreamErrorStatus(res.error));
      return { error: res.error };
    }
    return res;
  },
);

/** Kirim 1 permintaan unduh ke layanan downloader portal. Selalu manual, atas aksi pengguna. */
app.post<{ Params: { id: string; appId: string }; Body: { requestUrl?: string; format?: string } }>(
  "/api/accounts/:id/apps/:appId/downloader/submit",
  USER,
  async (req, reply) => {
    const { id: accountId, appId } = req.params;
    const t0 = Date.now();
    const portalApp = getPortalApp(accountId, appId);
    const appLabel = portalApp?.name ?? appId;
    const service = downloaderService(portalApp?.url ?? null);
    const logGet = (ok: boolean, message?: string) =>
      logAccess(req, "downloader-request", { ok, accountId, message: `${appLabel}: ${message ?? "download request"}` });
    if (!portalApp || !service) {
      logGet(false, "App not found or not a downloader service");
      reply.code(404);
      return { error: "App not found or this app is not a downloader service." };
    }
    const requestUrl = typeof req.body?.requestUrl === "string" ? req.body.requestUrl.trim() : "";
    if (!requestUrl || requestUrl.length > 2000 || !/^https?:\/\//i.test(requestUrl)) {
      logGet(false, "Invalid asset URL");
      reply.code(400);
      return { error: "Paste a valid http(s) asset URL." };
    }
    const format = typeof req.body?.format === "string" ? req.body.format.slice(0, 40) : undefined;
    const accessToken = await portalAccessToken(accountId);
    if (!accessToken) {
      logRun(accountId, "item-fetch", false, `${appLabel}: no valid login session yet`, Date.now() - t0);
      logGet(false, "No valid login session yet");
      reply.code(409);
      return { error: "No valid login session for this account yet. Wait for the worker to sign in." };
    }
    const res = await retryOnAuthError(accountId, accessToken, (t) =>
      submitDownloaderRequestLive(t, service, requestUrl, format),
    );
    if (!res.ok) {
      logRun(accountId, "item-fetch", false, `${appLabel}: download request failed: ${res.error}`, Date.now() - t0);
      logGet(false, res.error);
      reply.code(upstreamErrorStatus(res.error));
      return { error: res.error };
    }
    logRun(accountId, "item-fetch", true, `${appLabel}: download request submitted`, Date.now() - t0);
    logGet(true, requestUrl);
    return { ok: true, message: res.message };
  },
);

// ---------- Turnitin / Similarity Checker (ppe.premiumportal.id) ----------

const TURNITIN_MAX_BYTES = 20 * 1024 * 1024;

const parseEngine = (raw: unknown) => (raw === "ppe" || raw === "turnitinsai" ? raw : undefined);
// Simpan checkId milik user non-admin selama sesi proses agar hanya bisa poll unggahannya sendiri.
const ownedTurnitinChecks = new Map<string, string>();
const rememberOwnedCheck = (checkId: string, username: string) => {
  if (ownedTurnitinChecks.size > 2000) ownedTurnitinChecks.clear();
  ownedTurnitinChecks.set(checkId, username);
};

app.get<{ Params: { id: string }; Querystring: { page?: string; limit?: string; engine?: string } }>(
  "/api/accounts/:id/turnitin/status",
  USER,
  async (req, reply) => {
    const accountId = req.params.id;
    if (!getAccount(accountId)) {
      reply.code(404);
      return { error: "Account not found" };
    }
    const isAdmin = req.user!.role === "admin";
    const page = Math.max(1, readInt(req.query.page, 1) ?? 1);
    const limit = Math.min(50, Math.max(1, readInt(req.query.limit, 7) ?? 7));
    const engine = parseEngine(req.query.engine);
    const accessToken = await portalAccessToken(accountId);
    if (!accessToken) {
      reply.code(409);
      return { error: "No valid login session for this account yet. Wait for the worker to sign in." };
    }
    const res = await retryOnAuthError(accountId, accessToken, (t) => fetchSimilarityStatusLive(t, page, limit, engine));
    if (!res.ok) {
      reply.code(502);
      return { error: res.error };
    }
    return {
      ok: true,
      engine: res.engine ?? "ppe",
      points: res.points,
      items: isAdmin ? res.items : [],
      pagination: isAdmin ? res.pagination : { page: 1, limit, total: 0, totalPages: 1 },
    };
  },
);

app.get<{ Params: { id: string; checkId: string }; Querystring: { engine?: string } }>(
  "/api/accounts/:id/turnitin/progress/:checkId",
  USER,
  async (req, reply) => {
    const { id: accountId, checkId } = req.params;
    if (!getAccount(accountId)) {
      reply.code(404);
      return { error: "Account not found" };
    }
    if (!/^[A-Za-z0-9_-]{1,120}$/.test(checkId)) {
      reply.code(400);
      return { error: "Invalid check id" };
    }
    if (req.user!.role !== "admin" && ownedTurnitinChecks.get(checkId) !== req.user!.username) {
      reply.code(403);
      return { error: "Admin access required to view other users' checks." };
    }
    const engine = parseEngine(req.query.engine);
    const accessToken = await portalAccessToken(accountId);
    if (!accessToken) {
      reply.code(409);
      return { error: "No valid login session for this account yet. Wait for the worker to sign in." };
    }
    const res = await retryOnAuthError(accountId, accessToken, (t) => fetchSimilarityProgressLive(t, checkId, engine));
    if (!res.ok) {
      reply.code(502);
      return { error: res.error };
    }
    return {
      ok: true,
      engine: res.engine ?? engine ?? "ppe",
      id: res.id,
      status: res.status,
      progress: res.progress,
      plagiarismPercentage: res.plagiarismPercentage,
      downloadUrl: res.downloadUrl,
    };
  },
);

/** Riwayat semua file & URL CDN yang terupload (PPE + Turnitins.ai + log website) -- khusus admin. */
app.get("/api/turnitin/cdn-history", async () => {
  const activeAccounts = listAccounts();
  const localUploads = listTurnitinAccessLogs(200);
  const uploaderByKey = new Map<string, string>();
  for (const row of localUploads) {
    if (!row.ok || !row.username || !row.account_id || !row.message) continue;
    const fileName = row.message.replace(/\s+\((regular|advanced)\)$/, "");
    const key = `${row.account_id}::${fileName}`;
    if (!uploaderByKey.has(key)) uploaderByKey.set(key, row.username);
  }

  const results = await Promise.all(
    activeAccounts.map(async (acc) => {
      const token = await portalAccessToken(acc.id);
      if (!token) {
        return {
          account: { accountId: acc.id, accountLabel: acc.label, ppePoints: null, turnitinsaiPoints: null, error: "No valid login session" },
          items: [],
        };
      }
      const res = await retryOnAuthError(acc.id, token, (t) => fetchSimilarityAllLive(t));
      if (!res.ok) {
        return {
          account: { accountId: acc.id, accountLabel: acc.label, ppePoints: null, turnitinsaiPoints: null, error: res.error },
          items: [],
        };
      }
      return {
        account: {
          accountId: acc.id,
          accountLabel: acc.label,
          ppePoints: res.ppePoints,
          turnitinsaiPoints: res.turnitinsaiPoints,
          error: null,
        },
        items: res.items.map((it) => ({
          ...it,
          accountId: acc.id,
          accountLabel: acc.label,
          cdnUrl: it.downloadUrl,
          uploadedBy: uploaderByKey.get(`${acc.id}::${it.fileName}`) ?? null,
        })),
      };
    }),
  );

  const items = results.flatMap((r) => r.items).sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
  return {
    accounts: results.map((r) => r.account),
    items,
    localUploads,
  };
});

await app.register(async (scoped) => {
  scoped.addContentTypeParser("application/octet-stream", { parseAs: "buffer" }, (_req, body, done) => done(null, body));
  scoped.post<{
    Params: { id: string };
    Querystring: { fileName?: string; mode?: string; includeQuotes?: string; includeBibliography?: string; includeLogo?: string; engine?: string };
  }>(
    "/api/accounts/:id/turnitin/check",
    { ...USER, bodyLimit: TURNITIN_MAX_BYTES + 64 * 1024 },
    async (req, reply) => {
      const accountId = req.params.id;
      const t0 = Date.now();
      const logCheck = (ok: boolean, message?: string) => logAccess(req, "turnitin-check", { ok, accountId, message });
      if (!getAccount(accountId)) {
        logCheck(false, "Account not found");
        reply.code(404);
        return { error: "Account not found" };
      }
      const rawName = typeof req.query.fileName === "string" ? basename(req.query.fileName).replace(/[\u0000-\u001f\u007f]/g, "") : "";
      const lower = rawName.toLowerCase();
      const engine = parseEngine(req.query.engine);
      const allowedExts = engine === "turnitinsai" ? ([".pdf", ".docx", ".doc", ".ppt", ".pptx"] as const) : ([".pdf", ".docx"] as const);
      const ext = allowedExts.find((e) => lower.endsWith(e)) ?? null;
      if (!rawName || !ext) {
        logCheck(false, "Unsupported file format");
        reply.code(400);
        return { error: `Only ${allowedExts.join(", ")} files are supported.` };
      }
      const buf = Buffer.isBuffer(req.body) ? req.body : null;
      if (!buf || buf.length === 0 || buf.length > TURNITIN_MAX_BYTES) {
        logCheck(false, "Invalid file size");
        reply.code(400);
        return { error: "File must be non-empty and at most 20 MB." };
      }
      const isPdf = buf.length >= 5 && buf.subarray(0, 5).toString("ascii") === "%PDF-";
      const isZip = buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
      const isOle = buf.length >= 4 && buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0;
      const magicOk = ext === ".pdf" ? isPdf : ext === ".docx" || ext === ".pptx" ? isZip : isOle;
      if (!magicOk) {
        logCheck(false, "File signature mismatch");
        reply.code(400);
        return { error: `File contents do not match ${ext} format.` };
      }
      const mode = req.query.mode === "advanced" ? "advanced" : "regular";
      const includeQuotes = req.query.includeQuotes !== "0" && req.query.includeQuotes !== "false";
      const includeBibliography = req.query.includeBibliography === "1" || req.query.includeBibliography === "true";
      const includeLogo = req.query.includeLogo !== "0" && req.query.includeLogo !== "false";
      const accessToken = await portalAccessToken(accountId);
      if (!accessToken) {
        logRun(accountId, "item-fetch", false, `Turnitin (${rawName}): no valid login session yet`, Date.now() - t0);
        logCheck(false, "No valid login session yet");
        reply.code(409);
        return { error: "No valid login session for this account yet. Wait for the worker to sign in." };
      }
      const tempPath = join(tmpdir(), `cv-turnitin-${randomBytes(12).toString("hex")}${ext}`);
      try {
        await writeFile(tempPath, buf);
        const res = await retryOnAuthError(accountId, accessToken, (t) =>
          submitSimilarityCheckLive(t, {
            filePath: tempPath,
            fileName: rawName,
            mode,
            includeQuotes,
            includeBibliography,
            includeLogo,
            engine,
          }),
        );
        if (!res.ok) {
          logRun(accountId, "item-fetch", false, `Turnitin (${rawName}): ${res.error}`, Date.now() - t0);
          logCheck(false, `${rawName}: ${res.error}`);
          reply.code(502);
          return { error: res.error };
        }
        if (res.id) rememberOwnedCheck(res.id, req.user!.username);
        logRun(accountId, "item-fetch", true, `Turnitin (${rawName}, ${mode}): submitted`, Date.now() - t0);
        logCheck(true, `${rawName} (${mode})`);
        return { ok: true, engine: res.engine ?? engine ?? "ppe", id: res.id, historyId: res.historyId };
      } finally {
        await unlink(tempPath).catch(() => {});
      }
    },
  );
});

// ---------- PPE CDN Assets & Storage (ppe.premiumportal.id) ----------

const CDN_ASSET_TYPES: Record<string, { mime: string; maxBytes: number }> = {
  ".png": { mime: "image/png", maxBytes: 10 * 1024 * 1024 },
  ".jpg": { mime: "image/jpeg", maxBytes: 10 * 1024 * 1024 },
  ".jpeg": { mime: "image/jpeg", maxBytes: 10 * 1024 * 1024 },
  ".webp": { mime: "image/webp", maxBytes: 10 * 1024 * 1024 },
  ".gif": { mime: "image/gif", maxBytes: 10 * 1024 * 1024 },
  ".mp4": { mime: "video/mp4", maxBytes: 100 * 1024 * 1024 },
  ".webm": { mime: "video/webm", maxBytes: 100 * 1024 * 1024 },
  ".mov": { mime: "video/quicktime", maxBytes: 100 * 1024 * 1024 },
  ".mp3": { mime: "audio/mpeg", maxBytes: 100 * 1024 * 1024 },
  ".m4a": { mime: "audio/mp4", maxBytes: 100 * 1024 * 1024 },
  ".wav": { mime: "audio/wav", maxBytes: 100 * 1024 * 1024 },
  ".ogg": { mime: "audio/ogg", maxBytes: 100 * 1024 * 1024 },
};
const CDN_MAX_BYTES = 100 * 1024 * 1024;

function matchesAssetMagic(buf: Buffer, ext: string): boolean {
  if (ext === ".png") return buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  if (ext === ".jpg" || ext === ".jpeg") return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (ext === ".gif") return buf.length >= 6 && (buf.subarray(0, 6).toString("ascii") === "GIF87a" || buf.subarray(0, 6).toString("ascii") === "GIF89a");
  if (ext === ".webp") return buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP";
  if (ext === ".wav") return buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WAVE";
  if (ext === ".ogg") return buf.length >= 4 && buf.subarray(0, 4).toString("ascii") === "OggS";
  if (ext === ".webm") return buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  if (ext === ".mp4" || ext === ".mov" || ext === ".m4a") return buf.length >= 8 && buf.subarray(4, 8).toString("ascii") === "ftyp";
  if (ext === ".mp3") return buf.length >= 3 && (buf.subarray(0, 3).toString("ascii") === "ID3" || (buf[0] === 0xff && (buf[1]! & 0xe0) === 0xe0));
  return false;
}

app.get<{ Params: { id: string } }>("/api/accounts/:id/cdn/files", USER, async (req, reply) => {
  const accountId = req.params.id;
  if (!getAccount(accountId)) {
    reply.code(404);
    return { error: "Account not found" };
  }
  const accessToken = await portalAccessToken(accountId);
  if (!accessToken) {
    reply.code(409);
    return { error: "No valid login session for this account yet. Wait for the worker to sign in." };
  }
  const res = await retryOnAuthError(accountId, accessToken, (t) => fetchCdnListLive(t));
  if (!res.ok) {
    reply.code(502);
    return { error: res.error };
  }
  const isAdmin = req.user!.role === "admin";
  return {
    ok: true,
    usage: res.usage,
    // Daftar file/link CDN yang sudah ada hanya boleh dilihat admin.
    uploads: isAdmin ? res.uploads : [],
    storageFiles: isAdmin ? res.storageFiles : [],
  };
});

app.delete<{ Params: { id: string; fileId: string }; Querystring: { source?: string } }>(
  "/api/accounts/:id/cdn/files/:fileId",
  async (req, reply) => {
    const { id: accountId, fileId } = req.params;
    const logDel = (ok: boolean, message?: string) => logAccess(req, "cdn-delete", { ok, accountId, itemId: fileId, message });
    if (!getAccount(accountId)) {
      logDel(false, "Account not found");
      reply.code(404);
      return { error: "Account not found" };
    }
    if (!/^[A-Za-z0-9_-]{1,120}$/.test(fileId)) {
      logDel(false, "Invalid file id");
      reply.code(400);
      return { error: "Invalid file id" };
    }
    const source = req.query.source === "upload" ? "upload" : "storage";
    const accessToken = await portalAccessToken(accountId);
    if (!accessToken) {
      logDel(false, "No valid login session yet");
      reply.code(409);
      return { error: "No valid login session for this account yet. Wait for the worker to sign in." };
    }
    const res = await retryOnAuthError(accountId, accessToken, (t) => deleteCdnFileLive(t, fileId, source));
    if (!res.ok) {
      logDel(false, res.error);
      reply.code(502);
      return { error: res.error };
    }
    logDel(true, `${source}:${fileId}${res.warning ? ` (${res.warning})` : ""}`);
    return res;
  },
);

await app.register(async (scoped) => {
  scoped.addContentTypeParser("application/octet-stream", { parseAs: "buffer" }, (_req, body, done) => done(null, body));
  scoped.post<{ Params: { id: string }; Querystring: { fileName?: string } }>(
    "/api/accounts/:id/cdn/upload",
    { ...USER, bodyLimit: CDN_MAX_BYTES + 64 * 1024 },
    async (req, reply) => {
      const accountId = req.params.id;
      const t0 = Date.now();
      const logUp = (ok: boolean, message?: string) => logAccess(req, "cdn-upload", { ok, accountId, message });
      if (!getAccount(accountId)) {
        logUp(false, "Account not found");
        reply.code(404);
        return { error: "Account not found" };
      }
      const rawName = typeof req.query.fileName === "string" ? basename(req.query.fileName).replace(/[\u0000-\u001f\u007f]/g, "") : "";
      const lower = rawName.toLowerCase();
      const ext = Object.keys(CDN_ASSET_TYPES).find((e) => lower.endsWith(e)) ?? null;
      if (!rawName || !ext) {
        logUp(false, "Unsupported asset format");
        reply.code(400);
        return { error: "Unsupported format. PPE CDN permits png, jpg, webp, gif, mp4, webm, mov, mp3, m4a, wav, ogg." };
      }
      const rule = CDN_ASSET_TYPES[ext]!;
      const buf = Buffer.isBuffer(req.body) ? req.body : null;
      if (!buf || buf.length === 0 || buf.length > rule.maxBytes) {
        logUp(false, "Invalid asset size");
        reply.code(400);
        return { error: `File must be non-empty and at most ${Math.floor(rule.maxBytes / (1024 * 1024))} MB.` };
      }
      if (!matchesAssetMagic(buf, ext)) {
        logUp(false, "Asset signature mismatch");
        reply.code(400);
        return { error: `File contents do not match ${ext} format.` };
      }
      const accessToken = await portalAccessToken(accountId);
      if (!accessToken) {
        logRun(accountId, "item-fetch", false, `CDN upload (${rawName}): no valid login session yet`, Date.now() - t0);
        logUp(false, "No valid login session yet");
        reply.code(409);
        return { error: "No valid login session for this account yet. Wait for the worker to sign in." };
      }
      const tempPath = join(tmpdir(), `cv-cdn-${randomBytes(12).toString("hex")}${ext}`);
      try {
        await writeFile(tempPath, buf);
        const res = await retryOnAuthError(accountId, accessToken, (t) =>
          uploadCdnAssetLive(t, { filePath: tempPath, fileName: rawName, mimeType: rule.mime }),
        );
        if (!res.ok) {
          logRun(accountId, "item-fetch", false, `CDN upload (${rawName}): ${res.error}`, Date.now() - t0);
          logUp(false, `${rawName}: ${res.error}`);
          reply.code(502);
          return { error: res.error };
        }
        logRun(accountId, "item-fetch", true, `CDN upload (${rawName}): ${res.upload.url ?? "ok"}`, Date.now() - t0);
        logUp(true, rawName);
        return { ok: true, key: res.key, upload: res.upload };
      } finally {
        await unlink(tempPath).catch(() => {});
      }
    },
  );
});

// ---------- PPE Tools Workspace (ppe.premiumportal.id) ----------

const SAFE_PPE_ID = /^[A-Za-z0-9_-]{1,120}$/;

async function callPpeTool(
  req: FastifyRequest,
  reply: FastifyReply,
  accountId: string,
  mode: string,
  payload: Record<string, unknown> = {},
  opts?: { logLabel?: string; timeoutMs?: number },
) {
  if (!getAccount(accountId)) {
    reply.code(404);
    return { error: "Account not found" };
  }
  const accessToken = await portalAccessToken(accountId);
  if (!accessToken) {
    reply.code(409);
    return { error: "No valid login session for this account yet. Wait for the worker to sign in." };
  }
  const res = await retryOnAuthError(accountId, accessToken, (t) =>
    runPpeToolLive<Record<string, unknown>>(mode, t, payload, opts?.timeoutMs ?? 60_000),
  );
  if (!res.ok) {
    if (opts?.logLabel) logAccess(req, "ppe-tool", { ok: false, accountId, message: `${opts.logLabel}: ${res.error}` });
    reply.code(502);
    return { error: res.error };
  }
  if (opts?.logLabel) logAccess(req, "ppe-tool", { ok: true, accountId, message: opts.logLabel });
  return res;
}

/** Batas lampiran chat: gambar & dokumen kecil, base64 ke Python sebagai satu payload. */
const CHAT_ATTACH_MAX_BYTES = 6 * 1024 * 1024;
const CHAT_ATTACH_MAX_FILES = 4;
/**
 * Kirim satu pesan ke AI Chat atau Research Assistant. Keduanya beda endpoint di
 * portal (`/v1/chat` vs `/v1/citation-chat`): memakai endpoint yang salah dibalas
 * 401 -> 502, yang dulu terjadi pada Research Assistant.
 */
type AgentMessageRequest = FastifyRequest<{
  Params: { id: string; conversationId: string };
  Body: {
    content?: string;
    model?: string;
    webSearch?: boolean;
    deepResearch?: boolean;
    thinking?: boolean;
    files?: { name?: string; mimeType?: string; base64?: string }[];
  };
}>;
/** Validasi pesan + lampiran yang dipakai jalur normal dan jalur streaming. */
function prepareAgentPayload(req: AgentMessageRequest, reply: FastifyReply) {
  const reject = (error: string) => {
    reply.code(400);
    reply.send({ error });
    return null;
  };
  if (!SAFE_PPE_ID.test(req.params.conversationId)) return reject("Invalid conversation id");
  const content = (req.body?.content ?? "").trim();
  const inbound = Array.isArray(req.body?.files) ? req.body.files.slice(0, CHAT_ATTACH_MAX_FILES) : [];
  const files: { name: string; mimeType: string; base64: string }[] = [];
  let total = 0;
  for (const f of inbound) {
    if (typeof f?.base64 !== "string" || !f.base64) continue;
    const bytes = Buffer.from(f.base64, "base64");
    total += bytes.length;
    if (!bytes.length || total > CHAT_ATTACH_MAX_BYTES) {
      return reject(`Attachments must total at most ${CHAT_ATTACH_MAX_BYTES / (1024 * 1024)} MB.`);
    }
    files.push({
      name: basename(f.name || "file").replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 120) || "file",
      mimeType: /^[\w.+-]+\/[\w.+-]+$/.test(f.mimeType ?? "") ? f.mimeType! : "application/octet-stream",
      base64: bytes.toString("base64"),
    });
  }
  if ((!content && files.length === 0) || content.length > 30_000) {
    return reject("Write a message or attach a file (max 30,000 characters).");
  }
  return {
    conversationId: req.params.conversationId,
    content,
    files,
    model: (req.body?.model ?? "auto").trim() || "auto",
    webSearch: Boolean(req.body?.webSearch),
    deepResearch: Boolean(req.body?.deepResearch),
    thinking: Boolean(req.body?.thinking),
  };
}
const AGENT_BODY_LIMIT = { ...USER, bodyLimit: Math.ceil(CHAT_ATTACH_MAX_BYTES / 3) * 4 + 64 * 1024 };
async function sendAgentMessage(req: AgentMessageRequest, reply: FastifyReply, kind: "chat" | "research") {
  const payload = prepareAgentPayload(req, reply);
  if (!payload) return reply;
  return callPpeTool(req, reply, req.params.id, "ppe-chat-send", { ...payload, kind }, {
    logLabel: kind === "chat" ? "AI Chat message" : "Research Assistant message",
    timeoutMs: 180_000,
  });
}
interface AgentStreamEvent {
  delta?: string;
  done?: boolean;
  files?: unknown[];
  error?: string;
}
async function streamAgentMessage(req: AgentMessageRequest, reply: FastifyReply, kind: "chat" | "research") {
  const payload = prepareAgentPayload(req, reply);
  if (!payload) return reply;
  if (!getAccount(req.params.id)) {
    reply.code(404);
    return { error: "Account not found" };
  }
  const accessToken = await portalAccessToken(req.params.id);
  if (!accessToken) {
    reply.code(409);
    return { error: "No valid login session for this account yet. Wait for the worker to sign in." };
  }
  reply.hijack();
  reply.raw.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-store",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  const send = (event: unknown) => reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
  const res = await runPythonLines<AgentStreamEvent>(
    "portal_client.py",
    { mode: "ppe-chat-send-stream", accessToken, ...payload, kind },
    (event) => {
      if (event.delta) send({ delta: event.delta });
      if (event.done) send({ done: true, files: event.files ?? [] });
      if (event.error) send({ error: event.error });
    },
    180_000,
  );
  if (!res.ok) send({ error: res.error });
  reply.raw.write("data: [DONE]\n\n");
  reply.raw.end();
  logAccess(req, "ppe-tool", {
    ok: res.ok,
    accountId: req.params.id,
    message: `${kind === "chat" ? "AI Chat message" : "Research Assistant message"} (stream)${res.ok ? "" : `: ${res.error}`}`,
  });
  return;
}
/**
 * Unduh lampiran percakapan (gambar/dokumen buatan AI atau yang diunggah) tanpa
 * membocorkan CDN ke browser: CDN PPE menolak request tanpa sesi, jadi file
 * diambil lewat sesi portal yang sudah login.
 */
app.get<{ Params: { id: string }; Querystring: { url?: string; name?: string } }>(
  "/api/accounts/:id/ppe/attachment",
  USER,
  async (req, reply) => {
    const raw = typeof req.query.url === "string" ? req.query.url : "";
    const target = (() => {
      try {
        const u = new URL(raw);
        return u.protocol === "https:" && u.host === "cdn-ppe.premiumportal.id" ? u : null;
      } catch {
        return null;
      }
    })();
    if (!target) {
      reply.code(400);
      return { error: "Only CDN attachments can be downloaded." };
    }
    const accessToken = await portalAccessToken(req.params.id);
    if (!accessToken) {
      reply.code(409);
      return { error: "No valid login session for this account yet. Wait for the worker to sign in." };
    }
    const res = await fetchAttachmentLive(accessToken, target.toString(), typeof req.query.name === "string" ? req.query.name : undefined);
    if (res.ok === false) {
      reply.code(upstreamErrorStatus(res.error));
      return { error: res.error };
    }
    reply
      .header("Content-Type", res.contentType)
      .header("Content-Disposition", `attachment; filename="${res.fileName.replace(/["\\]/g, "")}"`)
      .header("Cache-Control", "private, max-age=300");
    return reply.send(Buffer.from(res.data, "base64"));
  },
);

// 1. Coding Portal (AI Gateway) -- admin-only: role "user" tidak boleh punya API key.
app.get<{ Params: { id: string }; Querystring: { page?: string; limit?: string } }>(
  "/api/accounts/:id/ppe/gateway/keys",
  async (req, reply) => {
    const page = Math.max(1, readInt(req.query.page, 1) ?? 1);
    const limit = Math.min(50, Math.max(1, readInt(req.query.limit, 20) ?? 20));
    return callPpeTool(req, reply, req.params.id, "ppe-gateway-keys", { page, limit });
  },
);

app.post<{ Params: { id: string }; Body: { label?: string; isUnlimit?: boolean; limitTime?: string } }>(
  "/api/accounts/:id/ppe/gateway/keys",
  async (req, reply) => {
    const label = (req.body?.label ?? "").trim();
    if (!label || label.length > 80) {
      reply.code(400);
      return { error: "Label is required (max 80 chars)." };
    }
    const isUnlimit = Boolean(req.body?.isUnlimit);
    const allowedLimits = new Set(["1 day", "1 week", "1 month", "1 year"]);
    const limitTime = allowedLimits.has(req.body?.limitTime ?? "") ? req.body!.limitTime! : "1 month";
    return callPpeTool(
      req,
      reply,
      req.params.id,
      "ppe-gateway-create-key",
      { label, isUnlimit, limitTime },
      { logLabel: `Coding Portal create key (${label})` },
    );
  },
);

app.delete<{ Params: { id: string; keyId: string } }>(
  "/api/accounts/:id/ppe/gateway/keys/:keyId",
  async (req, reply) => {
    if (!SAFE_PPE_ID.test(req.params.keyId)) {
      reply.code(400);
      return { error: "Invalid key id" };
    }
    return callPpeTool(
      req,
      reply,
      req.params.id,
      "ppe-gateway-delete-key",
      { publicId: req.params.keyId },
      { logLabel: `Coding Portal delete key (${req.params.keyId})` },
    );
  },
);

app.get<{ Params: { id: string } }>("/api/accounts/:id/ppe/gateway/summary", async (req, reply) => {
  return callPpeTool(req, reply, req.params.id, "ppe-gateway-summary");
});

app.get<{ Params: { id: string }; Querystring: { page?: string; limit?: string } }>(
  "/api/accounts/:id/ppe/gateway/logs",
  async (req, reply) => {
    const page = Math.max(1, readInt(req.query.page, 1) ?? 1);
    const limit = Math.min(50, Math.max(1, readInt(req.query.limit, 20) ?? 20));
    return callPpeTool(req, reply, req.params.id, "ppe-gateway-logs", { page, limit });
  },
);

// 2. Translation Workspace
app.get<{ Params: { id: string } }>("/api/accounts/:id/ppe/translate/languages", USER, async (req, reply) => {
  return callPpeTool(req, reply, req.params.id, "ppe-translate-languages");
});

app.post<{ Params: { id: string }; Body: { text?: string; sourceLang?: string; targetLang?: string } }>(
  "/api/accounts/:id/ppe/translate/text",
  USER,
  async (req, reply) => {
    const text = (req.body?.text ?? "").trim();
    if (!text || text.length > 20_000) {
      reply.code(400);
      return { error: "Text is required (max 20,000 chars)." };
    }
    const sourceLang = (req.body?.sourceLang ?? "auto").trim() || "auto";
    const targetLang = (req.body?.targetLang ?? "en").trim() || "en";
    return callPpeTool(
      req,
      reply,
      req.params.id,
      "ppe-translate-text",
      { text, sourceLang, targetLang },
      { logLabel: `Translate (${sourceLang} -> ${targetLang})` },
    );
  },
);

app.get<{ Params: { id: string }; Querystring: { page?: string; limit?: string } }>(
  "/api/accounts/:id/ppe/translate/history",
  USER,
  async (req, reply) => {
    const page = Math.max(1, readInt(req.query.page, 1) ?? 1);
    const limit = Math.min(50, Math.max(1, readInt(req.query.limit, 15) ?? 15));
    return callPpeTool(req, reply, req.params.id, "ppe-translate-history", { page, limit });
  },
);

app.delete<{ Params: { id: string; historyId: string } }>(
  "/api/accounts/:id/ppe/translate/history/:historyId",
  USER,
  async (req, reply) => {
    if (!SAFE_PPE_ID.test(req.params.historyId)) {
      reply.code(400);
      return { error: "Invalid history id" };
    }
    return callPpeTool(req, reply, req.params.id, "ppe-translate-delete", { id: req.params.historyId });
  },
);

// 3. Grammar Checker
app.post<{ Params: { id: string }; Body: { text?: string; model?: string } }>(
  "/api/accounts/:id/ppe/grammar/check",
  USER,
  async (req, reply) => {
    const text = (req.body?.text ?? "").trim();
    if (!text || text.length > 30_000) {
      reply.code(400);
      return { error: "Text is required (max 30,000 chars)." };
    }
    const model = (req.body?.model ?? "standard").trim() || "standard";
    return callPpeTool(
      req,
      reply,
      req.params.id,
      "ppe-grammar-submit",
      { text, model },
      { logLabel: "Grammar Checker" },
    );
  },
);

app.get<{ Params: { id: string; jobId: string } }>(
  "/api/accounts/:id/ppe/grammar/status/:jobId",
  USER,
  async (req, reply) => {
    if (!SAFE_PPE_ID.test(req.params.jobId)) {
      reply.code(400);
      return { error: "Invalid job id" };
    }
    return callPpeTool(req, reply, req.params.id, "ppe-grammar-status", { jobId: req.params.jobId });
  },
);

// 4. Paraphraser
const PARAPHRASE_MODES = new Set(["standar", "akademik", "formal", "kasual", "sederhana"]);
app.post<{ Params: { id: string }; Body: { text?: string; mode?: string; language?: string } }>(
  "/api/accounts/:id/ppe/paraphrase",
  USER,
  async (req, reply) => {
    const text = (req.body?.text ?? "").trim();
    if (!text || text.length > 30_000) {
      reply.code(400);
      return { error: "Text is required (max 30,000 chars)." };
    }
    const paraphraseMode = PARAPHRASE_MODES.has(req.body?.mode ?? "") ? req.body!.mode! : "standar";
    const language = req.body?.language === "en" ? "en" : "id";
    return callPpeTool(
      req,
      reply,
      req.params.id,
      "ppe-paraphrase-submit",
      { text, paraphraseMode, language },
      { logLabel: `Paraphraser (${paraphraseMode}, ${language})` },
    );
  },
);

app.get<{ Params: { id: string; jobId: string } }>(
  "/api/accounts/:id/ppe/paraphrase/status/:jobId",
  USER,
  async (req, reply) => {
    if (!SAFE_PPE_ID.test(req.params.jobId)) {
      reply.code(400);
      return { error: "Invalid job id" };
    }
    return callPpeTool(req, reply, req.params.id, "ppe-paraphrase-status", { jobId: req.params.jobId });
  },
);

// 5. AI Chat Assistant
app.get<{ Params: { id: string }; Querystring: { page?: string; limit?: string } }>(
  "/api/accounts/:id/ppe/chat/history",
  USER,
  async (req, reply) => {
    const page = Math.max(1, readInt(req.query.page, 1) ?? 1);
    const limit = Math.min(50, Math.max(1, readInt(req.query.limit, 20) ?? 20));
    return callPpeTool(req, reply, req.params.id, "ppe-chat-history", { page, limit });
  },
);

app.post<{ Params: { id: string }; Body: { title?: string; model?: string } }>(
  "/api/accounts/:id/ppe/chat/conversations",
  USER,
  async (req, reply) => {
    const title = (req.body?.title ?? "New Chat").trim().slice(0, 120) || "New Chat";
    const model = (req.body?.model ?? "auto").trim() || "auto";
    return callPpeTool(
      req,
      reply,
      req.params.id,
      "ppe-chat-create",
      { title, model },
      { logLabel: `AI Chat new session (${title})` },
    );
  },
);

app.get<{ Params: { id: string; conversationId: string } }>(
  "/api/accounts/:id/ppe/chat/conversations/:conversationId/messages",
  USER,
  async (req, reply) => {
    if (!SAFE_PPE_ID.test(req.params.conversationId)) {
      reply.code(400);
      return { error: "Invalid conversation id" };
    }
    return callPpeTool(req, reply, req.params.id, "ppe-chat-messages", { conversationId: req.params.conversationId });
  },
);

app.post<{
  Params: { id: string; conversationId: string };
  Body: {
    content?: string;
    model?: string;
    webSearch?: boolean;
    deepResearch?: boolean;
    thinking?: boolean;
    files?: { name?: string; mimeType?: string; base64?: string }[];
  };
}>(
  "/api/accounts/:id/ppe/chat/conversations/:conversationId/messages",
  // Batas global 16 KB cuma untuk JSON kecil; lampiran base64 butuh ruang sendiri.
  AGENT_BODY_LIMIT,
  async (req, reply) => sendAgentMessage(req, reply, "chat"),
);
app.post<{
  Params: { id: string; conversationId: string };
  Body: AgentMessageRequest["body"];
}>(
  "/api/accounts/:id/ppe/chat/conversations/:conversationId/messages/stream",
  AGENT_BODY_LIMIT,
  async (req, reply) => streamAgentMessage(req as AgentMessageRequest, reply, "chat"),
);

app.delete<{ Params: { id: string; conversationId: string } }>(
  "/api/accounts/:id/ppe/chat/conversations/:conversationId",
  USER,
  async (req, reply) => {
    if (!SAFE_PPE_ID.test(req.params.conversationId)) {
      reply.code(400);
      return { error: "Invalid conversation id" };
    }
    return callPpeTool(req, reply, req.params.id, "ppe-chat-delete", { conversationId: req.params.conversationId });
  },
);

// 6. Research Assistant (Citation Chat)
app.get<{ Params: { id: string }; Querystring: { page?: string; limit?: string } }>(
  "/api/accounts/:id/ppe/citation/conversations",
  USER,
  async (req, reply) => {
    const page = Math.max(1, readInt(req.query.page, 1) ?? 1);
    const limit = Math.min(50, Math.max(1, readInt(req.query.limit, 20) ?? 20));
    return callPpeTool(req, reply, req.params.id, "ppe-citation-list", { page, limit });
  },
);

app.post<{ Params: { id: string }; Body: { title?: string } }>(
  "/api/accounts/:id/ppe/citation/conversations",
  USER,
  async (req, reply) => {
    const title = (req.body?.title ?? "Research Session").trim().slice(0, 120) || "Research Session";
    return callPpeTool(
      req,
      reply,
      req.params.id,
      "ppe-citation-create",
      { title },
      { logLabel: `Research Assistant new session (${title})` },
    );
  },
);

app.get<{ Params: { id: string; conversationId: string } }>(
  "/api/accounts/:id/ppe/citation/conversations/:conversationId/messages",
  USER,
  async (req, reply) => {
    if (!SAFE_PPE_ID.test(req.params.conversationId)) {
      reply.code(400);
      return { error: "Invalid conversation id" };
    }
    return callPpeTool(req, reply, req.params.id, "ppe-citation-messages", { conversationId: req.params.conversationId });
  },
);
app.post<{
  Params: { id: string; conversationId: string };
  Body: {
    content?: string;
    model?: string;
    webSearch?: boolean;
    deepResearch?: boolean;
    thinking?: boolean;
    files?: { name?: string; mimeType?: string; base64?: string }[];
  };
}>(
  "/api/accounts/:id/ppe/citation/conversations/:conversationId/messages",
  AGENT_BODY_LIMIT,
  async (req, reply) => sendAgentMessage(req, reply, "research"),
);
app.post<{
  Params: { id: string; conversationId: string };
  Body: AgentMessageRequest["body"];
}>(
  "/api/accounts/:id/ppe/citation/conversations/:conversationId/messages/stream",
  AGENT_BODY_LIMIT,
  async (req, reply) => streamAgentMessage(req as AgentMessageRequest, reply, "research"),
);
app.delete<{ Params: { id: string; conversationId: string } }>(
  "/api/accounts/:id/ppe/citation/conversations/:conversationId",
  USER,
  async (req, reply) => {
    if (!SAFE_PPE_ID.test(req.params.conversationId)) {
      reply.code(400);
      return { error: "Invalid conversation id" };
    }
    return callPpeTool(req, reply, req.params.id, "ppe-citation-delete", { conversationId: req.params.conversationId });
  },
);

// 7. Presentation Maker
app.get<{ Params: { id: string }; Querystring: { page?: string; limit?: string } }>(
  "/api/accounts/:id/ppe/presentation/projects",
  USER,
  async (req, reply) => {
    const page = Math.max(1, readInt(req.query.page, 1) ?? 1);
    const limit = Math.min(50, Math.max(1, readInt(req.query.limit, 20) ?? 20));
    return callPpeTool(req, reply, req.params.id, "ppe-presentation-list", { page, limit });
  },
);

app.get<{ Params: { id: string } }>("/api/accounts/:id/ppe/presentation/limits", USER, async (req, reply) => {
  return callPpeTool(req, reply, req.params.id, "ppe-presentation-limits");
});

app.post<{ Params: { id: string }; Body: { title?: string } }>(
  "/api/accounts/:id/ppe/presentation/projects",
  USER,
  async (req, reply) => {
    const title = (req.body?.title ?? "Untitled Presentation").trim().slice(0, 120) || "Untitled Presentation";
    return callPpeTool(
      req,
      reply,
      req.params.id,
      "ppe-presentation-create",
      { title },
      { logLabel: `Presentation Maker create (${title})` },
    );
  },
);

app.delete<{ Params: { id: string; projectId: string } }>(
  "/api/accounts/:id/ppe/presentation/projects/:projectId",
  USER,
  async (req, reply) => {
    if (!SAFE_PPE_ID.test(req.params.projectId)) {
      reply.code(400);
      return { error: "Invalid project id" };
    }
    return callPpeTool(req, reply, req.params.id, "ppe-presentation-delete", { id: req.params.projectId });
  },
);

/** Export format Cookie-Editor JSON untuk 1 item/app tujuan, siap import ke ekstensi. */
app.get<{ Params: { id: string; itemId: string } }>("/api/accounts/:id/items/:itemId/cookies.json", USER, async (req, reply) => {
  const cookies = latestItemCookies(req.params.id, req.params.itemId);
  if (!cookies) {
    reply.code(404);
    return { error: "No cookies for this item yet. Click 'Get' in the dashboard first." };
  }
  if (req.method !== "HEAD") {
    logAccess(req, "cookie-download", { ok: true, accountId: req.params.id, itemId: req.params.itemId, cookieCount: cookies.length });
  }
  reply.header("Content-Disposition", `attachment; filename="${req.params.itemId}-cookies.json"`);
  return cookies;
});

function csvCell(raw: string | null | undefined): string {
  const s = raw ?? "";
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** Export bundel cookie JSON semua slot yang tersimpan dalam 1 app. */
app.get<{ Params: { id: string; appId: string }; Querystring: { source?: string } }>(
  "/api/accounts/:id/apps/:appId/cookies.json",
  USER,
  async (req, reply) => {
    const { id: accountId, appId } = req.params;
    const source = req.query.source === "backup" ? "backup" : "live";
    const portalApp = getPortalApp(accountId, appId);
    if (!portalApp) {
      reply.code(404);
      return { error: "App not found" };
    }
    const rows = listPortalItems(accountId, appId, source);
    const items: {
    itemId: string;
    itemName: string | null;
    url: string | null;
    fetchedAt: number;
    cookieCount: number;
    cookies: unknown[];
  }[] = [];
  let cookieCount = 0;
  for (const it of rows) {
    const snap = latestItemSnapshot(accountId, it.item_id);
    if (!snap) continue;
    cookieCount += snap.cookieCount;
    items.push({
      itemId: it.item_id,
      itemName: it.item_name,
      url: it.url,
      fetchedAt: snap.capturedAt,
      cookieCount: snap.cookieCount,
      cookies: snap.cookies,
    });
  }
  if (items.length === 0) {
    reply.code(404);
    return { error: "No cookies stored for this app yet. Fetch at least one slot first." };
  }
  if (req.method !== "HEAD") {
    logAccess(req, "cookie-download", {
      ok: true,
      accountId,
      itemId: appId,
      cookieCount,
      message: `${portalApp.name}: downloaded ${items.length} slot(s)`,
    });
  }
  const slug = portalApp.name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || appId;
  reply.header("Cache-Control", "no-store");
  reply.header("Content-Disposition", `attachment; filename="${slug}-cookies.json"`);
  return {
    accountId,
    appId,
    appName: portalApp.name,
    exportedAt: Math.floor(Date.now() / 1000),
    itemCount: items.length,
    cookieCount,
    items,
  };
});

/** Export kredensial tersimpan (JSON/CSV) untuk semua slot dalam 1 app. */
app.get<{ Params: { id: string; appId: string }; Querystring: { format?: string; source?: string } }>(
  "/api/accounts/:id/apps/:appId/creds-export",
  USER,
  async (req, reply) => {
    const { id: accountId, appId } = req.params;
    const source = req.query.source === "backup" ? "backup" : "live";
    const portalApp = getPortalApp(accountId, appId);
    if (!portalApp) {
      reply.code(404);
      return { error: "App not found" };
    }
    const rows = listPortalItems(accountId, appId, source);
    const items: {
      itemId: string;
      itemName: string | null;
      url: string | null;
      username: string | null;
      password: string | null;
      fetchedAt: number;
    }[] = [];
    for (const it of rows) {
      const c = latestItemCreds(accountId, it.item_id);
      if (!c) continue;
      items.push({
        itemId: it.item_id,
        itemName: it.item_name,
        url: c.url ?? it.url,
        username: c.username,
        password: c.password,
        fetchedAt: c.fetchedAt,
      });
    }
    if (items.length === 0) {
      reply.code(404);
      return { error: "No credentials stored for this app yet. Fetch at least one slot first." };
    }
    if (req.method !== "HEAD") {
      logAccess(req, "creds-view", {
        ok: true,
        accountId,
        itemId: appId,
        message: `${portalApp.name}: exported ${items.length} credential(s)`,
      });
    }
    const slug = portalApp.name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || appId;
    reply.header("Cache-Control", "no-store");
    if (req.query.format === "csv") {
      const header = "itemId,itemName,url,username,password,fetchedAt";
      const body = items.map((it) =>
        [csvCell(it.itemId), csvCell(it.itemName), csvCell(it.url), csvCell(it.username), csvCell(it.password), it.fetchedAt].join(","),
      );
      reply.type("text/csv; charset=utf-8");
      reply.header("Content-Disposition", `attachment; filename="${slug}-creds.csv"`);
      return [header, ...body].join("\r\n");
    }
    reply.header("Content-Disposition", `attachment; filename="${slug}-creds.json"`);
    return {
      accountId,
      appId,
      appName: portalApp.name,
      exportedAt: Math.floor(Date.now() / 1000),
      count: items.length,
      items,
    };
  },
);

/** Export cookie sesi premiumportal.id sendiri (accessToken/refreshToken). */
app.get<{ Params: { id: string } }>("/api/accounts/:id/cookies.json", async (req, reply) => {
  const cookies = latestCookies(req.params.id);
  if (!cookies) {
    reply.code(404);
    return { error: "No cookie snapshot for this account yet" };
  }
  if (req.method !== "HEAD") {
    logAccess(req, "session-download", { ok: true, accountId: req.params.id, cookieCount: cookies.length });
  }
  reply.header("Content-Disposition", `attachment; filename="${req.params.id}-cookies.json"`);
  return cookies;
});

app.get("/api/runs", async (req) => {
  const limit = Number((req.query as { limit?: string }).limit) || 50;
  return recentRuns(Math.min(limit, 1000));
});

/** Riwayat akses: type=auth (login/logout) atau type=cookie (ambil/unduh cookie). */
app.get("/api/access-logs", async (req) => {
  const q = req.query as { type?: string; page?: string; ip?: string; event?: string; result?: string; q?: string };
  const page = Math.min(Math.max(Math.floor(Number(q.page)) || 1, 1), KEEP_ACCESS_LOGS);
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  return listAccessLogs(q.type === "cookie" ? "cookie" : "auth", page, {
    ip: str(q.ip),
    event: str(q.event),
    result: str(q.result),
    q: str(q.q),
  });
});

// ---------- halaman publik & SEO ----------

/** index.html dibaca per request, supaya build UI baru langsung terpakai. */
async function sendIndex(req: FastifyRequest, reply: FastifyReply, path: string | null) {
  const html = await readFile(join(uiDist, "index.html"), "utf8");
  return reply
    .type("text/html; charset=utf-8")
    .header("Cache-Control", "no-cache")
    .send(renderIndex(html, siteUrl(req), path));
}

// "/": landing page publik (tetap bisa diakses setelah login; tombol CTA
// otomatis mengarah ke /dashboard). Halaman aplikasi ada di /dashboard, /login, dst.
app.get("/", async (req, reply) => {
  const signedIn = Boolean(principalFor(verifySession(req.cookies[COOKIE_NAME])));
  reply.header("Vary", "Cookie").header("Cache-Control", "no-store");
  return reply.type("text/html; charset=utf-8").send(renderLanding(siteUrl(req), await uiFonts(), signedIn, countUsers()));
});
// Alamat lama: isinya sekarang bagian dari landing page.
app.get("/about", (_req, reply) => reply.redirect("/", 301));
app.get("/index.html", (req, reply) => sendIndex(req, reply, null));

const publicPages = [
  ["/robots.txt", "text/plain; charset=utf-8", renderRobots],
  ["/sitemap.xml", "application/xml; charset=utf-8", renderSitemap],
  ["/llms.txt", "text/plain; charset=utf-8", renderLlms],
] as const;
for (const [url, type, render] of publicPages) {
  app.get(url, async (req, reply) => reply.type(type).send(render(siteUrl(req))));
}
/** Font Geist dari build UI (namanya ber-hash), supaya landing page memakai huruf yang sama dengan aplikasi. */
async function uiFonts(): Promise<{ sans?: string; mono?: string }> {
  const files = await readdir(join(uiDist, "assets")).catch(() => [] as string[]);
  const find = (re: RegExp) => {
    const f = files.find((name) => re.test(name));
    return f && `/assets/${f}`;
  };
  return { sans: find(/^geist-latin-wght-normal-[\w-]+\.woff2$/), mono: find(/^geist-mono-latin-wght-normal-[\w-]+\.woff2$/) };
}

app.setNotFoundHandler((req, reply) => {
  if (req.raw.url?.startsWith("/api/")) {
    reply.code(404).send({ error: "Not found" });
    return;
  }
  // Nama file yang tidak ada (gambar, skrip, dsb) harus 404, bukan halaman aplikasi.
  if (/\.[a-z0-9]{1,8}$/i.test(req.url.split("?")[0]!)) {
    reply.code(404).type("text/plain").send("Not found");
    return;
  }
  // Halaman dalam aplikasi (/logs, /users, dst): jangan diindeks.
  return sendIndex(req, reply, null);
});

app
  .listen({ port: config.port, host: config.host })
  .then(() => app.log.info(`cookie-vault web listening on ${config.host}:${config.port}`))
  .catch((e) => {
    app.log.error(e);
    process.exit(1);
  });

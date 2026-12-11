import { setTimeout as delay } from "node:timers/promises";
import { assertWorkerConfig, config } from "./config.js";
import { now, logRun } from "./db.js";
import { getAccount, latestCookies, listAccounts, markStatus, syncAccountsFromEnv, type AccountRow } from "./accounts.js";
import { checkSessionAlive, closeBrowser } from "./portal.js";
import { noteRateLimit, rateLimitRemainingSec, refreshAccount } from "./refresh.js";

assertWorkerConfig();
syncAccountsFromEnv();

let stopping = false;
process.on("SIGTERM", () => (stopping = true));
process.on("SIGINT", () => (stopping = true));

const inFlight = new Set<string>();
let tickRunning = false;

async function refresh(accountId: string): Promise<{ ok: boolean; rateLimited?: boolean }> {
  const acc = getAccount(accountId);
  if (!acc) return { ok: false };
  const firstActive = listAccounts()[0]?.id;
  console.log(`[worker] login ${acc.label} (${acc.email})${acc.id === firstActive ? " [primary]" : ""}...`);
  const res = await refreshAccount(accountId);
  if (!res.ok) {
    console.warn(`[worker] FAILED ${acc.label}: ${res.error} -- will retry automatically (backoff, other accounts keep running)`);
  } else {
    console.log(`[worker] OK ${acc.label}: ${res.cookieCount} cookies saved`);
  }
  return res;
}

async function processAccount(acc: AccountRow): Promise<{ kind: "login" | "check"; rateLimited: boolean }> {
  inFlight.add(acc.id);
  try {
    const nowSec = now();
    const nearExpiry = acc.expires_at !== null && acc.expires_at - nowSec <= config.worker.refreshBeforeSec;
    const neverLoggedIn = !acc.last_refreshed_at;
    if (neverLoggedIn || nearExpiry) {
      const res = await refresh(acc.id);
      return { kind: "login", rateLimited: Boolean(res.rateLimited) };
    }
    // sesi mungkin masih berlaku: verifikasi dulu sebelum login ulang
    const cookies = latestCookies(acc.id) ?? [];
    const t0 = Date.now();
    const check = cookies.length ? await checkSessionAlive(cookies) : { ok: false, expired: true, error: "no cached cookies" };
    if (check.ok) {
      markStatus(acc.id, { status: "valid" }, "checked");
      logRun(acc.id, "check", true, "session still alive", Date.now() - t0);
      return { kind: "check", rateLimited: false };
    }
    if (!check.expired) {
      if (check.rateLimited) noteRateLimit();
      // Error jaringan / rate-limit sementara: jangan menimpa status jadi expired atau memaksa login ulang.
      markStatus(acc.id, {}, "checked");
      logRun(acc.id, "check", false, check.error ?? "transient session check error", Date.now() - t0);
      return { kind: "check", rateLimited: Boolean(check.rateLimited) };
    }
    markStatus(acc.id, { status: "expired" }, "checked");
    logRun(acc.id, "check", false, "session detected as expired", Date.now() - t0);
    const res = await refresh(acc.id);
    return { kind: "login", rateLimited: Boolean(res.rateLimited) };
  } catch (e) {
    console.error(`[worker] unexpected error for ${acc.id}:`, e);
    markStatus(acc.id, { status: "error", last_error: (e as Error).message }, "checked");
    return { kind: "check", rateLimited: false };
  } finally {
    inFlight.delete(acc.id);
  }
}

async function tick() {
  if (tickRunning || stopping) return;
  const initialWait = rateLimitRemainingSec();
  if (initialWait > 0) {
    console.log(`[worker] portal rate-limit cooldown active (${initialWait}s left), skipping tick`);
    return;
  }
  tickRunning = true;
  try {
    // Daftar dibaca ulang setiap tick, supaya akun yang ditambah/dinonaktifkan
    // dari dashboard langsung berlaku tanpa restart worker.
    const nowSec = now();
    const due = listAccounts().filter((acc) => {
      if (inFlight.has(acc.id)) return false;
      if (acc.status === "refreshing") return false;
      if (acc.next_attempt_at && acc.next_attempt_at > nowSec) return false;
      const dueForCheck = !acc.last_checked_at || nowSec - acc.last_checked_at >= config.worker.checkIntervalSec;
      const nearExpiry = acc.expires_at !== null && acc.expires_at - nowSec <= config.worker.refreshBeforeSec;
      const neverLoggedIn = !acc.last_refreshed_at;
      return dueForCheck || nearExpiry || neverLoggedIn;
    });
    if (!due.length) return;

    // Proses berurutan (1 per waktu) + jeda agar login/cek tidak memicu HTTP 429.
    for (let i = 0; i < due.length && !stopping; i++) {
      const cooldown = rateLimitRemainingSec();
      if (cooldown > 0) {
        console.warn(`[worker] paused for ${cooldown}s due to HTTP 429 cooldown (${due.length - i} account(s) deferred)`);
        return;
      }
      const outcome = await processAccount(due[i]!);
      if (outcome.rateLimited) {
        console.warn(`[worker] hit HTTP 429; stopping tick for cooldown (${due.length - i - 1} account(s) deferred)`);
        return;
      }
      if (!stopping && i < due.length - 1) {
        const baseWait = outcome.kind === "login" ? config.worker.loginDelayMs : config.worker.checkDelayMs;
        await delay(baseWait + Math.floor(Math.random() * 600));
      }
    }
  } finally {
    tickRunning = false;
  }
}

const accountCount = listAccounts().length;
console.log(`[worker] start. active accounts: ${accountCount}, tick=${config.worker.tickSec}s`);
if (!accountCount) console.warn("[worker] no active accounts yet -- add them in the dashboard (Accounts) or in .env");
const timer = setInterval(() => void tick(), config.worker.tickSec * 1000);
void tick();

async function shutdown() {
  clearInterval(timer);
  await closeBrowser();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

import { assertWorkerConfig, config } from "./config.js";
import { now, logRun } from "./db.js";
import { getAccount, latestCookies, listAccounts, markStatus, syncAccountsFromEnv } from "./accounts.js";
import { checkSessionAlive, closeBrowser } from "./portal.js";
import { refreshAccount } from "./refresh.js";

assertWorkerConfig();
syncAccountsFromEnv();

let stopping = false;
process.on("SIGTERM", () => (stopping = true));
process.on("SIGINT", () => (stopping = true));

const inFlight = new Set<string>();

async function refresh(accountId: string) {
  const acc = getAccount(accountId);
  if (!acc) return;
  const firstActive = listAccounts()[0]?.id;
  console.log(`[worker] login ${acc.label} (${acc.email})${acc.id === firstActive ? " [primary]" : ""}...`);
  const res = await refreshAccount(accountId);
  if (!res.ok) {
    console.warn(`[worker] FAILED ${acc.label}: ${res.error} -- will retry automatically (backoff, other accounts keep running)`);
  } else {
    console.log(`[worker] OK ${acc.label}: ${res.cookieCount} cookies saved`);
  }
}

async function tick() {
  // Daftar dibaca ulang setiap tick, supaya akun yang ditambah/dinonaktifkan
  // dari dashboard langsung berlaku tanpa restart worker.
  for (const acc of listAccounts()) {
    if (stopping) return;
    if (inFlight.has(acc.id)) continue;
    // Hindari race dengan refresh manual yang dipicu dari tombol dashboard (server.ts).
    if (acc.status === "refreshing") continue;

    const nowSec = now();
    if (acc.next_attempt_at && acc.next_attempt_at > nowSec) continue;

    const dueForCheck = !acc.last_checked_at || nowSec - acc.last_checked_at >= config.worker.checkIntervalSec;
    const nearExpiry = acc.expires_at !== null && acc.expires_at - nowSec <= config.worker.refreshBeforeSec;
    const neverLoggedIn = !acc.last_refreshed_at;

    if (!dueForCheck && !nearExpiry && !neverLoggedIn) continue;

    inFlight.add(acc.id);
    (async () => {
      try {
        if (neverLoggedIn || nearExpiry) {
          await refresh(acc.id);
          return;
        }
        // sesi mungkin masih berlaku: verifikasi dulu sebelum login ulang
        const cookies = latestCookies(acc.id) ?? [];
        const t0 = Date.now();
        const alive = cookies.length ? await checkSessionAlive(cookies) : false;
        markStatus(acc.id, { status: alive ? "valid" : "expired" }, "checked");
        logRun(acc.id, "check", alive, alive ? "session still alive" : "session detected as expired", Date.now() - t0);
        if (!alive) await refresh(acc.id);
      } catch (e) {
        console.error(`[worker] unexpected error for ${acc.id}:`, e);
        markStatus(acc.id, { status: "error", last_error: (e as Error).message }, "checked");
      } finally {
        inFlight.delete(acc.id);
      }
    })();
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

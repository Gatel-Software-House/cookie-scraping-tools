import { config } from "./config.js";
import { logRun, now } from "./db.js";
import {
  countItemFetches,
  getAccount,
  hasItemSnapshot,
  latestItemSnapshot,
  latestSnapshot,
  listAccounts,
  listPortalApps,
  listPortalItems,
  markItemCredsFetch,
  markItemFetch,
  recordItemFetch,
  saveItemCookies,
  saveItemCreds,
  type AccountRow,
  type CatalogSource,
  type PortalAppRow,
  type PortalItemRow,
} from "./accounts.js";
import { fetchItemCookiesLive, fetchItemCredsLive } from "./portal.js";
import { refreshAccountLocked } from "./refresh.js";
import { getFetchDelaySec } from "./settings.js";
/**
 * Backup cookie APP (Netflix, Canva, ChatGPT, dst.) dari dashboard admin.
 *
 * Alurnya: untuk setiap akun portal yang aktif, ambil item cookie yang BELUM
 * punya snapshot, satu per satu dengan jeda (default 30 detik), lalu unduh
 * seluruh cookie tersimpan sebagai satu bundel JSON.
 *
 * Kenapa tidak sekaligus: provider membatasi pengambilan per hari (mis. Netflix
 * 10 akun/24 jam -- lihat scripts/apps_client.py). Job ini karena itu:
 *  - tidak paralel,
 *  - memberi jeda antar request,
 *  - menghitung percobaan per akun+app dan berhenti di batas harian,
 *  - melewati item yang sudah punya snapshot (tidak membakar kuota sia-sia).
 */

export type BackupItemOutcome = "fetched" | "capped" | "error";

export interface BackupItemResult {
  accountId: string;
  accountLabel: string;
  appId: string;
  appName: string;
  itemId: string;
  itemName: string;
  outcome: BackupItemOutcome;
  cookieCount?: number;
  error?: string;
}

export type FetchJobKind = "cookies" | "creds";

export interface BackupJob {
  id: string;
  status: "running" | "done" | "cancelled" | "failed";
  delaySec: number;
  dailyCap: number;
  scopeAccountId: string | null;
  scopeAppId: string | null;
  source: CatalogSource;
  kind: FetchJobKind;
  refresh: boolean;
  /** Akun aktif yang punya app bertipe cookie/creds. */
  accounts: number;
  /** Jumlah app (akun+app) yang dipindai. */
  apps: number;
  /** Total item di semua akun/app yang dipindai. */
  totalItems: number;
  /** Item yang sudah diproses (termasuk yang dilewati). */
  completed: number;
  fetched: number;
  existing: number;
  capped: number;
  failed: number;
  currentAccountId: string | null;
  currentAccountLabel: string | null;
  currentAppName: string | null;
  currentItemName: string | null;
  startedAt: number;
  updatedAt: number;
  finishedAt: number | null;
  /** Unix seconds kapan request berikutnya mulai (null kalau tidak sedang jeda). */
  nextRunAt: number | null;
  /** Hasil terbaru (dibatasi supaya respons status tidak membengkak). */
  results: BackupItemResult[];
  error?: string;
}

export interface BackupPreview {
  accounts: number;
  apps: number;
  items: number;
  /** Item yang sudah punya snapshot dan tidak perlu diambil lagi. */
  ready: number;
  /** Item yang akan diambil sekarang (masih di bawah batas harian). */
  fetchable: number;
  /** Item yang tertahan batas harian per app. */
  capped: number;
  estimatedMinutes: number;
}

const MAX_RESULTS = 200;

let job: BackupJob | null = null;
let cancelRequested = false;
/** Membangunkan sleep() lebih awal saat admin menekan Cancel. */
let wakeSleeper: (() => void) | null = null;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      wakeSleeper = null;
      resolve();
    }, ms);
    wakeSleeper = () => {
      clearTimeout(timer);
      wakeSleeper = null;
      resolve();
    };
  });
}

export function getBackupJob(): BackupJob | null {
  return job;
}

export function cancelBackup(): boolean {
  if (!job || job.status !== "running") return false;
  cancelRequested = true;
  wakeSleeper?.();
  job.updatedAt = now();
  return true;
}

const isTurnitinApp = (a: PortalAppRow) =>
  /turnitin/i.test(a.name) || /\/turnitins?ai\b|\/turnitin\b/i.test(a.url ?? "");

function targetApps(
  accountId: string,
  opts: { appId?: string; source?: CatalogSource; kind?: FetchJobKind },
): PortalAppRow[] {
  const source = opts.source ?? "live";
  const kind = opts.kind ?? "cookies";
  return listPortalApps(accountId, source).filter((a) => {
    if (opts.appId && a.app_id !== opts.appId) return false;
    if (kind === "creds") {
      if (a.target_type === "autofill") return true;
      return a.target_type === "link" && !isTurnitinApp(a);
    }
    // "local" (mis. Exclusive Disney+ Hotstar) tetap menjawab get-cookies per item.
    return a.target_type === "cookies" || a.target_type === "local";
  });
}

function targetAccounts(accountId?: string): AccountRow[] {
  if (!accountId) return listAccounts();
  const acct = getAccount(accountId);
  return acct ? [acct] : [];
}
function accessTokenOf(accountId: string): string | null {
  const snap = latestSnapshot(accountId);
  if (!snap) return null;
  const token = snap.cookies.find((c) => c.name === "accessToken")?.value;
  if (!token) return null;
  // Umur token ada di klaim "exp" JWT (~24 jam), bukan di expires_at akun
  // (itu masa langganan premium). Jangan pakai token yang sudah kedaluwarsa.
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as { exp?: unknown };
    if (typeof payload.exp === "number" && payload.exp <= now() + 60) return null;
  } catch {
    // Token tidak berbentuk JWT yang bisa dibaca: coba saja, provider yang menilai.
  }
  return token;
}

/**
 * Hitung berapa item yang akan diambil vs dilewati, tanpa menyentuh provider.
 * Dipakai dialog backup untuk menampilkan estimasi sebelum mulai.
 */
export interface FetchJobScope {
  accountId?: string;
  appId?: string;
  source?: CatalogSource;
  kind?: FetchJobKind;
  /** True = muat ulang juga item yang sudah punya cookie/kredensial tersimpan. */
  refresh?: boolean;
}

/**
 * Hitung berapa item yang akan diambil vs dilewati, tanpa menyentuh provider.
 * Dipakai dialog backup dan fetch-all untuk estimasi sebelum mulai.
 */
export function getBackupPreview(delaySec: number, dailyCap: number, scope: FetchJobScope = {}): BackupPreview {
  const accounts = new Set<string>();
  const apps = new Set<string>();
  const source = scope.source ?? "live";
  const kind = scope.kind ?? "cookies";
  const refresh = !!scope.refresh;
  let items = 0;
  let ready = 0;
  let fetchable = 0;
  let capped = 0;

  for (const acct of targetAccounts(scope.accountId)) {
    const list = targetApps(acct.id, scope);
    if (!list.length) continue;
    accounts.add(acct.id);
    for (const app of list) {
      const appItems = listPortalItems(acct.id, app.app_id, source);
      if (!appItems.length) continue;
      apps.add(`${acct.id}:${app.app_id}`);
      let remaining = kind === "creds" ? Number.MAX_SAFE_INTEGER : Math.max(0, dailyCap - countItemFetches(acct.id, app.app_id, config.backup.capWindowSec));
      for (const item of appItems) {
        items++;
        const saved = kind === "creds" ? item.has_creds > 0 : hasItemSnapshot(acct.id, item.item_id);
        if (saved && !refresh) {
          ready++;
          continue;
        }
        if (remaining > 0) {
          fetchable++;
          remaining--;
        } else {
          capped++;
        }
      }
    }
  }

  return {
    accounts: accounts.size,
    apps: apps.size,
    items,
    ready,
    fetchable,
    capped,
    estimatedMinutes: Math.ceil((fetchable * Math.max(0, delaySec)) / 60),
  };
}

export interface StartBackupOptions extends FetchJobScope {
  delaySec: number;
  dailyCap: number;
}

/** Mulai job backup / fetch-all di latar belakang. Parameter sudah divalidasi pemanggil. */
export function startBackup(opts: StartBackupOptions): { ok: true; job: BackupJob } | { ok: false; error: string } {
  if (job?.status === "running") {
    return { ok: false, error: "A background fetch job is already running. Wait for it to finish or cancel it first." };
  }

  if (opts.accountId && !getAccount(opts.accountId)) {
    return { ok: false, error: "Account not found." };
  }
  const accounts = targetAccounts(opts.accountId);
  if (!accounts.length) return { ok: false, error: "No active accounts to back up. Add or enable an account first." };

  const source = opts.source ?? "live";
  const kind = opts.kind ?? "cookies";
  const refresh = !!opts.refresh;
  const preview = getBackupPreview(opts.delaySec, opts.dailyCap, opts);
  if (!preview.items) {
    return {
      ok: false,
      error: kind === "creds" ? "No credential items in this selection." : "No cookie apps in the catalog yet. Wait for the worker to sync the app list first.",
    };
  }
  if (opts.accountId && preview.fetchable === 0) {
    return {
      ok: false,
      error: preview.capped > 0 ? "Daily limit reached for these apps. Try again later or raise the daily cap." : `All ${kind === "creds" ? "credentials" : "cookies"} are already saved.`,
    };
  }

  const startedAt = now();
  job = {
    id: `bk-${startedAt}-${Math.random().toString(36).slice(2, 8)}`,
    status: "running",
    delaySec: opts.delaySec,
    dailyCap: opts.dailyCap,
    scopeAccountId: opts.accountId ?? null,
    scopeAppId: opts.appId ?? null,
    source,
    kind,
    refresh,
    accounts: preview.accounts,
    apps: preview.apps,
    totalItems: preview.items,
    completed: 0,
    fetched: 0,
    existing: 0,
    capped: 0,
    failed: 0,
    currentAccountId: null,
    currentAccountLabel: null,
    currentAppName: null,
    currentItemName: null,
    startedAt,
    updatedAt: startedAt,
    finishedAt: null,
    nextRunAt: null,
    results: [],
  };
  cancelRequested = false;

  void runBackup(job, opts);
  return { ok: true, job };
}

function pushResult(target: BackupJob, result: BackupItemResult) {
  target.results.unshift(result);
  if (target.results.length > MAX_RESULTS) target.results.length = MAX_RESULTS;
  target.updatedAt = now();
}

function sortItemsForRefresh(items: PortalItemRow[], accountId: string, kind: FetchJobKind): PortalItemRow[] {
  const rank = (it: PortalItemRow) => {
    const saved = kind === "creds" ? it.has_creds > 0 : hasItemSnapshot(accountId, it.item_id);
    if (!saved) return 0;
    const err = kind === "creds" ? it.last_creds_error : it.last_error;
    if (err) return 1;
    return 2;
  };
  const fetchedAt = (it: PortalItemRow) => (kind === "creds" ? it.last_creds_fetched_at : it.last_fetched_at) ?? 0;
  return [...items].sort((a, b) => rank(a) - rank(b) || fetchedAt(a) - fetchedAt(b));
}

async function runBackup(target: BackupJob, opts: StartBackupOptions) {
  try {
    /** Jeda diterapkan sebelum request ke-2 dan seterusnya. */
    let requests = 0;
    const pace = async () => {
      if (requests > 0 && opts.delaySec > 0) {
        target.nextRunAt = now() + opts.delaySec;
        target.updatedAt = now();
        await sleep(opts.delaySec * 1000);
        target.nextRunAt = null;
      }
      requests++;
    };

    const source = opts.source ?? "live";
    const kind = opts.kind ?? "cookies";
    const refresh = !!opts.refresh;
    let stoppedReason: string | null = null;

    for (const account of targetAccounts(opts.accountId)) {
      if (cancelRequested || stoppedReason) break;
      const apps = targetApps(account.id, opts);
      if (!apps.length) continue;

      target.currentAccountId = account.id;
      target.currentAccountLabel = account.label;
      target.currentAppName = null;
      target.currentItemName = null;
      target.updatedAt = now();

      let needsFetch = false;
      for (const app of apps) {
        let remaining = kind === "creds" ? Number.MAX_SAFE_INTEGER : Math.max(0, opts.dailyCap - countItemFetches(account.id, app.app_id, config.backup.capWindowSec));
        for (const item of listPortalItems(account.id, app.app_id, source)) {
          const saved = kind === "creds" ? item.has_creds > 0 : hasItemSnapshot(account.id, item.item_id);
          if (saved && !refresh) continue;
          if (remaining > 0) {
            needsFetch = true;
            break;
          }
          remaining--;
        }
        if (needsFetch) break;
      }

      let token: string | null = null;
      if (needsFetch) {
        token = accessTokenOf(account.id);
        if (!token) {
          target.currentItemName = "signing in to premiumportal.id…";
          target.updatedAt = now();
          await pace();
          if (cancelRequested) break;
          const login = await refreshAccountLocked(account.id, "manual");
          token = login.ok ? accessTokenOf(account.id) : null;
        }
      }

      let consecutiveFail = 0;
      for (const app of apps) {
        if (cancelRequested || stoppedReason) break;
        const rawItems: PortalItemRow[] = listPortalItems(account.id, app.app_id, source);
        const items = refresh ? sortItemsForRefresh(rawItems, account.id, kind) : rawItems;
        for (const item of items) {
          if (cancelRequested || stoppedReason) break;

          const saved = kind === "creds" ? item.has_creds > 0 : hasItemSnapshot(account.id, item.item_id);
          if (saved && !refresh) {
            target.existing++;
            target.completed++;
            target.updatedAt = now();
            continue;
          }

          if (kind === "cookies") {
            const used = countItemFetches(account.id, app.app_id, config.backup.capWindowSec);
            if (used >= opts.dailyCap) {
              target.capped++;
              target.completed++;
              pushResult(target, {
                accountId: account.id,
                accountLabel: account.label,
                appId: app.app_id,
                appName: app.name,
                itemId: item.item_id,
                itemName: item.item_name ?? item.item_id,
                outcome: "capped",
                error: `Daily limit reached (${used}/${opts.dailyCap} in 24h)`,
              });
              continue;
            }
          }

          target.currentAppName = app.name;
          target.currentItemName = item.item_name ?? item.item_id;
          target.updatedAt = now();
          if (!token) {
            target.failed++;
            target.completed++;
            consecutiveFail++;
            pushResult(target, {
              accountId: account.id,
              accountLabel: account.label,
              appId: app.app_id,
              appName: app.name,
              itemId: item.item_id,
              itemName: item.item_name ?? item.item_id,
              outcome: "error",
              error: "Portal session unavailable",
            });
            if (consecutiveFail >= 3) {
              stoppedReason = "Stopped after 3 consecutive errors: Portal session unavailable";
              break;
            }
            continue;
          }
          await pace();
          if (cancelRequested) break;

          const t0 = Date.now();
          const fetchWith401Retry = async <T extends { ok: true } | { ok: false; error: string }>(
            call: (t: string) => Promise<T>,
          ): Promise<T> => {
            let out = await call(token!);
            if (!out.ok && /\bstatus 401\b|token.*expired|invalid.*token/i.test(out.error)) {
              const refreshed = await refreshAccountLocked(account.id, "manual");
              if (refreshed.ok) {
                const next = accessTokenOf(account.id);
                if (next && next !== token) {
                  token = next;
                  out = await call(next);
                }
              }
            }
            return out;
          };

          const recordFail = (err: string) => {
            logRun(account.id, "item-fetch", false, `${item.item_name ?? item.item_id}: ${err}`, Date.now() - t0);
            target.failed++;
            consecutiveFail++;
            pushResult(target, {
              accountId: account.id,
              accountLabel: account.label,
              appId: app.app_id,
              appName: app.name,
              itemId: item.item_id,
              itemName: item.item_name ?? item.item_id,
              outcome: "error",
              error: err,
            });
            if (/\b429\b|rate.?limit|too many/i.test(err)) {
              stoppedReason = `Rate limited (429): ${err}`;
            } else if (consecutiveFail >= 3) {
              stoppedReason = `Stopped after 3 consecutive errors: ${err}`;
            }
          };

          if (kind === "creds") {
            const res = await fetchWith401Retry((t) => fetchItemCredsLive(t, item.item_id));
            if (!res.ok) {
              markItemCredsFetch(account.id, item.item_id, { error: res.error });
              recordFail(res.error);
            } else {
              consecutiveFail = 0;
              saveItemCreds(account.id, item.item_id, { url: res.url, username: res.username, password: res.password });
              markItemCredsFetch(account.id, item.item_id, { error: null });
              logRun(account.id, "item-fetch", true, `${item.item_name ?? item.item_id}: background fetched credentials`, Date.now() - t0);
              target.fetched++;
              pushResult(target, {
                accountId: account.id,
                accountLabel: account.label,
                appId: app.app_id,
                appName: app.name,
                itemId: item.item_id,
                itemName: item.item_name ?? item.item_id,
                outcome: "fetched",
              });
            }
          } else {
            const res = await fetchWith401Retry((t) => fetchItemCookiesLive(t, item.item_id));
            recordItemFetch(account.id, app.app_id, item.item_id, res.ok);
            if (!res.ok) {
              markItemFetch(account.id, item.item_id, { error: res.error });
              recordFail(res.error);
            } else {
              consecutiveFail = 0;
              saveItemCookies(account.id, item.item_id, res.cookies);
              markItemFetch(account.id, item.item_id, { cookieCount: res.cookies.length, error: null });
              logRun(account.id, "item-fetch", true, `${item.item_name ?? item.item_id}: background fetched ${res.cookies.length} cookies`, Date.now() - t0);
              target.fetched++;
              pushResult(target, {
                accountId: account.id,
                accountLabel: account.label,
                appId: app.app_id,
                appName: app.name,
                itemId: item.item_id,
                itemName: item.item_name ?? item.item_id,
                outcome: "fetched",
                cookieCount: res.cookies.length,
              });
            }
          }
          target.completed++;
          target.updatedAt = now();
        }
      }

      target.currentAppName = null;
      target.currentItemName = null;
    }

    if (stoppedReason) target.error = stoppedReason;
    target.status = cancelRequested ? "cancelled" : stoppedReason && target.fetched === 0 ? "failed" : "done";
  } catch (e) {
    target.status = "failed";
    target.error = (e as Error).message;
  } finally {
    target.currentAccountId = null;
    target.currentAccountLabel = null;
    target.currentAppName = null;
    target.currentItemName = null;
    target.nextRunAt = null;
    target.finishedAt = now();
    target.updatedAt = now();
    cancelRequested = false;
  }
}

// ---------- bundel unduhan ----------

export interface AppBundleItem {
  itemId: string;
  itemName: string | null;
  url: string | null;
  capturedAt: number;
  cookieCount: number;
  cookies: unknown[];
}

export interface AppBundleApp {
  appId: string;
  name: string;
  category: string | null;
  targetType: string | null;
  items: AppBundleItem[];
}

export interface AppBundleAccount {
  id: string;
  label: string;
  email: string;
  apps: AppBundleApp[];
}

export interface AppsBackupBundle {
  format: "cookie-vault-apps/v1";
  generatedAt: number;
  accountCount: number;
  appCount: number;
  itemCount: number;
  cookieCount: number;
  accounts: AppBundleAccount[];
}

/**
 * Bundel semua cookie app yang TERSIMPAN (tanpa memanggil provider). Item yang
 * belum pernah diambil memang tidak ada -- jalankan backup untuk melengkapinya.
 */
export function buildAppsBundle(): AppsBackupBundle {
  const entries: AppBundleAccount[] = [];
  let appCount = 0;
  let itemCount = 0;
  let cookieCount = 0;

  for (const account of listAccounts()) {
    const apps: AppBundleApp[] = [];
    for (const app of listPortalApps(account.id, "backup")) {
      const items: AppBundleItem[] = [];
      for (const item of listPortalItems(account.id, app.app_id, "backup")) {
        try {
          const snap = latestItemSnapshot(account.id, item.item_id);
          if (!snap) continue;
          items.push({
            itemId: item.item_id,
            itemName: item.item_name,
            url: item.url,
            capturedAt: snap.capturedAt,
            cookieCount: snap.cookieCount,
            cookies: snap.cookies,
          });
        } catch (e) {
          // Satu snapshot rusak (mis. SECRET_KEY diganti) tidak boleh
          // menggagalkan seluruh bundel.
          console.warn(`[backup] could not read cookies for ${account.id}/${item.item_id}: ${(e as Error).message}`);
        }
      }
      if (!items.length) continue;
      apps.push({
        appId: app.app_id,
        name: app.name,
        category: app.category,
        targetType: app.target_type,
        items,
      });
      appCount++;
      itemCount += items.length;
      cookieCount += items.reduce((n, it) => n + it.cookieCount, 0);
    }
    if (apps.length) {
      entries.push({ id: account.id, label: account.label, email: account.email, apps });
    }
  }

  return {
    format: "cookie-vault-apps/v1",
    generatedAt: now(),
    accountCount: entries.length,
    appCount,
    itemCount,
    cookieCount,
    accounts: entries,
  };
}

/** Jeda default dari .env, sudah dijepit ke batas aman. */
export function defaultDelaySec(): number {
  return getFetchDelaySec();
}

/** Batas harian default dari .env, sudah dijepit ke batas aman. */
export function defaultDailyCap(): number {
  return Math.min(
    Math.max(Math.floor(config.backup.appDailyCap), config.backup.minAppDailyCap),
    config.backup.maxAppDailyCap,
  );
}

import { config } from "./config.js";
import { now } from "./db.js";
import {
  countItemFetches,
  hasItemSnapshot,
  latestItemSnapshot,
  latestSnapshot,
  listAccounts,
  listPortalApps,
  listPortalItems,
  markItemFetch,
  recordItemFetch,
  saveItemCookies,
  type PortalAppRow,
} from "./accounts.js";
import { fetchItemCookiesLive } from "./portal.js";
import { refreshAccountLocked } from "./refresh.js";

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

export interface BackupJob {
  id: string;
  status: "running" | "done" | "cancelled" | "failed";
  delaySec: number;
  dailyCap: number;
  /** Akun aktif yang punya app bertipe cookie. */
  accounts: number;
  /** Jumlah app (akun+app) yang dipindai. */
  apps: number;
  /** Total item cookie di semua akun/app. */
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

/** App yang punya cookie per item. "autofill"/"list" hanya berisi kredensial. */
function cookieApps(accountId: string): PortalAppRow[] {
  return listPortalApps(accountId).filter((a) => a.target_type === "cookies");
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
export function getBackupPreview(delaySec: number, dailyCap: number): BackupPreview {
  const accounts = new Set<string>();
  const apps = new Set<string>();
  let items = 0;
  let ready = 0;
  let fetchable = 0;
  let capped = 0;

  for (const acct of listAccounts()) {
    const list = cookieApps(acct.id);
    if (!list.length) continue;
    accounts.add(acct.id);
    for (const app of list) {
      const appItems = listPortalItems(acct.id, app.app_id);
      if (!appItems.length) continue;
      apps.add(`${acct.id}:${app.app_id}`);
      let remaining = Math.max(0, dailyCap - countItemFetches(acct.id, app.app_id, config.backup.capWindowSec));
      for (const item of appItems) {
        items++;
        if (hasItemSnapshot(acct.id, item.item_id)) {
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

/** Mulai job backup. Parameter sudah divalidasi pemanggil (lihat server.ts). */
export function startBackup(opts: { delaySec: number; dailyCap: number }): { ok: true; job: BackupJob } | { ok: false; error: string } {
  if (job?.status === "running") return { ok: false, error: "A backup is already running. Wait for it to finish or cancel it first." };

  const accounts = listAccounts();
  if (!accounts.length) return { ok: false, error: "No active accounts to back up. Add or enable an account first." };

  const preview = getBackupPreview(opts.delaySec, opts.dailyCap);
  if (!preview.items) {
    return { ok: false, error: "No cookie apps in the catalog yet. Wait for the worker to sync the app list first." };
  }

  const startedAt = now();
  job = {
    id: `bk-${startedAt}-${Math.random().toString(36).slice(2, 8)}`,
    status: "running",
    delaySec: opts.delaySec,
    dailyCap: opts.dailyCap,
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

async function runBackup(target: BackupJob, opts: { delaySec: number; dailyCap: number }) {
  try {
    /** Jeda diterapkan sebelum request ke-2 dan seterusnya. */
    let requests = 0;
    const pace = async () => {
      if (requests > 0) {
        target.nextRunAt = now() + opts.delaySec;
        target.updatedAt = now();
        await sleep(opts.delaySec * 1000);
        target.nextRunAt = null;
      }
      requests++;
    };

    for (const account of listAccounts()) {
      if (cancelRequested) break;
      const apps = cookieApps(account.id);
      if (!apps.length) continue;

      target.currentAccountId = account.id;
      target.currentAccountLabel = account.label;
      target.currentAppName = null;
      target.currentItemName = null;
      target.updatedAt = now();

      // Apakah akun ini benar-benar punya item yang akan diambil? Kalau semua
      // sudah tersimpan atau tertahan batas harian, tidak perlu login sama
      // sekali -- cukup pakai snapshot yang ada.
      let needsFetch = false;
      for (const app of apps) {
        let remaining = Math.max(0, opts.dailyCap - countItemFetches(account.id, app.app_id, config.backup.capWindowSec));
        for (const item of listPortalItems(account.id, app.app_id)) {
          if (hasItemSnapshot(account.id, item.item_id)) continue;
          if (remaining > 0) {
            needsFetch = true;
            break;
          }
          remaining--;
        }
        if (needsFetch) break;
      }

      // Sesi portal hanya diperlukan kalau ada yang mau diambil. Login ulang
      // hanya kalau snapshot hilang / token sudah kedaluwarsa.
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
          // Kalau login gagal, biarkan token null: loop di bawah tetap
          // menghitung item yang sudah tersimpan/tertahan cap, dan hanya item
          // yang benar-benar mau diambil yang ditandai error.
        }
      }

      for (const app of apps) {
        if (cancelRequested) break;
        const items = listPortalItems(account.id, app.app_id);
        for (const item of items) {
          if (cancelRequested) break;

          // Sudah pernah diambil (manual atau backup sebelumnya): pakai yang ada.
          if (hasItemSnapshot(account.id, item.item_id)) {
            target.existing++;
            target.completed++;
            target.updatedAt = now();
            continue;
          }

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

          target.currentAppName = app.name;
          target.currentItemName = item.item_name ?? item.item_id;
          target.updatedAt = now();
          if (!token) {
            // Tidak mungkin terjadi (needsFetch=true berarti token sudah ada),
            // tapi jangan pernah memanggil provider tanpa token.
            target.failed++;
            target.completed++;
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
            continue;
          }
          await pace();
          if (cancelRequested) break;

          const res = await fetchItemCookiesLive(token, item.item_id);
          recordItemFetch(account.id, app.app_id, item.item_id, res.ok);

          if (!res.ok) {
            markItemFetch(account.id, item.item_id, { error: res.error });
            target.failed++;
            pushResult(target, {
              accountId: account.id,
              accountLabel: account.label,
              appId: app.app_id,
              appName: app.name,
              itemId: item.item_id,
              itemName: item.item_name ?? item.item_id,
              outcome: "error",
              error: res.error,
            });
          } else {
            saveItemCookies(account.id, item.item_id, res.cookies);
            markItemFetch(account.id, item.item_id, { cookieCount: res.cookies.length, error: null });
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
          target.completed++;
          target.updatedAt = now();
        }
      }

      target.currentAppName = null;
      target.currentItemName = null;
    }

    target.status = cancelRequested ? "cancelled" : "done";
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
  return Math.min(Math.max(Math.floor(config.backup.delaySec), config.backup.minDelaySec), config.backup.maxDelaySec);
}

/** Batas harian default dari .env, sudah dijepit ke batas aman. */
export function defaultDailyCap(): number {
  return Math.min(
    Math.max(Math.floor(config.backup.appDailyCap), config.backup.minAppDailyCap),
    config.backup.maxAppDailyCap,
  );
}

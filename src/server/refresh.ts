import { now, logRun } from "./db.js";
import {
  getAccount,
  markStatus,
  saveSnapshot,
  syncPortalApps,
  credentialsFor,
  listAllAccounts,
  listPortalApps,
  listPortalItems,
  type PortalAppInput,
} from "./accounts.js";
import { loginAndCapture, listPortalAppsLive } from "./portal.js";

/**
 * Katalog app/item milik 1 akun, dibentuk ulang dari DB supaya bisa disalin ke
 * akun lain. Item ID portal bersifat global, jadi katalog yang sudah tersinkron
 * tetap bisa dipakai walau akun lain tidak bisa memanggil init/full sendiri
 * (mis. paketnya tidak aktif / NOT_PREMIUM).
 */
function catalogSnapshot(accountId: string): PortalAppInput[] {
  return listPortalApps(accountId).map((a) => ({
    appId: a.app_id,
    name: a.name,
    category: a.category,
    targetType: a.target_type,
    logo: a.logo,
    url: a.url,
    note: a.note,
    isDesktopOnly: !!a.is_desktop_only,
    items: listPortalItems(accountId, a.app_id).map((i) => ({ itemId: i.item_id, itemName: i.item_name, url: i.url })),
  }));
}

/** Katalog terlengkap dari akun lain (kalau ada), untuk fallback saat sync gagal. */
function bestCatalogSource(excludeAccountId: string): PortalAppInput[] | null {
  let best: PortalAppInput[] | null = null;
  let bestItems = 0;
  for (const acc of listAllAccounts()) {
    if (acc.id === excludeAccountId) continue;
    const apps = catalogSnapshot(acc.id);
    const items = apps.reduce((n, a) => n + a.items.length, 0);
    if (items > bestItems) {
      best = apps;
      bestItems = items;
    }
  }
  return best;
}

/**
 * Login ulang 1 akun + simpan snapshot cookie + sinkron katalog app.
 * Dipakai worker.ts (otomatis, terjadwal) MAUPUN server.ts (tombol "Refresh"
 * manual di dashboard) -- logikanya harus identik supaya hasilnya konsisten.
 */
export async function refreshAccount(
  accountId: string,
  source: "worker" | "manual" = "worker",
): Promise<{ ok: boolean; error?: string; cookieCount?: number }> {
  const acc = getAccount(accountId);
  if (!acc) return { ok: false, error: "Account not found" };
  if (!acc.active) return { ok: false, error: "Account is disabled. Enable it first." };
  const creds = credentialsFor(accountId);
  if (!creds) return { ok: false, error: "Account has no usable credentials (check .env / re-enter the password)" };

  const tag = source === "manual" ? "manual (dashboard button)" : "automatic (worker)";
  const t0 = Date.now();
  markStatus(accountId, { status: "refreshing" });
  const res = await loginAndCapture(creds.email, creds.password);

  if (!res.ok) {
    const failCount = acc.fail_count + 1;
    const backoffSec = Math.min(3600, 60 * 2 ** Math.min(failCount, 6));
    markStatus(
      accountId,
      { status: "error", last_error: res.error ?? "login failed", fail_count: failCount, next_attempt_at: now() + backoffSec },
      "checked",
    );
    logRun(accountId, "login", false, `[${tag}] ${res.error ?? "login failed"}`, Date.now() - t0);
    return { ok: false, error: res.error ?? "login failed" };
  }

  saveSnapshot(accountId, res.cookies, res.expiresAt);
  markStatus(accountId, { status: "valid", last_error: null, expires_at: res.expiresAt, fail_count: 0, next_attempt_at: 0 }, "refreshed");
  logRun(
    accountId,
    "login",
    true,
    `[${tag}] ${res.cookies.length} cookies${res.expiresAt ? `, exp ${new Date(res.expiresAt * 1000).toISOString()}` : ""}`,
    Date.now() - t0,
  );

  if (res.accessToken) {
    const t1 = Date.now();
    const appsRes = await listPortalAppsLive(res.accessToken);
    if (appsRes.ok) {
      syncPortalApps(accountId, appsRes.apps);
      const totalItems = appsRes.apps.reduce((n, a) => n + a.items.length, 0);
      logRun(accountId, "apps-sync", true, `${appsRes.apps.length} apps, ${totalItems} items`, Date.now() - t1);
    } else {
      logRun(accountId, "apps-sync", false, appsRes.error, Date.now() - t1);
      // Paket tidak aktif / init gagal bukan berarti katalog harus kosong: item
      // ID portal global, dan endpoint kredensial per item tetap bisa dipakai.
      // Salin katalog terlengkap dari akun lain supaya slot yang sama tetap
      // muncul di dashboard akun ini.
      const fallback = bestCatalogSource(accountId);
      if (fallback && fallback.length) {
        syncPortalApps(accountId, fallback);
        const totalItems = fallback.reduce((n, a) => n + a.items.length, 0);
        logRun(accountId, "apps-sync", true, `catalog copied from another account (${fallback.length} apps, ${totalItems} items)`, Date.now() - t1);
      }
    }
  }

  return { ok: true, cookieCount: res.cookies.length };
}

/**
 * Serialisasi per akun DI DALAM proses web: tombol Refresh, Refresh All, dan
 * job backup tidak boleh menembak login akun yang sama bersamaan.
 */
const inFlight = new Set<string>();

export async function refreshAccountLocked(
  accountId: string,
  source: "worker" | "manual" = "manual",
): Promise<{ ok: boolean; error?: string; cookieCount?: number }> {
  if (inFlight.has(accountId)) return { ok: false, error: "This account is already being refreshed, please wait." };
  inFlight.add(accountId);
  try {
    return await refreshAccount(accountId, source);
  } finally {
    inFlight.delete(accountId);
  }
}

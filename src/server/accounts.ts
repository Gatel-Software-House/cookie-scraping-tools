import { randomBytes } from "node:crypto";
import { config, type AccountConfig } from "./config.js";
import { db, now } from "./db.js";
import { decrypt, encrypt } from "./crypto.js";
import type { EditorCookie } from "./cookies.js";
import type { PortalCreds } from "./portal.js";

export interface AccountRow {
  id: string;
  label: string;
  email: string;
  active: number;
  status: "unknown" | "valid" | "expired" | "refreshing" | "error";
  last_checked_at: number | null;
  last_refreshed_at: number | null;
  expires_at: number | null;
  last_error: string | null;
  fail_count: number;
  next_attempt_at: number;
  password_enc: string | null;
  source: "env" | "ui";
  sort_order: number;
  created_at: number | null;
  updated_at: number | null;
}

/** Batas akun sumber supaya dashboard tidak dipakai untuk membuat ratusan login sekaligus. */
export const MAX_ACCOUNTS = 200;

const ORDER_BY = "CASE source WHEN 'env' THEN 0 ELSE 1 END, sort_order, COALESCE(created_at, 0), id";

/** Sinkronkan daftar akun dari .env ke tabel accounts (upsert, non-destructive). */
export function syncAccountsFromEnv() {
  const seen = new Set<string>();
  const t = now();
  const upsert = db.prepare(`
    INSERT INTO accounts(id, label, email, active, source, sort_order, created_at, updated_at)
    VALUES (@id, @label, @email, 1, 'env', @sort, @t, @t)
    ON CONFLICT(id) DO UPDATE SET
      label=excluded.label, email=excluded.email, source='env', sort_order=excluded.sort_order
  `);
  const tx = db.transaction((accs: AccountConfig[]) => {
    for (const a of accs) {
      // "active" sengaja TIDAK ditimpa saat upsert: admin bisa menonaktifkan
      // akun .env dari dashboard, dan pilihannya harus bertahan setelah restart.
      upsert.run({ id: a.id, label: a.label, email: a.email, sort: Number(a.id.slice(4)) || 0, t });
      seen.add(a.id);
    }
    // Akun yang sudah dihapus dari .env dinonaktifkan, bukan dihapus (snapshot
    // historis tetap ada). Akun buatan dashboard ("ui") tidak pernah disentuh.
    const envRows = db.prepare("SELECT id FROM accounts WHERE source='env'").all() as { id: string }[];
    for (const r of envRows) {
      if (!seen.has(r.id)) db.prepare("UPDATE accounts SET active=0 WHERE id=?").run(r.id);
    }
  });
  tx(config.accounts);
}

/**
 * Email/password untuk login otomatis. Akun buatan dashboard menyimpan password
 * terenkripsi di DB; akun .env memakai nilai dari environment.
 */
export function credentialsFor(id: string): { email: string; password: string } | null {
  const row = db.prepare("SELECT email, password_enc FROM accounts WHERE id=?").get(id) as
    | { email: string; password_enc: string | null }
    | undefined;
  if (!row) return null;
  if (row.password_enc) {
    try {
      return { email: row.email, password: decrypt(row.password_enc) };
    } catch {
      return null;
    }
  }
  const a = config.accounts.find((x) => x.id === id);
  return a ? { email: a.email, password: a.password } : null;
}

/** Akun yang aktif (enabled), urut: akun .env dulu (1, 2, ...), lalu buatan dashboard. */
export function listAccounts(): AccountRow[] {
  return db.prepare(`SELECT * FROM accounts WHERE active=1 ORDER BY ${ORDER_BY}`).all() as AccountRow[];
}

/** Semua akun, termasuk yang dinonaktifkan -- khusus halaman admin. */
export function listAllAccounts(): AccountRow[] {
  return db.prepare(`SELECT * FROM accounts ORDER BY ${ORDER_BY}`).all() as AccountRow[];
}

export function getAccount(id: string): AccountRow | undefined {
  return db.prepare("SELECT * FROM accounts WHERE id=?").get(id) as AccountRow | undefined;
}

export function accountByEmail(email: string): AccountRow | undefined {
  return db.prepare("SELECT * FROM accounts WHERE lower(email)=lower(?)").get(email) as AccountRow | undefined;
}

export function countAccounts(): number {
  return (db.prepare("SELECT COUNT(*) AS n FROM accounts").get() as { n: number }).n;
}

/** Buat akun login baru dari dashboard. Password langsung dienkripsi, tidak pernah plaintext di DB. */
export function createAccount(input: { label: string; email: string; password: string; active?: boolean }): AccountRow {
  const t = now();
  const id = `acc-ui-${Date.now().toString(36)}-${randomBytes(4).toString("hex")}`;
  const nextSort = ((db.prepare("SELECT MAX(sort_order) AS n FROM accounts").get() as { n: number | null }).n ?? 0) + 1;
  db.prepare(
    `INSERT INTO accounts(id, label, email, active, source, sort_order, password_enc, created_at, updated_at)
     VALUES (?,?,?,?,'ui',?,?,?,?)`,
  ).run(id, input.label, input.email, input.active === false ? 0 : 1, nextSort, encrypt(input.password), t, t);
  return getAccount(id)!;
}

/** Buat banyak akun sekaligus dalam satu transaksi DB; password langsung dienkripsi. */
export function createAccountsBulk(inputs: { label: string; email: string; password: string; active?: boolean }[]): AccountRow[] {
  if (!inputs.length) return [];
  const t = now();
  const insert = db.prepare(
    `INSERT INTO accounts(id, label, email, active, source, sort_order, password_enc, created_at, updated_at)
     VALUES (?,?,?,?,'ui',?,?,?,?)`,
  );
  const ids: string[] = [];
  db.transaction(() => {
    let nextSort = ((db.prepare("SELECT MAX(sort_order) AS n FROM accounts").get() as { n: number | null }).n ?? 0) + 1;
    for (const input of inputs) {
      const id = `acc-ui-${Date.now().toString(36)}-${randomBytes(4).toString("hex")}`;
      insert.run(id, input.label, input.email, input.active === false ? 0 : 1, nextSort++, encrypt(input.password), t, t);
      ids.push(id);
    }
  })();
  const placeholders = ids.map(() => "?").join(",");
  return db.prepare(`SELECT * FROM accounts WHERE id IN (${placeholders}) ORDER BY ${ORDER_BY}`).all(...ids) as AccountRow[];
}

/** Ubah akun buatan dashboard. undefined = jangan diubah. */
export function updateAccount(
  id: string,
  patch: { label?: string; email?: string; password?: string; active?: boolean },
): AccountRow | undefined {
  const row = getAccount(id);
  if (!row) return undefined;
  const fields: string[] = ["updated_at=@t"];
  const vals: Record<string, unknown> = { id, t: now() };
  if (patch.label !== undefined) {
    fields.push("label=@label");
    vals.label = patch.label;
  }
  if (patch.email !== undefined) {
    fields.push("email=@email");
    vals.email = patch.email;
  }
  if (patch.password !== undefined) {
    fields.push("password_enc=@password_enc");
    vals.password_enc = encrypt(patch.password);
  }
  if (patch.active !== undefined) {
    fields.push("active=@active");
    vals.active = patch.active ? 1 : 0;
    // Saat akun diaktifkan lagi, jadwalkan login ulang secepat mungkin (jangan
    // menunggu backoff lama dari percobaan gagal sebelumnya).
    if (patch.active && !row.active) {
      fields.push("status='unknown'", "next_attempt_at=0", "fail_count=0");
    }
  }
  // Email/password berubah -> sesi lama bukan lagi bukti yang sah. Paksa worker
  // memverifikasi/melogin ulang pada tick berikutnya.
  if (patch.email !== undefined || patch.password !== undefined) {
    fields.push("status='unknown'", "last_checked_at=NULL", "next_attempt_at=0", "fail_count=0");
  }
  db.prepare(`UPDATE accounts SET ${fields.join(", ")} WHERE id=@id`).run(vals);
  return getAccount(id);
}

/** Hapus akun buatan dashboard. Akun .env tidak boleh dihapus dari sini (kelola lewat .env). */
export function deleteAccount(id: string): boolean {
  const row = getAccount(id);
  if (!row || row.source !== "ui") return false;
  return db.transaction(() => {
    // Item cookie tidak punya FK ke accounts (lihat db.ts) -- bersihkan manual
    // supaya data item akun yang dihapus tidak tertinggal.
    db.prepare("DELETE FROM item_cookie_snapshots WHERE account_id=?").run(id);
    db.prepare("DELETE FROM item_creds_snapshots WHERE account_id=?").run(id);
    return db.prepare("DELETE FROM accounts WHERE id=?").run(id).changes > 0;
  })();
}

export function markStatus(
  id: string,
  patch: Partial<Pick<AccountRow, "status" | "last_error" | "expires_at" | "fail_count" | "next_attempt_at">>,
  touch: "checked" | "refreshed" | "none" = "none",
) {
  const fields: string[] = [];
  const vals: Record<string, unknown> = { id };
  for (const [k, v] of Object.entries(patch)) {
    fields.push(`${k}=@${k}`);
    vals[k] = v;
  }
  if (touch === "checked") {
    fields.push("last_checked_at=@t");
    vals.t = now();
  }
  if (touch === "refreshed") {
    fields.push("last_checked_at=@t", "last_refreshed_at=@t");
    vals.t = now();
  }
  if (!fields.length) return;
  db.prepare(`UPDATE accounts SET ${fields.join(", ")} WHERE id=@id`).run(vals);
}

export function saveSnapshot(accountId: string, cookies: EditorCookie[], expiresAt: number | null) {
  db.prepare(
    "INSERT INTO snapshots(account_id, cookies_enc, cookie_count, captured_at, expires_at) VALUES (?,?,?,?,?)",
  ).run(accountId, encrypt(JSON.stringify(cookies)), cookies.length, now(), expiresAt);
  const keep = config.worker.keepSnapshots;
  db.prepare(
    `DELETE FROM snapshots WHERE account_id=? AND id NOT IN
     (SELECT id FROM snapshots WHERE account_id=? ORDER BY id DESC LIMIT ?)`,
  ).run(accountId, accountId, keep);
}

export function latestCookies(accountId: string): EditorCookie[] | null {
  const row = db
    .prepare("SELECT cookies_enc FROM snapshots WHERE account_id=? ORDER BY id DESC LIMIT 1")
    .get(accountId) as { cookies_enc: string } | undefined;
  if (!row) return null;
  return JSON.parse(decrypt(row.cookies_enc));
}

export interface SnapshotInfo {
  cookies: EditorCookie[];
  capturedAt: number;
  cookieCount: number;
  expiresAt: number | null;
}

/** Snapshot cookie terbaru + waktu pengambilan (dipakai untuk bundel backup). */
export function latestSnapshot(accountId: string): SnapshotInfo | null {
  const row = db
    .prepare("SELECT cookies_enc, captured_at, cookie_count, expires_at FROM snapshots WHERE account_id=? ORDER BY id DESC LIMIT 1")
    .get(accountId) as { cookies_enc: string; captured_at: number; cookie_count: number; expires_at: number | null } | undefined;
  if (!row) return null;
  return {
    cookies: JSON.parse(decrypt(row.cookies_enc)),
    capturedAt: row.captured_at,
    cookieCount: row.cookie_count,
    expiresAt: row.expires_at,
  };
}

export interface PortalAppInput {
  appId: string;
  name: string;
  category?: string | null;
  targetType?: string | null;
  logo?: string | null;
  url?: string | null;
  note?: string | null;
  isDesktopOnly?: boolean;
  items: { itemId: string; itemName?: string | null; url?: string | null }[];
}

/** Sinkronkan katalog app + item dari GET /extensions/init/full. Aman dijalankan otomatis (hanya metadata). */
export function syncPortalApps(accountId: string, apps: PortalAppInput[]) {
  const t = now();
  const upsertApp = db.prepare(`
    INSERT INTO portal_apps(account_id, app_id, name, category, target_type, logo, url, note, is_desktop_only, active, last_synced_at)
    VALUES (@accountId, @appId, @name, @category, @targetType, @logo, @url, @note, @isDesktopOnly, 1, @t)
    ON CONFLICT(account_id, app_id) DO UPDATE SET
      name=excluded.name, category=excluded.category, target_type=excluded.target_type, logo=excluded.logo,
      url=excluded.url, note=excluded.note, is_desktop_only=excluded.is_desktop_only, active=1, last_synced_at=excluded.last_synced_at
  `);
  const upsertItem = db.prepare(`
    INSERT INTO portal_items(account_id, app_id, item_id, item_name, url, active, last_synced_at)
    VALUES (@accountId, @appId, @itemId, @itemName, @url, 1, @t)
    ON CONFLICT(account_id, item_id) DO UPDATE SET
      item_name=excluded.item_name, url=excluded.url, active=1, last_synced_at=excluded.last_synced_at
  `);
  const tx = db.transaction(() => {
    for (const a of apps) {
      upsertApp.run({
        accountId,
        t,
        appId: a.appId,
        name: a.name,
        category: a.category ?? null,
        targetType: a.targetType ?? null,
        logo: a.logo ?? null,
        url: a.url ?? null,
        note: a.note ?? null,
        isDesktopOnly: a.isDesktopOnly ? 1 : 0,
      });
      for (const it of a.items) {
        upsertItem.run({ accountId, t, appId: a.appId, itemId: it.itemId, itemName: it.itemName ?? null, url: it.url ?? null });
      }
    }
    // Clone active catalog before marking missing apps/items inactive so hidden
    // entries remain accessible under the Backup filter with all metadata.
    db.prepare(
      `INSERT INTO portal_app_backups(account_id, app_id, name, category, target_type, logo, url, note, is_desktop_only, cloned_at)
       SELECT account_id, app_id, name, category, target_type, logo, url, note, is_desktop_only, @t
       FROM portal_apps WHERE account_id=@accountId AND active=1
       ON CONFLICT(account_id, app_id) DO UPDATE SET
         name=excluded.name, category=excluded.category, target_type=excluded.target_type, logo=excluded.logo,
         url=excluded.url, note=excluded.note, is_desktop_only=excluded.is_desktop_only, cloned_at=excluded.cloned_at`,
    ).run({ accountId, t });
    db.prepare(
      `INSERT INTO portal_item_backups(account_id, app_id, item_id, item_name, url, cloned_at)
       SELECT account_id, app_id, item_id, item_name, url, @t
       FROM portal_items WHERE account_id=@accountId AND active=1
       ON CONFLICT(account_id, item_id) DO UPDATE SET
         app_id=excluded.app_id, item_name=excluded.item_name, url=excluded.url, cloned_at=excluded.cloned_at`,
    ).run({ accountId, t });
    if (apps.length) {
      const appIds = apps.map((a) => a.appId);
      const ph = appIds.map(() => "?").join(",");
      db.prepare(`UPDATE portal_apps SET active=0 WHERE account_id=? AND app_id NOT IN (${ph})`).run(accountId, ...appIds);
      const itemIds = apps.flatMap((a) => a.items.map((i) => i.itemId));
      if (itemIds.length) {
        const ph2 = itemIds.map(() => "?").join(",");
        db.prepare(`UPDATE portal_items SET active=0 WHERE account_id=? AND item_id NOT IN (${ph2})`).run(accountId, ...itemIds);
      }
    }
  });
  tx();
}

export interface PortalAppRow {
  app_id: string;
  name: string;
  category: string | null;
  target_type: string | null;
  logo: string | null;
  url: string | null;
  note: string | null;
  is_desktop_only: number;
  hidden_in_live?: number;
}
export interface PortalItemRow {
  app_id: string;
  item_id: string;
  item_name: string | null;
  url: string | null;
  last_fetched_at: number | null;
  last_cookie_count: number | null;
  last_error: string | null;
  last_creds_fetched_at: number | null;
  last_creds_error: string | null;
  has_creds: number;
  hidden_in_live?: number;
}

const ITEM_COLUMNS = `i.app_id, i.item_id, i.item_name, i.url, i.last_fetched_at, i.last_cookie_count, i.last_error,
  i.last_creds_fetched_at, i.last_creds_error,
  (SELECT 1 FROM item_creds_snapshots c WHERE c.account_id=i.account_id AND c.item_id=i.item_id) AS has_creds`;

export type CatalogSource = "live" | "backup";

export function listPortalApps(accountId: string, source: CatalogSource = "live"): PortalAppRow[] {
  if (source === "backup") {
    return db
      .prepare(
        `SELECT b.app_id, b.name, b.category, b.target_type, b.logo, b.url, b.note, b.is_desktop_only,
                CASE WHEN p.app_id IS NULL OR p.active = 0 THEN 1 ELSE 0 END AS hidden_in_live
         FROM portal_app_backups b
         LEFT JOIN portal_apps p ON p.account_id = b.account_id AND p.app_id = b.app_id
         WHERE b.account_id=?
         ORDER BY b.name`,
      )
      .all(accountId) as PortalAppRow[];
  }
  return db
    .prepare("SELECT app_id, name, category, target_type, logo, url, note, is_desktop_only, 0 AS hidden_in_live FROM portal_apps WHERE account_id=? AND active=1 ORDER BY name")
    .all(accountId) as PortalAppRow[];
}

export interface AppSearchHit {
  accountId: string;
  accountLabel: string;
  accountStatus: string;
  appId: string;
  name: string;
  category: string | null;
  targetType: string | null;
  logo: string | null;
  url: string | null;
  itemCount: number;
  fetchedCookieCount: number;
  fetchedCredsCount: number;
  hiddenInLive: boolean;
}

/** Cari app lintas semua akun aktif (termasuk backup hasil cloning), beserta jumlah slot siap pakai. */
export function searchAppsAcrossAccounts(opts: { q?: string; onlyFetched?: boolean; limit?: number } = {}): AppSearchHit[] {
  const q = (opts.q ?? "").trim().toLowerCase();
  const limit = Math.min(Math.max(1, opts.limit ?? 60), 200);
  const where: string[] = ["a.active=1"];
  const params: unknown[] = [];
  if (q) {
    const escaped = q.replace(/[\\%_]/g, "\\$&");
    const pat = `%${escaped}%`;
    where.push("(LOWER(b.name) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(b.category, '')) LIKE ? ESCAPE '\\')");
    params.push(pat, pat);
  }
  const having = opts.onlyFetched ? "HAVING fetchedCookieCount > 0 OR fetchedCredsCount > 0" : "";
  const rows = db
    .prepare(
      `SELECT
         a.id AS accountId,
         a.label AS accountLabel,
         a.status AS accountStatus,
         b.app_id AS appId,
         b.name AS name,
         b.category AS category,
         b.target_type AS targetType,
         b.logo AS logo,
         b.url AS url,
         COUNT(ib.item_id) AS itemCount,
         SUM(CASE WHEN i.last_cookie_count IS NOT NULL THEN 1 ELSE 0 END) AS fetchedCookieCount,
         SUM(CASE WHEN EXISTS (SELECT 1 FROM item_creds_snapshots c WHERE c.account_id=b.account_id AND c.item_id=ib.item_id) THEN 1 ELSE 0 END) AS fetchedCredsCount,
         MAX(CASE WHEN p.app_id IS NULL OR p.active = 0 THEN 1 ELSE 0 END) AS hiddenInLive
       FROM portal_app_backups b
       JOIN accounts a ON a.id = b.account_id
       LEFT JOIN portal_apps p ON p.account_id = b.account_id AND p.app_id = b.app_id
       LEFT JOIN portal_item_backups ib ON ib.account_id = b.account_id AND ib.app_id = b.app_id
       LEFT JOIN portal_items i ON i.account_id = b.account_id AND i.item_id = ib.item_id
       WHERE ${where.join(" AND ")}
       GROUP BY b.account_id, b.app_id
       ${having}
       ORDER BY (fetchedCookieCount + fetchedCredsCount) DESC, b.name COLLATE NOCASE ASC, a.sort_order ASC
       LIMIT ?`,
    )
    .all(...params, limit) as (Omit<AppSearchHit, "hiddenInLive"> & { hiddenInLive: number })[];
  return rows.map((r) => ({ ...r, hiddenInLive: !!r.hiddenInLive }));
}

export function getPortalApp(accountId: string, appId: string): PortalAppRow | undefined {
  return (
    (db
      .prepare("SELECT app_id, name, category, target_type, logo, url, note, is_desktop_only FROM portal_apps WHERE account_id=? AND app_id=?")
      .get(accountId, appId) as PortalAppRow | undefined) ??
    (db
      .prepare("SELECT app_id, name, category, target_type, logo, url, note, is_desktop_only FROM portal_app_backups WHERE account_id=? AND app_id=?")
      .get(accountId, appId) as PortalAppRow | undefined)
  );
}

/**
 * App bertipe "list" membagikan 1 kumpulan akun per app (lihat portal.ts),
 * jadi item yang baru aktif belum tentu sudah ada di portal_items (katalog
 * biasa cuma sinkron metadata, bukan status aktif akun). Upsert ringan ini
 * memastikan baris itemnya ada sebelum kredensialnya disimpan.
 */
export function ensurePortalItem(accountId: string, appId: string, item: { itemId: string; itemName: string | null; url: string | null }) {
  const t = now();
  db.prepare(
    `INSERT INTO portal_items(account_id, app_id, item_id, item_name, url, active, last_synced_at)
     VALUES (@accountId, @appId, @itemId, @itemName, @url, 1, @t)
     ON CONFLICT(account_id, item_id) DO UPDATE SET
       item_name=excluded.item_name, url=excluded.url, active=1`,
  ).run({ accountId, appId, t, itemId: item.itemId, itemName: item.itemName, url: item.url });
  db.prepare(
    `INSERT INTO portal_item_backups(account_id, app_id, item_id, item_name, url, cloned_at)
     VALUES (@accountId, @appId, @itemId, @itemName, @url, @t)
     ON CONFLICT(account_id, item_id) DO UPDATE SET
       app_id=excluded.app_id, item_name=excluded.item_name, url=excluded.url, cloned_at=excluded.cloned_at`,
  ).run({ accountId, appId, t, itemId: item.itemId, itemName: item.itemName, url: item.url });
}

export function listPortalItems(accountId: string, appId: string, source: CatalogSource = "live"): PortalItemRow[] {
  if (source === "backup") {
    return db
      .prepare(
        `SELECT b.app_id, b.item_id, COALESCE(i.item_name, b.item_name) AS item_name, COALESCE(i.url, b.url) AS url,
                i.last_fetched_at, i.last_cookie_count, i.last_error, i.last_creds_fetched_at, i.last_creds_error,
                (SELECT 1 FROM item_creds_snapshots c WHERE c.account_id=b.account_id AND c.item_id=b.item_id) AS has_creds,
                CASE WHEN i.item_id IS NULL OR i.active = 0 THEN 1 ELSE 0 END AS hidden_in_live
         FROM portal_item_backups b
         LEFT JOIN portal_items i ON i.account_id=b.account_id AND i.item_id=b.item_id
         WHERE b.account_id=? AND b.app_id=?
         ORDER BY item_name`,
      )
      .all(accountId, appId) as PortalItemRow[];
  }
  return db
    .prepare(`SELECT ${ITEM_COLUMNS}, 0 AS hidden_in_live FROM portal_items i WHERE i.account_id=? AND i.app_id=? AND i.active=1 ORDER BY i.item_name`)
    .all(accountId, appId) as PortalItemRow[];
}

export function getPortalItem(accountId: string, itemId: string): (PortalItemRow & { url: string | null }) | undefined {
  return db
    .prepare(`SELECT ${ITEM_COLUMNS} FROM portal_items i WHERE i.account_id=? AND i.item_id=?`)
    .get(accountId, itemId) as PortalItemRow | undefined;
}

export function markItemFetch(accountId: string, itemId: string, patch: { cookieCount?: number; error?: string | null }) {
  db.prepare("UPDATE portal_items SET last_fetched_at=?, last_cookie_count=?, last_error=? WHERE account_id=? AND item_id=?").run(
    now(),
    patch.cookieCount ?? null,
    patch.error ?? null,
    accountId,
    itemId,
  );
}

export function markItemCredsFetch(accountId: string, itemId: string, patch: { error?: string | null }) {
  db.prepare("UPDATE portal_items SET last_creds_fetched_at=?, last_creds_error=? WHERE account_id=? AND item_id=?").run(
    now(),
    patch.error ?? null,
    accountId,
    itemId,
  );
}

/** Hanya baris terbaru yang disimpan (bukan histori) -- lihat catatan di db.ts. */
export function saveItemCreds(accountId: string, itemId: string, creds: PortalCreds) {
  db.prepare(
    `INSERT INTO item_creds_snapshots(account_id, item_id, creds_enc, captured_at) VALUES (?,?,?,?)
     ON CONFLICT(account_id, item_id) DO UPDATE SET creds_enc=excluded.creds_enc, captured_at=excluded.captured_at`,
  ).run(accountId, itemId, encrypt(JSON.stringify(creds)), now());
}

export function latestItemCreds(accountId: string, itemId: string): (PortalCreds & { fetchedAt: number }) | null {
  const row = db
    .prepare("SELECT creds_enc, captured_at FROM item_creds_snapshots WHERE account_id=? AND item_id=?")
    .get(accountId, itemId) as { creds_enc: string; captured_at: number } | undefined;
  if (!row) return null;
  return { ...(JSON.parse(decrypt(row.creds_enc)) as PortalCreds), fetchedAt: row.captured_at };
}

const KEEP_ITEM_SNAPSHOTS = 3;

export function saveItemCookies(accountId: string, itemId: string, cookies: EditorCookie[]) {
  db.prepare("INSERT INTO item_cookie_snapshots(account_id, item_id, cookies_enc, cookie_count, captured_at) VALUES (?,?,?,?,?)").run(
    accountId,
    itemId,
    encrypt(JSON.stringify(cookies)),
    cookies.length,
    now(),
  );
  db.prepare(
    `DELETE FROM item_cookie_snapshots WHERE account_id=? AND item_id=? AND id NOT IN
     (SELECT id FROM item_cookie_snapshots WHERE account_id=? AND item_id=? ORDER BY id DESC LIMIT ?)`,
  ).run(accountId, itemId, accountId, itemId, KEEP_ITEM_SNAPSHOTS);
}

export function latestItemCookies(accountId: string, itemId: string): EditorCookie[] | null {
  return latestItemSnapshot(accountId, itemId)?.cookies ?? null;
}

export interface ItemSnapshotInfo {
  cookies: EditorCookie[];
  capturedAt: number;
  cookieCount: number;
}

/** Cek cepat apakah item sudah punya snapshot (tanpa mendekripsi cookie). */
export function hasItemSnapshot(accountId: string, itemId: string): boolean {
  return !!db
    .prepare("SELECT 1 FROM item_cookie_snapshots WHERE account_id=? AND item_id=? LIMIT 1")
    .get(accountId, itemId);
}

/** Snapshot cookie terbaru 1 item app + waktu pengambilan (untuk bundel backup). */
export function latestItemSnapshot(accountId: string, itemId: string): ItemSnapshotInfo | null {
  const row = db
    .prepare(
      "SELECT cookies_enc, cookie_count, captured_at FROM item_cookie_snapshots WHERE account_id=? AND item_id=? ORDER BY id DESC LIMIT 1",
    )
    .get(accountId, itemId) as { cookies_enc: string; cookie_count: number; captured_at: number } | undefined;
  if (!row) return null;
  return {
    cookies: JSON.parse(decrypt(row.cookies_enc)),
    cookieCount: row.cookie_count,
    capturedAt: row.captured_at,
  };
}

/**
 * Catat satu percobaan ambil cookie item (manual "Get" maupun backup otomatis).
 * Dipakai untuk batas harian per app; kegagalan tetap dihitung karena provider
 * biasanya tetap memotong kuota untuk percobaan yang ditolak.
 */
export function recordItemFetch(accountId: string, appId: string, itemId: string, ok: boolean) {
  const t = now();
  db.prepare("INSERT INTO item_fetch_events(account_id, app_id, item_id, at, ok) VALUES (?,?,?,?,?)").run(
    accountId,
    appId,
    itemId,
    t,
    ok ? 1 : 0,
  );
  // Rumah tangga sederhana: event lebih lama dari 7 hari tidak dipakai lagi.
  db.prepare("DELETE FROM item_fetch_events WHERE at < ?").run(t - 7 * 24 * 3600);
}

/** Jumlah percobaan ambil cookie untuk 1 app dalam jendela waktu terakhir. */
export function countItemFetches(accountId: string, appId: string, windowSec = 24 * 3600): number {
  const since = now() - windowSec;
  return (
    db
      .prepare("SELECT COUNT(*) AS n FROM item_fetch_events WHERE account_id=? AND app_id=? AND at>=?")
      .get(accountId, appId, since) as { n: number }
  ).n;
}

export function recentRuns(limit = 50) {
  return db.prepare("SELECT * FROM runs ORDER BY id DESC LIMIT ?").all(limit);
}

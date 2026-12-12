import { isIP } from "node:net";
import type { FastifyRequest } from "fastify";
import { db, now } from "./db.js";

/** Riwayat akses dashboard: siapa (akun, IP, perangkat) login dan mengambil cookie apa. */

const AUTH_EVENTS = ["login", "logout", "settings-change", "force-logout", "account-change", "backup"] as const;
const COOKIE_EVENTS = ["cookie-get", "cookie-download", "session-download", "creds-get", "creds-view", "turnitin-check", "cdn-upload", "cdn-delete", "downloader-request", "ppe-tool"] as const;
export type AccessType = "auth" | "cookie";
export type AccessEvent = (typeof AUTH_EVENTS)[number] | (typeof COOKIE_EVENTS)[number];

/** Batas baris per jenis. Dipisah supaya banjir login gagal tidak menghapus riwayat cookie. */
export const KEEP_ACCESS_LOGS = 10_000;

export interface AccessEntry {
  ok: boolean;
  /** Hanya untuk login/logout tanpa req.user (mis. login gagal). */
  username?: string;
  accountId?: string;
  itemId?: string;
  cookieCount?: number;
  message?: string;
}

export interface AccessLogRow {
  id: number;
  at: number;
  event: AccessEvent;
  ok: number;
  ip: string;
  user_agent: string | null;
  username: string | null;
  account_id: string | null;
  account_label: string | null;
  app_name: string | null;
  item_id: string | null;
  item_name: string | null;
  cookie_count: number | null;
  message: string | null;
}

const eventsOf = (type: AccessType) => (type === "auth" ? AUTH_EVENTS : COOKIE_EVENTS);
const placeholders = (list: readonly string[]) => list.map(() => "?").join(",");

export function logAccess(req: FastifyRequest, event: AccessEvent, entry: AccessEntry) {
  const { accountId, itemId } = entry;
  // Nama akun/app/item disalin ke baris log, supaya riwayat tetap terbaca
  // walaupun katalog berubah atau akun dihapus dari .env.
  const account = accountId
    ? (db.prepare("SELECT label FROM accounts WHERE id=?").get(accountId) as { label: string } | undefined)
    : undefined;
  const item =
    accountId && itemId
      ? (db
          .prepare(
            `SELECT i.item_name, a.name AS app_name FROM portal_items i
             LEFT JOIN portal_apps a ON a.account_id=i.account_id AND a.app_id=i.app_id
             WHERE i.account_id=? AND i.item_id=?`,
          )
          .get(accountId, itemId) as { item_name: string | null; app_name: string | null } | undefined)
      : undefined;

  db.prepare(
    `INSERT INTO access_logs(at, event, ok, ip, user_agent, username, account_id, account_label, app_name, item_id, item_name, cookie_count, message)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    now(),
    event,
    entry.ok ? 1 : 0,
    req.ip.replace(/^::ffff:/, ""),
    req.headers["user-agent"]?.slice(0, 300) ?? null,
    (entry.username ?? req.user?.username)?.slice(0, 64) || null,
    accountId?.slice(0, 100) ?? null,
    account?.label ?? null,
    item?.app_name ?? null,
    itemId?.slice(0, 200) ?? null,
    item?.item_name ?? null,
    entry.cookieCount ?? null,
    entry.message?.slice(0, 500) ?? null,
  );

  const group = eventsOf((AUTH_EVENTS as readonly string[]).includes(event) ? "auth" : "cookie");
  const inGroup = placeholders(group);
  db.prepare(
    `DELETE FROM access_logs WHERE event IN (${inGroup}) AND id <=
     (SELECT id FROM access_logs WHERE event IN (${inGroup}) ORDER BY id DESC LIMIT 1 OFFSET ?)`,
  ).run(...group, ...group, KEEP_ACCESS_LOGS);
}

export const ACCESS_PAGE_SIZE = 10;

export interface AccessFilters {
  /** IP lengkap dicocokkan persis, potongan IP dicocokkan sebagian. */
  ip?: string;
  /** Satu jenis event; diabaikan kalau bukan anggota grup `type`. */
  event?: string;
  /** "ok" / "failed"; selain itu = semua. */
  result?: string;
  /** Teks bebas: username, akun, app, item, atau pesan (tanpa beda huruf besar/kecil). */
  q?: string;
}

/** Satu halaman, terbaru dulu, plus jumlah per event untuk filter yang sama (tanpa filter event). */
export function listAccessLogs(
  type: AccessType,
  page: number,
  filters: AccessFilters = {},
): { rows: AccessLogRow[]; total: number; counts: Record<string, number>; failed: number } {
  const events = eventsOf(type) as readonly string[];
  const params: (string | number)[] = [...events];
  let where = `event IN (${placeholders(events)})`;
  const ip = filters.ip?.trim();
  if (ip) {
    where += isIP(ip) ? " AND ip = ?" : " AND instr(ip, ?) > 0";
    params.push(ip);
  }
  const q = filters.q?.trim().toLowerCase().slice(0, 100);
  if (q) {
    where +=
      " AND (instr(lower(coalesce(username,'')), ?) > 0 OR instr(lower(coalesce(account_label,'')), ?) > 0" +
      " OR instr(lower(coalesce(app_name,'')), ?) > 0 OR instr(lower(coalesce(item_name,'')), ?) > 0" +
      " OR instr(lower(coalesce(message,'')), ?) > 0)";
    params.push(q, q, q, q, q);
  }
  // Jumlah per event dihitung sebelum filter event/hasil, supaya chip filter tetap menunjukkan angka semua pilihan.
  const counts = Object.fromEntries(
    (db.prepare(`SELECT event, COUNT(*) AS n FROM access_logs WHERE ${where} GROUP BY event`).all(...params) as { event: string; n: number }[]).map(
      (r) => [r.event, r.n],
    ),
  );
  if (filters.event && events.includes(filters.event)) {
    where += " AND event = ?";
    params.push(filters.event);
  }
  const { failed } = db.prepare(`SELECT COUNT(*) AS failed FROM access_logs WHERE ${where} AND ok = 0`).get(...params) as { failed: number };
  if (filters.result === "ok" || filters.result === "failed") {
    where += " AND ok = ?";
    params.push(filters.result === "ok" ? 1 : 0);
  }
  const { total } = db.prepare(`SELECT COUNT(*) AS total FROM access_logs WHERE ${where}`).get(...params) as { total: number };
  const rows = db
    .prepare(`SELECT * FROM access_logs WHERE ${where} ORDER BY id DESC LIMIT ? OFFSET ?`)
    .all(...params, ACCESS_PAGE_SIZE, (page - 1) * ACCESS_PAGE_SIZE) as AccessLogRow[];
  return { rows, total, counts, failed };
}

export function listTurnitinAccessLogs(limit = 200): AccessLogRow[] {
  return db
    .prepare("SELECT * FROM access_logs WHERE event='turnitin-check' ORDER BY id DESC LIMIT ?")
    .all(limit) as AccessLogRow[];
}

import { config } from "./config.js";
import { now } from "./db.js";
import { listAccounts, latestSnapshot, type AccountRow } from "./accounts.js";
import { refreshAccountLocked } from "./refresh.js";

/**
 * Backup cookie massal dari dashboard admin.
 *
 * Sengaja TIDAK paralel: login akun satu per satu dengan jeda (default 30 detik,
 * bisa diatur) supaya pola request-nya wajar dan tidak memicu ban dari provider.
 * Job berjalan di latar belakang; dashboard memantau progresnya lewat
 * /api/backup/cookies/status, lalu mengunduh satu bundel JSON berisi cookie
 * terbaru semua akun.
 */

export interface BackupEntryResult {
  id: string;
  label: string;
  ok: boolean;
  error?: string;
  cookieCount?: number;
}

export interface BackupJob {
  id: string;
  status: "running" | "done" | "cancelled" | "failed";
  delaySec: number;
  total: number;
  completed: number;
  /** Akun yang sedang diproses (null saat jeda / selesai). */
  currentId: string | null;
  currentLabel: string | null;
  startedAt: number;
  updatedAt: number;
  finishedAt: number | null;
  /** unix seconds kapan akun berikutnya mulai (null kalau tidak sedang jeda). */
  nextRunAt: number | null;
  results: BackupEntryResult[];
  error?: string;
}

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

/**
 * Mulai backup. delaySec harus sudah divalidasi pemanggil (lihat server.ts).
 * Mengembalikan job yang baru, atau error kalau masih ada job berjalan.
 */
export function startBackup(delaySec: number): { ok: true; job: BackupJob } | { ok: false; error: string } {
  if (job?.status === "running") return { ok: false, error: "A backup is already running. Wait for it to finish or cancel it first." };

  const accounts = listAccounts();
  if (!accounts.length) return { ok: false, error: "No active accounts to back up. Add or enable an account first." };

  const startedAt = now();
  job = {
    id: `bk-${startedAt}-${Math.random().toString(36).slice(2, 8)}`,
    status: "running",
    delaySec,
    total: accounts.length,
    completed: 0,
    currentId: null,
    currentLabel: null,
    startedAt,
    updatedAt: startedAt,
    finishedAt: null,
    nextRunAt: null,
    results: [],
  };
  cancelRequested = false;

  void runBackup(job, accounts, delaySec);
  return { ok: true, job };
}

async function runBackup(target: BackupJob, accounts: AccountRow[], delaySec: number) {
  try {
    for (let i = 0; i < accounts.length; i++) {
      if (cancelRequested) break;
      const acc = accounts[i]!;
      target.currentId = acc.id;
      target.currentLabel = acc.label;
      target.nextRunAt = null;
      target.updatedAt = now();

      // Satu akun per waktu + login penuh. refreshAccount juga menyimpan
      // snapshot cookie baru dan menyinkronkan katalog app.
      const res = await refreshAccountLocked(acc.id, "manual");
      target.results.push({
        id: acc.id,
        label: acc.label,
        ok: res.ok,
        error: res.error,
        cookieCount: res.cookieCount,
      });
      target.completed++;
      target.currentId = null;
      target.currentLabel = null;
      target.updatedAt = now();

      const isLast = i === accounts.length - 1;
      if (!isLast && !cancelRequested) {
        target.nextRunAt = now() + delaySec;
        target.updatedAt = now();
        await sleep(delaySec * 1000);
        target.nextRunAt = null;
      }
    }
    target.status = cancelRequested ? "cancelled" : "done";
  } catch (e) {
    target.status = "failed";
    target.error = (e as Error).message;
  } finally {
    target.currentId = null;
    target.currentLabel = null;
    target.nextRunAt = null;
    target.finishedAt = now();
    target.updatedAt = now();
    cancelRequested = false;
  }
}

export interface BackupBundleEntry {
  id: string;
  label: string;
  email: string;
  capturedAt: number;
  cookieCount: number;
  cookies: unknown[];
}

export interface BackupBundle {
  format: "cookie-vault-backup/v1";
  generatedAt: number;
  accountCount: number;
  accounts: BackupBundleEntry[];
}

/** Bundel semua cookie akun aktif dari snapshot terbaru (tanpa login ulang). */
export function buildBackupBundle(): BackupBundle {
  const accounts = listAccounts();
  const entries: BackupBundleEntry[] = [];
  for (const a of accounts) {
    try {
      const snap = latestSnapshot(a.id);
      if (!snap) continue;
      entries.push({
        id: a.id,
        label: a.label,
        email: a.email,
        capturedAt: snap.capturedAt,
        cookieCount: snap.cookieCount,
        cookies: snap.cookies,
      });
    } catch (e) {
      // Satu snapshot rusak (mis. SECRET_KEY diganti) tidak boleh menggagalkan
      // seluruh bundel -- lewati akun itu.
      console.warn(`[backup] could not read cookies for ${a.id}: ${(e as Error).message}`);
    }
  }
  return {
    format: "cookie-vault-backup/v1",
    generatedAt: now(),
    accountCount: entries.length,
    accounts: entries,
  };
}

/** Jeda default dari .env, sudah dijepit ke batas aman. */
export function defaultDelaySec(): number {
  return Math.min(Math.max(Math.floor(config.backup.delaySec), config.backup.minDelaySec), config.backup.maxDelaySec);
}

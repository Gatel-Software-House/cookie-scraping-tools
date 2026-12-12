import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";
import type { EditorCookie } from "./cookies.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCRIPTS_DIR = join(__dirname, "../../scripts");
const PYTHON = process.env.PYTHON_BIN || (process.platform === "win32" ? "python" : "python3");

/**
 * premiumportal.id ada di balik Cloudflare bot-management yang memblokir
 * request login/API dari Chromium otomatisasi (Playwright headless MAUPUN
 * headed) -- lihat scripts/portal_client.py untuk riset lengkapnya. Semua
 * komunikasi ke portal karena itu lewat skrip Python (curl_cffi, TLS
 * fingerprint Chrome asli), dipanggil sebagai subprocess dari sini.
 */
function runPython<T>(script: string, input: unknown, timeoutMs = 45_000): Promise<T | { ok: false; error: string }> {
  return new Promise((resolve) => {
    const proc = spawn(PYTHON, [join(SCRIPTS_DIR, script)], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      proc.kill("SIGKILL");
      resolve({ ok: false, error: `Timed out waiting for ${script} (${timeoutMs / 1000}s)` });
    }, timeoutMs);

    proc.stdout.on("data", (d) => (stdout += d));
    proc.stderr.on("data", (d) => (stderr += d));
    proc.on("error", (e) => {
      clearTimeout(timer);
      resolve({ ok: false, error: `Failed to run Python (${PYTHON}): ${e.message}. Make sure Python 3 + curl_cffi are installed.` });
    });
    proc.on("close", () => {
      clearTimeout(timer);
      const line = stdout.trim().split("\n").pop() ?? "";
      try {
        resolve(JSON.parse(line));
      } catch {
        resolve({ ok: false, error: `Invalid output from ${script}. stderr: ${stderr.slice(0, 300)}` });
      }
    });

    proc.stdin.write(JSON.stringify(input));
    proc.stdin.end();
  });
}

/**
 * Sama seperti runPython, tapi meneruskan setiap baris JSON yang dicetak skrip
 * (NDJSON) ke `onEvent` supaya balasan AI bisa di-stream ke browser.
 */
export function runPythonLines<T>(
  script: string,
  input: unknown,
  onEvent: (event: T) => void,
  timeoutMs = 180_000,
): Promise<{ ok: true } | { ok: false; error: string }> {
  return new Promise((resolve) => {
    const proc = spawn(PYTHON, [join(SCRIPTS_DIR, script)], { stdio: ["pipe", "pipe", "pipe"] });
    let buffer = "";
    let stderr = "";
    let error: string | null = null;
    const timer = setTimeout(() => {
      proc.kill("SIGKILL");
      resolve({ ok: false, error: `Timed out waiting for ${script} (${timeoutMs / 1000}s)` });
    }, timeoutMs);
    const flushLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const event = JSON.parse(trimmed) as T & { error?: string };
        if (typeof event.error === "string") error = event.error;
        onEvent(event);
      } catch {
        // Baris parsial/rusak: abaikan; stream tetap jalan.
      }
    };
    proc.stdout.on("data", (d: Buffer) => {
      buffer += d.toString("utf8");
      let idx: number;
      while ((idx = buffer.indexOf("\n")) !== -1) {
        flushLine(buffer.slice(0, idx));
        buffer = buffer.slice(idx + 1);
      }
    });
    proc.stderr.on("data", (d) => (stderr += d));
    proc.on("error", (e) => {
      clearTimeout(timer);
      resolve({ ok: false, error: `Failed to run Python (${PYTHON}): ${e.message}. Make sure Python 3 + curl_cffi are installed.` });
    });
    proc.on("close", () => {
      clearTimeout(timer);
      flushLine(buffer);
      if (error) resolve({ ok: false, error });
      else resolve({ ok: true });
    });
    proc.stdin.write(JSON.stringify(input));
    proc.stdin.end();
  });
}

// ---------- portal_client.py: login & status langganan premiumportal.id ----------
interface ClientOk {
  ok: true;
  accessToken: string;
  refreshToken: string | null;
  premiumExpiresAt: string | null;
  packageName: string | null;
  relogged: boolean;
}
type ClientResult = ClientOk | { ok: false; error: string; rateLimited?: boolean };

function runPortalClient(input: { email?: string; password?: string; accessToken?: string | null }) {
  return runPython<ClientOk>("portal_client.py", input);
}

export interface ListAccountEntry {
  itemId: string;
  itemName: string | null;
  username: string | null;
  password: string | null;
  url: string | null;
  isActive: boolean;
}
type ListAccountResult = { ok: true; accounts: ListAccountEntry[] } | { ok: false; error: string };

/**
 * App bertipe "list" (mis. Bloomberg, Consensus): beberapa item membagikan 1
 * kumpulan akun yang sama, ditampilkan di premiumportal.id/list-account/{slug}
 * (situs utama, bukan consumer-api -- lihat portal_client.py). HANYA dipanggil
 * atas aksi eksplisit pengguna, sama seperti cookie/kredensial lain.
 */
export function fetchListAccountsLive(accessToken: string, typeSlug: string) {
  return runPython<{ ok: true; accounts: ListAccountEntry[] }>("portal_client.py", { mode: "list-account", accessToken, type: typeSlug });
}

/**
 * App bertipe "link" yang memakai halaman /manual-account/{service} (mis.
 * Gemini AI, Vision+). Akun diambil lewat Server Action Next.js
 * "getUserAccounts(service)" -- lihat catatan mode "manual-account" di
 * portal_client.py. Sama seperti list-account: hanya atas aksi eksplisit
 * pengguna, dan satu panggilan bisa mengembalikan beberapa akun.
 */
export function fetchManualAccountsLive(accessToken: string, serviceName: string) {
  return runPython<{ ok: true; accounts: ListAccountEntry[] }>("portal_client.py", {
    mode: "manual-account",
    accessToken,
    type: serviceName,
  });
}

export type { ListAccountResult };

// ---------- downloader apps (premiumportal.id/downloader/{service}) ----------

export interface DownloaderService {
  id: string;
  name: string;
  url: string | null;
  image: string | null;
  status: string | null;
  dailyLimit: number | null;
}

export interface DownloaderHistoryItem {
  id: string | null;
  requestUrl: string | null;
  status: string | null;
  method: string | null;
  downloadUrl: string | null;
  createdAt: string | null;
}

export interface DownloaderStatus {
  service: DownloaderService;
  quota: { used: number; limit: number | null; available: boolean };
  history: DownloaderHistoryItem[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  historyError: string | null;
}

/**
 * App bertipe "link" yang URL-nya /downloader/{service} (Creative-Fabrica,
 * Pngtree, Slidesdocs, Envato, IconScout, ...). Bukan cookie/kredensial:
 * pengguna mengirim tautan aset, server portal memprosesnya, hasilnya muncul
 * di riwayat sebagai tautan unduhan. Server Action yang dipakai halaman itu
 * ditemukan dengan membongkar chunk /downloader/{service}:
 * getDownloaderServiceAction, checkDownloaderLimitAction,
 * getDownloaderHistoryAction, submitDownloaderAction.
 */
export function fetchDownloaderStatusLive(accessToken: string, service: string, page = 1, limit = 10) {
  return runPython<{ ok: true } & DownloaderStatus>("portal_client.py", {
    mode: "downloader-status",
    accessToken,
    type: service,
    page,
    limit,
  });
}

export function submitDownloaderRequestLive(accessToken: string, service: string, requestUrl: string, format?: string) {
  return runPython<{ ok: true; message: string }>("portal_client.py", {
    mode: "downloader-submit",
    accessToken,
    type: service,
    requestUrl,
    ...(format ? { format } : {}),
  });
}

export interface LoginResult {
  ok: boolean;
  cookies: EditorCookie[];
  accessToken?: string;
  expiresAt: number | null;
  error?: string;
  rateLimited?: boolean;
}
function toCookieSnapshot(accessToken: string, refreshToken: string | null): EditorCookie[] {
  // JWT accessToken menyimpan "exp" sendiri (~24 jam); dipakai sebagai expirationDate.
  let exp: number | undefined;
  try {
    const payload = JSON.parse(Buffer.from(accessToken.split(".")[1], "base64url").toString("utf8"));
    exp = typeof payload.exp === "number" ? payload.exp : undefined;
  } catch {
    exp = undefined;
  }
  const base = (name: string, value: string): EditorCookie => ({
    domain: "premiumportal.id",
    hostOnly: true,
    httpOnly: false,
    name,
    path: "/",
    sameSite: "lax",
    secure: true,
    session: !exp,
    storeId: "0",
    value,
    ...(exp ? { expirationDate: exp } : {}),
  });
  const cookies = [base("accessToken", accessToken)];
  if (refreshToken) cookies.push(base("refreshToken", refreshToken));
  return cookies;
}

/** Login penuh (email+password) -> cookie sesi dashboard premiumportal.id. */
export async function loginAndCapture(email: string, password: string): Promise<LoginResult> {
  const res = (await runPortalClient({ email, password, accessToken: null })) as ClientResult;
  if (!res.ok) return { ok: false, cookies: [], expiresAt: null, error: res.error, rateLimited: res.rateLimited };
  const cookies = toCookieSnapshot(res.accessToken, res.refreshToken);
  const premiumExpiresAt = res.premiumExpiresAt ? Math.floor(new Date(res.premiumExpiresAt).getTime() / 1000) : null;
  return { ok: true, cookies, accessToken: res.accessToken, expiresAt: premiumExpiresAt };
}

/**
 * Cek apakah accessToken yang tersimpan masih valid, tanpa login ulang.
 * Membedakan sesi benar-benar kedaluwarsa (`expired: true`) dari error jaringan/Cloudflare sementara.
 */
export interface CheckSessionResult {
  ok: boolean;
  expired: boolean;
  rateLimited?: boolean;
  error?: string;
}

export async function checkSessionAlive(cookies: EditorCookie[]): Promise<CheckSessionResult> {
  const accessToken = cookies.find((c) => c.name === "accessToken")?.value;
  if (!accessToken) return { ok: false, expired: true, error: "missing accessToken" };
  const res = (await runPortalClient({ accessToken })) as {
    ok: boolean;
    expired?: boolean;
    transient?: boolean;
    error?: string;
  };
  if (res.ok) return { ok: true, expired: false };
  return {
    ok: false,
    expired: res.expired === true && !res.transient,
    rateLimited: res.error?.includes("429") ?? false,
    error: res.error,
  };
}

export async function closeBrowser() {
  // tidak ada browser untuk ditutup lagi (login lewat curl_cffi/python, bukan Playwright)
}

// ---------- apps_client.py: katalog app + cookie per item (consumer-api) ----------

export interface PortalAppItem {
  itemId: string;
  itemName: string | null;
  url: string | null;
}
export interface PortalApp {
  appId: string;
  name: string;
  category: string | null;
  targetType: string | null;
  logo: string | null;
  url: string | null;
  note: string | null;
  isDesktopOnly: boolean;
  items: PortalAppItem[];
}
type ListAppsResult = { ok: true; apps: PortalApp[] } | { ok: false; error: string };

/** Daftar app + item (aman dipanggil otomatis -- hanya metadata, bukan klaim cookie). */
export function listPortalAppsLive(accessToken: string) {
  return runPython<{ ok: true; apps: PortalApp[] }>("apps_client.py", { mode: "list", accessToken });
}

/** Ambil file logo app dari CDN provider (lewat curl_cffi karena Cloudflare memblokir non-browser TLS). */
export function fetchAppLogoLive(file: string) {
  return runPython<{ ok: true; contentType: string; data: string }>("apps_client.py", { mode: "logo", file }, 20_000);
}

type GetCookiesResult = { ok: true; cookies: EditorCookie[] } | { ok: false; error: string };

/**
 * Ambil cookie 1 item spesifik. Dipanggil dari tombol "Get" manual dan dari job
 * "Backup app cookies" -- yang terakhir berjalan berurutan dengan jeda dan
 * batas harian per app. Beberapa app punya limit harian (mis. Netflix 10x/24
 * jam); jangan pernah memanggilnya paralel atau tanpa batas.
 */
export function fetchItemCookiesLive(accessToken: string, itemId: string) {
  return runPython<{ ok: true; cookies: EditorCookie[] }>("apps_client.py", { mode: "get-cookies", accessToken, itemId });
}

export interface PortalCreds {
  url: string | null;
  username: string | null;
  password: string | null;
}
type GetCredsResult = ({ ok: true } & PortalCreds) | { ok: false; error: string };

/**
 * Username/password untuk app bertipe "autofill" (mis. MediaFire, QuillBot,
 * Bloomberg) -- app ini membagikan akun lewat kredensial, bukan cookie.
 * Sama seperti fetchItemCookiesLive: HANYA dipanggil atas aksi eksplisit
 * pengguna (klik "Get"/"Refresh"), tidak pernah otomatis.
 */
export function fetchItemCredsLive(accessToken: string, itemId: string) {
  return runPython<{ ok: true } & PortalCreds>("apps_client.py", { mode: "get-creds", accessToken, itemId });
}

// ---------- Turnitin / Similarity Checker (ppe.premiumportal.id) ----------

export type TurnitinEngine = "ppe" | "turnitinsai";

export interface SimilarityItem {
  id: string;
  historyId: string | null;
  fileName: string;
  plagiarismPercentage: number;
  status: string;
  createdAt: string | null;
  downloadUrl: string | null;
  rawPath?: string | null;
}
export interface SimilarityPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface SimilarityStatus {
  engine?: TurnitinEngine;
  points: number;
  items: SimilarityItem[];
  pagination: SimilarityPagination;
}

export function fetchSimilarityStatusLive(accessToken: string, page = 1, limit = 7, engine?: TurnitinEngine) {
  return runPython<{ ok: true } & SimilarityStatus>("portal_client.py", {
    mode: "similarity-status",
    accessToken,
    page,
    limit,
    ...(engine ? { engine } : {}),
  });
}

export interface SimilaritySubmitInput {
  filePath: string;
  fileName: string;
  mode: "regular" | "advanced";
  includeQuotes: boolean;
  includeBibliography: boolean;
  includeLogo: boolean;
  engine?: TurnitinEngine;
}

export function submitSimilarityCheckLive(accessToken: string, input: SimilaritySubmitInput) {
  return runPython<{ ok: true; engine?: TurnitinEngine; id: string | null; historyId: string | null }>(
    "portal_client.py",
    {
      mode: "similarity-submit",
      accessToken,
      filePath: input.filePath,
      fileName: input.fileName,
      checkMode: input.mode,
      includeQuotes: input.includeQuotes,
      includeBibliography: input.includeBibliography,
      includeLogo: input.includeLogo,
      ...(input.engine ? { engine: input.engine } : {}),
    },
    120_000,
  );
}

export interface SimilarityProgress {
  engine?: TurnitinEngine;
  id: string;
  status: string;
  progress: number;
  plagiarismPercentage: number;
  downloadUrl: string | null;
}

export function fetchSimilarityProgressLive(accessToken: string, id: string, engine?: TurnitinEngine) {
  return runPython<{ ok: true } & SimilarityProgress>("portal_client.py", {
    mode: "similarity-progress",
    accessToken,
    id,
    ...(engine ? { engine } : {}),
  });
}

export interface SimilarityAllItem extends SimilarityItem {
  engine: TurnitinEngine;
}

export function fetchSimilarityAllLive(accessToken: string) {
  return runPython<{
    ok: true;
    ppePoints: number | null;
    turnitinsaiPoints: number | null;
    items: SimilarityAllItem[];
  }>("portal_client.py", { mode: "similarity-all", accessToken }, 60_000);
}


// ---------- PPE CDN Storage & Asset Upload (ppe.premiumportal.id) ----------

export interface CdnStorageFile {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  url: string | null;
  downloadUrl: string | null;
  service: string;
  createdAt: string | null;
}

export interface CdnUploadItem {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  url: string | null;
  status: string | null;
  createdAt: string | null;
}

export interface CdnUsage {
  currentBytes: number;
  limitBytes: number;
}

export function fetchCdnListLive(accessToken: string) {
  return runPython<{
    ok: true;
    usage: CdnUsage;
    storageFiles: CdnStorageFile[];
    uploads: CdnUploadItem[];
  }>("portal_client.py", { mode: "cdn-list", accessToken }, 45_000);
}

export function uploadCdnAssetLive(
  accessToken: string,
  input: { filePath: string; fileName: string; mimeType: string },
) {
  return runPython<{ ok: true; key: string; upload: CdnUploadItem }>(
    "portal_client.py",
    { mode: "cdn-upload", accessToken, ...input },
    180_000,
  );
}

export interface CdnDeleteResult {
  ok: true;
  storageDeleted: boolean;
  uploadDeleted?: boolean;
  warning?: string;
}

export function deleteCdnFileLive(accessToken: string, id: string, source: "storage" | "upload") {
  return runPython<CdnDeleteResult>("portal_client.py", { mode: "cdn-delete", accessToken, id, source });
}

// ---------- PPE Tools Workspace (ppe.premiumportal.id) ----------

export function runPpeToolLive<T extends Record<string, unknown>>(
  mode: string,
  accessToken: string,
  payload: Record<string, unknown> = {},
  timeoutMs = 60_000,
) {
  return runPython<{ ok: true } & T>("portal_client.py", { mode, accessToken, ...payload }, timeoutMs);
}

/** Lampiran chat/research yang tersimpan di CDN PPE; CDN menolak request tanpa sesi portal. */
export function fetchAttachmentLive(accessToken: string, url: string, name?: string) {
  return runPython<{ ok: true; fileName: string; contentType: string; data: string }>(
    "portal_client.py",
    { mode: "ppe-attachment", accessToken, url, name },
    90_000,
  );
}
export type { ListAppsResult, GetCookiesResult, GetCredsResult };

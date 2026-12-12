import { toast } from "./toast";
import { plural } from "./utils";

export interface AccountDto {
  id: string;
  label: string;
  email: string;
  status: "unknown" | "valid" | "expired" | "refreshing" | "error";
  lastCheckedAt: number | null;
  lastRefreshedAt: number | null;
  expiresAt: number | null;
  lastError: string | null;
  appCount: number;
  isPrimary: boolean;
  /** false = dinonaktifkan admin; worker melewati akun ini. */
  enabled: boolean;
  /** "env" = dari .env, "ui" = dibuat dari dashboard. */
  source: "env" | "ui";
}

export interface BulkAccountIssueDto {
  line: number;
  username: string;
  reason: string;
}

export interface BulkAccountResultDto {
  created: AccountDto[];
  skipped: BulkAccountIssueDto[];
  errors: BulkAccountIssueDto[];
}

export type BackupItemOutcome = "fetched" | "capped" | "error";

export interface BackupItemResultDto {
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

export interface BackupJobDto {
  id: string;
  status: "running" | "done" | "cancelled" | "failed";
  delaySec: number;
  dailyCap: number;
  scopeAccountId?: string | null;
  scopeAppId?: string | null;
  source?: CatalogSource;
  kind?: FetchJobKind;
  refresh?: boolean;
  accounts: number;
  apps: number;
  totalItems: number;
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
  nextRunAt: number | null;
  results: BackupItemResultDto[];
  error?: string;
}

export interface FetchJobStatusDto {
  job: BackupJobDto | null;
  delaySec: number;
  minDelaySec: number;
  maxDelaySec: number;
  dailyCap: number;
}

export interface BackupPreviewDto {
  accounts: number;
  apps: number;
  items: number;
  ready: number;
  fetchable: number;
  capped: number;
  estimatedMinutes: number;
}

export interface BackupStatusDto {
  job: BackupJobDto | null;
  defaultDelaySec: number;
  minDelaySec: number;
  maxDelaySec: number;
  defaultDailyCap: number;
  minDailyCap: number;
  maxDailyCap: number;
  preview: BackupPreviewDto;
}

export type CatalogSource = "live" | "backup";

export interface AppDto {
  appId: string;
  name: string;
  category: string | null;
  targetType: string | null;
  logo: string | null;
  url: string | null;
  note: string | null;
  isDesktopOnly: boolean;
  itemCount: number;
  hiddenInLive?: boolean;
}

export interface AppSearchHitDto {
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

export interface ItemDto {
  itemId: string;
  itemName: string | null;
  url: string | null;
  lastFetchedAt: number | null;
  lastCookieCount: number | null;
  lastError: string | null;
  lastCredsFetchedAt: number | null;
  lastCredsError: string | null;
  hasCreds: boolean;
  hiddenInLive?: boolean;
}

export interface CredsDto {
  url: string | null;
  username: string | null;
  password: string | null;
}

/** 1 akun untuk app bertipe "list" (mis. Bloomberg, Consensus) -- bisa lebih dari satu per app. */
export interface ListAccountDto extends CredsDto {
  itemId: string;
  itemName: string | null;
  isActive: boolean;
}

export interface DownloaderServiceDto {
  id: string;
  name: string;
  url: string | null;
  image: string | null;
  status: string | null;
  dailyLimit: number | null;
}

export interface DownloaderHistoryDto {
  id: string | null;
  requestUrl: string | null;
  status: string | null;
  method: string | null;
  downloadUrl: string | null;
  createdAt: string | null;
}

export interface DownloaderStatusDto {
  ok: true;
  service: DownloaderServiceDto;
  quota: { used: number; limit: number | null; available: boolean };
  history: DownloaderHistoryDto[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  historyError: string | null;
}

export type TurnitinEngine = "ppe" | "turnitinsai";
export interface TurnitinItemDto {
  id: string;
  historyId: string | null;
  fileName: string;
  plagiarismPercentage: number;
  status: string;
  createdAt: string | null;
  downloadUrl: string | null;
  rawPath?: string | null;
}

export interface TurnitinStatusDto {
  ok: true;
  engine: TurnitinEngine;
  points: number;
  items: TurnitinItemDto[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface TurnitinProgressDto {
  ok: true;
  engine: TurnitinEngine;
  id: string;
  status: string;
  progress: number;
  plagiarismPercentage: number;
  downloadUrl: string | null;
}

export interface TurnitinCdnItemDto extends TurnitinItemDto {
  engine: TurnitinEngine;
  accountId: string;
  accountLabel: string;
  cdnUrl: string | null;
  uploadedBy: string | null;
}

export interface TurnitinCdnHistoryDto {
  accounts: {
    accountId: string;
    accountLabel: string;
    ppePoints: number | null;
    turnitinsaiPoints: number | null;
    error: string | null;
  }[];
  items: TurnitinCdnItemDto[];
  localUploads: AccessLogDto[];
}

export interface CdnStorageFileDto {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  url: string | null;
  downloadUrl: string | null;
  service: string;
  createdAt: string | null;
}

export interface CdnUploadItemDto {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  url: string | null;
  status: string | null;
  createdAt: string | null;
}

export interface CdnListDto {
  ok: true;
  usage: { currentBytes: number; limitBytes: number };
  storageFiles: CdnStorageFileDto[];
  uploads: CdnUploadItemDto[];
}

export interface CdnDeleteDto {
  ok: true;
  storageDeleted: boolean;
  uploadDeleted?: boolean;
  warning?: string;
}

export interface RunDto {
  id: number;
  account_id: string;
  kind: "check" | "login" | "apps-sync" | "item-fetch";
  ok: number;
  message: string | null;
  duration_ms: number;
  at: number;
}

export interface MeDto {
  username: string;
  role: "admin" | "user";
  /** unix seconds -- dipakai untuk menjadwalkan auto-logout tepat saat sesi berakhir. */
  expiresAt: number | null;
}

export interface SessionSettingsDto {
  ttlSec: number;
  minSec: number;
  maxSec: number;
}

export interface WorkerSettingsDto {
  checkIntervalSec: number;
  minSec: number;
  maxSec: number;
  fetchDelaySec: number;
  minFetchDelaySec: number;
  maxFetchDelaySec: number;
}

export interface UserDto {
  id: number;
  username: string;
  createdAt: number;
  lastLoginAt: number | null;
  /** null = tidak pernah kedaluwarsa (unix seconds). */
  expiresAt: number | null;
  /** turunan dari expiresAt di server -- false berarti username/password ini sudah ditolak login. */
  active: boolean;
  /** null = pakai default global (lihat SessionSettingsDto). */
  sessionTtlSec: number | null;
}

export interface AccessLogDto {
  id: number;
  at: number;
  event:
    | "login"
    | "logout"
    | "settings-change"
    | "force-logout"
    | "cookie-get"
    | "cookie-download"
    | "session-download"
    | "creds-get"
    | "creds-view"
    | "account-change"
    | "backup"
    | "turnitin-check"
    | "cdn-upload"
    | "cdn-delete"
    | "downloader-request"
    | "ppe-tool";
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

export interface PpeApiKeyDto {
  publicId: string;
  label: string;
  key: string;
  createdAt?: string | null;
  rules?: { isUnlimit?: boolean; limitTime?: string | null };
}

export interface PpeLanguageDto {
  name: string;
  slug: string;
  icon?: string | null;
}

export interface PpeTranslationResultDto {
  id?: string;
  languageFrom?: string;
  languageFromName?: string;
  languageTo?: string;
  languageToName?: string;
  textFrom?: string;
  textTo?: string;
}

export interface PpeGrammarSuggestionDto {
  id: string;
  category?: string;
  original?: string;
  replacement?: string;
  explanation?: string;
}

export interface PpeGrammarResultDto {
  status?: string;
  writing_quality?: number;
  quality_label?: string;
  /** Payload live memakai snake_case; correctedText hanya ada di jawaban lama. */
  corrected_text?: string;
  correctedText?: string;
  scores?: { grammar?: number; fluency?: number; clarity?: number; engagement?: number };
  suggestions?: PpeGrammarSuggestionDto[];
}

export interface PpeParaphraseResultDto {
  status?: string;
  mode?: string;
  language?: string;
  originalText?: string;
  /** Bentuk live: satu hasil di `result.text`, plus daftar `results[]` per mode. */
  result?: { text?: string } | null;
  results?: { mode: string; text: string }[];
}

export interface PpeChatHistoryItemDto {
  id: string;
  title?: string;
  toolType?: string;
  resultId?: string;
  createdAt?: string;
}

/** Lampiran pesan (gambar/dokumen) yang diunggah pengguna atau dibuat AI. */
export interface PpeChatFileDto {
  id?: string;
  name?: string;
  filename?: string;
  size?: number;
  type?: string;
  mimeType?: string;
  url?: string;
  downloadUrl?: string;
  /** Nama kolom PPE membingungkan: berisi URL CDN untuk file hasil AI. */
  base64?: string;
}
export interface PpeChatMessageDto {
  id?: string;
  role: string;
  content: string;
  createdAt?: string;
  files?: PpeChatFileDto[];
  generatedFiles?: PpeChatFileDto[];
  fileUrls?: (string | PpeChatFileDto)[];
  suggestions?: { label?: string; prompt?: string }[];
}

export interface PpePresentationProjectDto {
  id: string;
  title?: string;
  updatedAt?: string;
  createdAt?: string;
  slideCount?: number;
}

export interface PpePresentationLimitsDto {
  projects?: { unlimited?: boolean; usage?: number; limit?: number; remaining?: number };
  slidesPerDeck?: { unlimited?: boolean; limit?: number };
  aiUsage?: { unlimited?: boolean };
}

export interface AccessLogPageDto {
  rows: AccessLogDto[];
  total: number;
  /** Jumlah per event dengan filter IP/teks yang sama, tanpa filter event/hasil. */
  counts: Record<string, number>;
  /** Jumlah gagal dengan filter yang sama, tanpa filter hasil. */
  failed: number;
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  // Fastify menolak (400) request yang punya header Content-Type: application/json
  // tapi body-nya kosong -- jadi header itu hanya disertakan kalau memang ada body.
  const headers: Record<string, string> = { ...(init?.headers as Record<string, string>) };
  if (init?.body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(path, {
    ...init,
    headers,
    credentials: "include",
  });
  if (!res.ok) {
    // sesi habis / user dihapus di tengah jalan -> kembali ke halaman login
    if (res.status === 401 && path !== "/api/login") window.dispatchEvent(new Event("unauthorized"));
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `HTTP ${res.status}`);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}
/**
 * Baca SSE token-per-token dari route /messages/stream. Bila server membalas
 * JSON biasa (mis. validasi gagal), kembalikan bentuk non-stream agar pemanggil
 * tidak perlu dua jalur.
 */
async function streamAgentMessage(
  url: string,
  body: unknown,
  onDelta: (text: string) => void,
): Promise<{ reply: string; files?: PpeChatFileDto[] }> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify(body),
    credentials: "include",
  });
  if (!res.ok) {
    if (res.status === 401) window.dispatchEvent(new Event("unauthorized"));
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error ?? `HTTP ${res.status}`);
  }
  if (!(res.headers.get("content-type") ?? "").includes("text/event-stream")) {
    const data = (await res.json()) as { reply?: string; files?: PpeChatFileDto[]; error?: string };
    if (data.error) throw new Error(data.error);
    return { reply: data.reply ?? "", files: data.files };
  }
  const reader = res.body?.getReader();
  if (!reader) throw new Error("Streaming is not supported by this browser.");
  const decoder = new TextDecoder();
  let buffer = "";
  let reply = "";
  let files: PpeChatFileDto[] | undefined;
  let failure: string | null = null;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      const chunk = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const dataLine = chunk.split("\n").find((line) => line.startsWith("data: "));
      if (!dataLine) continue;
      const payload = dataLine.slice(6);
      if (payload === "[DONE]") continue;
      try {
        const event = JSON.parse(payload) as { delta?: string; done?: boolean; files?: PpeChatFileDto[]; error?: string };
        if (event.error) failure = event.error;
        if (event.delta) {
          reply += event.delta;
          onDelta(event.delta);
        }
        if (event.done && event.files) files = event.files;
      } catch {
        // Event terpotong: sisa buffer diproses di iterasi berikutnya.
      }
    }
  }
  if (failure) throw new Error(failure);
  return { reply, files };
}
export const api = {
  login: (username: string, password: string) =>
    req<MeDto>("/api/login", { method: "POST", body: JSON.stringify({ username, password }) }),
  me: () => req<MeDto>("/api/me"),
  users: () => req<UserDto[]>("/api/users"),
  createUser: (username: string, password: string, expiresAt: number | null = null) =>
    req<{ ok: true }>("/api/users", { method: "POST", body: JSON.stringify({ username, password, expiresAt }) }),
  setUserPassword: (id: number, password: string) =>
    req<{ ok: true }>(`/api/users/${id}/password`, { method: "PUT", body: JSON.stringify({ password }) }),
  deleteUser: (id: number) => req<{ ok: true }>(`/api/users/${id}`, { method: "DELETE" }),
  signOutUser: (id: number) => req<{ ok: true }>(`/api/users/${id}/sign-out`, { method: "POST", body: "{}" }),
  setUserExpiry: (id: number, expiresAt: number | null) =>
    req<{ expiresAt: number | null }>(`/api/users/${id}/expiry`, { method: "PUT", body: JSON.stringify({ expiresAt }) }),
  setUserSessionTtl: (id: number, ttlSec: number | null) =>
    req<{ ttlSec: number | null }>(`/api/users/${id}/session`, { method: "PUT", body: JSON.stringify({ ttlSec }) }),
  sessionSettings: () => req<SessionSettingsDto>("/api/settings/session"),
  setSessionTtl: (ttlSec: number) =>
    req<{ ttlSec: number }>("/api/settings/session", { method: "PUT", body: JSON.stringify({ ttlSec }) }),
  workerSettings: () => req<WorkerSettingsDto>("/api/settings/worker"),
  setWorkerSettings: (patch: { checkIntervalSec?: number; fetchDelaySec?: number }) =>
    req<{ checkIntervalSec: number; fetchDelaySec: number }>("/api/settings/worker", { method: "PUT", body: JSON.stringify(patch) }),
  logout: () => req<{ ok: true }>("/api/logout", { method: "POST" }),
  accounts: () => req<AccountDto[]>("/api/accounts"),
  account: (accountId: string) => req<AccountDto>(`/api/accounts/${accountId}`),
  createAccount: (data: { label?: string; email: string; password: string; active?: boolean }) =>
    req<AccountDto>("/api/accounts", { method: "POST", body: JSON.stringify(data) }),
  bulkCreateAccounts: (data: { lines: string; active?: boolean }) =>
    req<BulkAccountResultDto>("/api/accounts/bulk", { method: "POST", body: JSON.stringify(data) }),
  updateAccount: (accountId: string, patch: { label?: string; email?: string; password?: string; active?: boolean }) =>
    req<AccountDto>(`/api/accounts/${accountId}`, { method: "PUT", body: JSON.stringify(patch) }),
  deleteAccount: (accountId: string) => req<{ ok: true }>(`/api/accounts/${accountId}`, { method: "DELETE" }),
  backupStatus: (delaySec?: number, dailyCap?: number) => {
    const q = new URLSearchParams();
    if (delaySec !== undefined) q.set("delaySec", String(delaySec));
    if (dailyCap !== undefined) q.set("dailyCap", String(dailyCap));
    const s = q.toString();
    return req<BackupStatusDto>(`/api/backup/apps/status${s ? `?${s}` : ""}`);
  },
  startBackup: (delaySec: number, dailyCap: number) =>
    req<{ ok: true; job: BackupJobDto }>("/api/backup/apps/start", {
      method: "POST",
      body: JSON.stringify({ delaySec, dailyCap }),
    }),
  cancelBackup: () => req<{ ok: true }>("/api/backup/apps/cancel", { method: "POST", body: "{}" }),
  fetchJob: (accountId: string) => req<FetchJobStatusDto>(`/api/accounts/${encodeURIComponent(accountId)}/fetch-job`),
  startFetchJob: (
    accountId: string,
    opts: { appId?: string; source?: CatalogSource; kind?: FetchJobKind; refresh?: boolean; delaySec?: number; dailyCap?: number } = {},
  ) =>
    req<{ ok: true; job: BackupJobDto }>(`/api/accounts/${encodeURIComponent(accountId)}/fetch-job/start`, {
      method: "POST",
      body: JSON.stringify(opts),
    }),
  cancelFetchJob: (accountId: string) =>
    req<{ ok: true }>(`/api/accounts/${encodeURIComponent(accountId)}/fetch-job/cancel`, { method: "POST", body: "{}" }),
  backupUrl: () => "/api/backup/apps.json",
  apps: (accountId: string, source: CatalogSource = "live") =>
    req<AppDto[]>(`/api/accounts/${accountId}/apps${source === "backup" ? "?source=backup" : ""}`),
  searchApps: (q: string, onlyFetched: boolean) => {
    const qs = new URLSearchParams();
    if (q.trim()) qs.set("q", q.trim());
    if (onlyFetched) qs.set("onlyFetched", "1");
    const s = qs.toString();
    return req<AppSearchHitDto[]>(`/api/apps/search${s ? `?${s}` : ""}`);
  },
  items: (accountId: string, appId: string, source: CatalogSource = "live") =>
    req<ItemDto[]>(`/api/accounts/${accountId}/apps/${encodeURIComponent(appId)}/items${source === "backup" ? "?source=backup" : ""}`),
  fetchItemCookies: (accountId: string, itemId: string) =>
    req<{ ok: true; cookieCount: number }>(`/api/accounts/${accountId}/items/${encodeURIComponent(itemId)}/fetch`, { method: "POST", body: "{}" }),
  fetchItemCreds: (accountId: string, itemId: string) =>
    req<{ ok: true } & CredsDto>(`/api/accounts/${accountId}/items/${encodeURIComponent(itemId)}/creds/fetch`, { method: "POST", body: "{}" }),
  itemCreds: (accountId: string, itemId: string) =>
    req<CredsDto>(`/api/accounts/${accountId}/items/${encodeURIComponent(itemId)}/creds`),
  fetchListAccounts: (accountId: string, appId: string) =>
    req<{ ok: true; accounts: ListAccountDto[] }>(`/api/accounts/${accountId}/apps/${encodeURIComponent(appId)}/list-accounts/fetch`, {
      method: "POST",
      body: "{}",
    }),
  downloaderStatus: (accountId: string, appId: string, page = 1, limit = 10) =>
    req<DownloaderStatusDto>(
      `/api/accounts/${accountId}/apps/${encodeURIComponent(appId)}/downloader?page=${page}&limit=${limit}`,
    ),
  downloaderSubmit: (accountId: string, appId: string, requestUrl: string, format?: string) =>
    req<{ ok: true; message: string }>(`/api/accounts/${accountId}/apps/${encodeURIComponent(appId)}/downloader/submit`, {
      method: "POST",
      body: JSON.stringify({ requestUrl, ...(format ? { format } : {}) }),
    }),
  turnitinStatus: (accountId: string, page = 1, limit = 7, engine?: TurnitinEngine) =>
    req<TurnitinStatusDto>(
      `/api/accounts/${accountId}/turnitin/status?page=${page}&limit=${limit}${engine ? `&engine=${engine}` : ""}`,
    ),
  turnitinSubmit: async (
    accountId: string,
    file: File,
    opts: { mode: "regular" | "advanced"; includeQuotes: boolean; includeBibliography: boolean; engine?: TurnitinEngine },
  ): Promise<{ ok: true; engine: TurnitinEngine; id: string | null; historyId: string | null }> => {
    const qs = new URLSearchParams({
      fileName: file.name,
      mode: opts.mode,
      includeQuotes: opts.includeQuotes ? "1" : "0",
      includeBibliography: opts.includeBibliography ? "1" : "0",
      ...(opts.engine ? { engine: opts.engine } : {}),
    });
    const res = await fetch(`/api/accounts/${accountId}/turnitin/check?${qs}`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: file,
      credentials: "include",
    });
    if (!res.ok) {
      if (res.status === 401) window.dispatchEvent(new Event("unauthorized"));
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error ?? `HTTP ${res.status}`);
    }
    return res.json();
  },
  turnitinProgress: (accountId: string, checkId: string, engine?: TurnitinEngine) =>
    req<TurnitinProgressDto>(
      `/api/accounts/${accountId}/turnitin/progress/${encodeURIComponent(checkId)}${engine ? `?engine=${engine}` : ""}`,
    ),
  turnitinCdnHistory: () => req<TurnitinCdnHistoryDto>("/api/turnitin/cdn-history"),
  cdnFiles: (accountId: string) => req<CdnListDto>(`/api/accounts/${accountId}/cdn/files`),
  cdnUpload: async (accountId: string, file: File): Promise<{ ok: true; key: string; upload: CdnUploadItemDto }> => {
    const qs = new URLSearchParams({ fileName: file.name });
    const res = await fetch(`/api/accounts/${accountId}/cdn/upload?${qs}`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: file,
      credentials: "include",
    });
    if (!res.ok) {
      if (res.status === 401) window.dispatchEvent(new Event("unauthorized"));
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error ?? `HTTP ${res.status}`);
    }
    return res.json();
  },
  cdnDelete: (accountId: string, fileId: string, source: "storage" | "upload") =>
    req<CdnDeleteDto>(`/api/accounts/${accountId}/cdn/files/${encodeURIComponent(fileId)}?source=${source}`, {
      method: "DELETE",
    }),
  // PPE Tools Workspace
  ppeGatewayKeys: (accountId: string) =>
    req<{ ok: true; items: PpeApiKeyDto[] }>(`/api/accounts/${accountId}/ppe/gateway/keys`),
  ppeGatewayCreateKey: (accountId: string, body: { label: string; isUnlimit: boolean; limitTime?: string }) =>
    req<{ ok: true; apiKey: PpeApiKeyDto }>(`/api/accounts/${accountId}/ppe/gateway/keys`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  ppeGatewayDeleteKey: (accountId: string, keyId: string) =>
    req<{ ok: true }>(`/api/accounts/${accountId}/ppe/gateway/keys/${encodeURIComponent(keyId)}`, {
      method: "DELETE",
    }),
  ppeGatewaySummary: (accountId: string) =>
    req<{ ok: true; summary: Record<string, unknown> | null }>(`/api/accounts/${accountId}/ppe/gateway/summary`),
  ppeGatewayLogs: (accountId: string, page = 1, limit = 20) =>
    req<{
      ok: true;
      items: Record<string, unknown>[];
      pagination?: { page: number; limit: number; total: number; totalPages: number };
    }>(`/api/accounts/${accountId}/ppe/gateway/logs?page=${page}&limit=${limit}`),
  ppeTranslateLanguages: (accountId: string) =>
    req<{ ok: true; languages: { populars?: PpeLanguageDto[]; all?: PpeLanguageDto[]; languages?: PpeLanguageDto[] } }>(
      `/api/accounts/${accountId}/ppe/translate/languages`,
    ),
  ppeTranslateText: (accountId: string, body: { text: string; sourceLang: string; targetLang: string }) =>
    req<{ ok: true; translation: PpeTranslationResultDto }>(`/api/accounts/${accountId}/ppe/translate/text`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  ppeTranslateHistory: (accountId: string) =>
    req<{ ok: true; items: Record<string, unknown>[] }>(`/api/accounts/${accountId}/ppe/translate/history`),
  ppeTranslateDelete: (accountId: string, historyId: string) =>
    req<{ ok: true }>(`/api/accounts/${accountId}/ppe/translate/history/${encodeURIComponent(historyId)}`, {
      method: "DELETE",
    }),
  ppeGrammarCheck: (accountId: string, text: string) =>
    req<{ ok: true; jobId: string }>(`/api/accounts/${accountId}/ppe/grammar/check`, {
      method: "POST",
      body: JSON.stringify({ text, model: "standard" }),
    }),
  ppeGrammarStatus: (accountId: string, jobId: string) =>
    req<{ ok: true; result: PpeGrammarResultDto | null }>(`/api/accounts/${accountId}/ppe/grammar/status/${encodeURIComponent(jobId)}`),
  ppeParaphrase: (accountId: string, body: { text: string; mode: string; language: string }) =>
    req<{ ok: true; jobId: string | null; cached?: boolean; result?: { text?: string } | null }>(
      `/api/accounts/${accountId}/ppe/paraphrase`,
      { method: "POST", body: JSON.stringify(body) },
    ),
  ppeParaphraseStatus: (accountId: string, jobId: string) =>
    req<{ ok: true; result: PpeParaphraseResultDto | null }>(`/api/accounts/${accountId}/ppe/paraphrase/status/${encodeURIComponent(jobId)}`),
  ppeChatHistory: (accountId: string) =>
    req<{ ok: true; items: PpeChatHistoryItemDto[] }>(`/api/accounts/${accountId}/ppe/chat/history`),
  ppeChatCreate: (accountId: string, title = "New Chat") =>
    req<{ ok: true; conversation: { id?: string; conversationId?: string; resultId?: string } }>(
      `/api/accounts/${accountId}/ppe/chat/conversations`,
      { method: "POST", body: JSON.stringify({ title, model: "auto" }) },
    ),
  ppeChatMessages: (accountId: string, conversationId: string) =>
    req<{ ok: true; messages: PpeChatMessageDto[] }>(
      `/api/accounts/${accountId}/ppe/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
    ),
  ppeChatSend: (
    accountId: string,
    conversationId: string,
    body: {
      content: string;
      model?: string;
      webSearch?: boolean;
      deepResearch?: boolean;
      thinking?: boolean;
      files?: { name: string; mimeType: string; base64: string }[];
    },
  ) =>
    req<{ ok: true; reply: string; files?: PpeChatFileDto[] }>(
      `/api/accounts/${accountId}/ppe/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
      { method: "POST", body: JSON.stringify(body) },
    ),
  ppeChatSendStream: (
    accountId: string,
    conversationId: string,
    body: {
      content: string;
      model?: string;
      webSearch?: boolean;
      deepResearch?: boolean;
      thinking?: boolean;
      files?: { name: string; mimeType: string; base64: string }[];
    },
    onDelta: (text: string) => void,
  ) =>
    streamAgentMessage(
      `/api/accounts/${accountId}/ppe/chat/conversations/${encodeURIComponent(conversationId)}/messages/stream`,
      body,
      onDelta,
    ),
  ppeChatDelete: (accountId: string, conversationId: string) =>
    req<{ ok: true }>(`/api/accounts/${accountId}/ppe/chat/conversations/${encodeURIComponent(conversationId)}`, {
      method: "DELETE",
    }),
  ppeCitationList: (accountId: string) =>
    req<{ ok: true; items: PpeChatHistoryItemDto[] }>(`/api/accounts/${accountId}/ppe/citation/conversations`),
  ppeCitationCreate: (accountId: string, title = "Research Session") =>
    req<{ ok: true; conversation: { id?: string; conversationId?: string; resultId?: string } }>(
      `/api/accounts/${accountId}/ppe/citation/conversations`,
      { method: "POST", body: JSON.stringify({ title }) },
    ),
  ppeCitationSend: (
    accountId: string,
    conversationId: string,
    body: { content: string; model?: string; webSearch?: boolean; thinking?: boolean; files?: { name: string; mimeType: string; base64: string }[] },
  ) =>
    req<{ ok: true; reply: string; files?: PpeChatFileDto[] }>(
      `/api/accounts/${accountId}/ppe/citation/conversations/${encodeURIComponent(conversationId)}/messages`,
      { method: "POST", body: JSON.stringify(body) },
    ),
  ppeCitationSendStream: (
    accountId: string,
    conversationId: string,
    body: {
      content: string;
      model?: string;
      webSearch?: boolean;
      thinking?: boolean;
      files?: { name: string; mimeType: string; base64: string }[];
    },
    onDelta: (text: string) => void,
  ) =>
    streamAgentMessage(
      `/api/accounts/${accountId}/ppe/citation/conversations/${encodeURIComponent(conversationId)}/messages/stream`,
      body,
      onDelta,
    ),
  /** Lampiran CDN PPE butuh sesi portal, jadi diunduh lewat backend. */
  ppeAttachmentUrl: (accountId: string, url: string, name?: string) =>
    `/api/accounts/${accountId}/ppe/attachment?url=${encodeURIComponent(url)}${name ? `&name=${encodeURIComponent(name)}` : ""}`,
  ppeCitationMessages: (accountId: string, conversationId: string) =>
    req<{ ok: true; messages: PpeChatMessageDto[] }>(
      `/api/accounts/${accountId}/ppe/citation/conversations/${encodeURIComponent(conversationId)}/messages`,
    ),
  ppeCitationDelete: (accountId: string, conversationId: string) =>
    req<{ ok: true }>(`/api/accounts/${accountId}/ppe/citation/conversations/${encodeURIComponent(conversationId)}`, {
      method: "DELETE",
    }),
  ppePresentationList: (accountId: string) =>
    req<{ ok: true; items: PpePresentationProjectDto[] }>(`/api/accounts/${accountId}/ppe/presentation/projects`),
  ppePresentationLimits: (accountId: string) =>
    req<{ ok: true; limits: PpePresentationLimitsDto | null }>(`/api/accounts/${accountId}/ppe/presentation/limits`),
  ppePresentationCreate: (accountId: string, title = "Untitled Presentation") =>
    req<{ ok: true; project: PpePresentationProjectDto }>(`/api/accounts/${accountId}/ppe/presentation/projects`, {
      method: "POST",
      body: JSON.stringify({ title }),
    }),
  ppePresentationDelete: (accountId: string, projectId: string) =>
    req<{ ok: true }>(`/api/accounts/${accountId}/ppe/presentation/projects/${encodeURIComponent(projectId)}`, {
      method: "DELETE",
    }),
  refreshAccount: (accountId: string) =>
    req<{ ok: true; cookieCount: number }>(`/api/accounts/${accountId}/refresh`, { method: "POST", body: "{}" }),
  refreshAll: () => req<{ results: { id: string; ok: boolean; error?: string; cookieCount?: number }[] }>("/api/accounts/refresh-all", { method: "POST", body: "{}" }),
  runs: (limit = 50) => req<RunDto[]>(`/api/runs?limit=${limit}`),
  accessLogs: (type: "auth" | "cookie", page: number, f: { ip?: string; event?: string; result?: string; q?: string } = {}) =>
    req<AccessLogPageDto>(
      `/api/access-logs?${new URLSearchParams({ type, page: String(page), ip: f.ip ?? "", event: f.event ?? "", result: f.result ?? "", q: f.q ?? "" })}`,
    ),
  cookiesUrl: (accountId: string) => `/api/accounts/${accountId}/cookies.json`,
  itemCookiesUrl: (accountId: string, itemId: string) => `/api/accounts/${accountId}/items/${encodeURIComponent(itemId)}/cookies.json`,
  appCookiesUrl: (accountId: string, appId: string, source: CatalogSource = "live") =>
    `/api/accounts/${encodeURIComponent(accountId)}/apps/${encodeURIComponent(appId)}/cookies.json${source === "backup" ? "?source=backup" : ""}`,
  appCredsExportUrl: (accountId: string, appId: string, format: "json" | "csv", source: CatalogSource = "live") =>
    `/api/accounts/${encodeURIComponent(accountId)}/apps/${encodeURIComponent(appId)}/creds-export?format=${format}${source === "backup" ? "&source=backup" : ""}`,
};

async function writeClipboard(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    if (!ok) throw new Error("Clipboard access was blocked by your browser.");
  }
}

/** Fetch Cookie-Editor JSON, format as indented JSON, and copy directly to clipboard with toast feedback. */
export async function copyCookiesJson(url: string, label: string): Promise<boolean> {
  try {
    const res = await fetch(url, { credentials: "include" });
    if (!res.ok) {
      if (res.status === 401) window.dispatchEvent(new Event("unauthorized"));
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error ?? `HTTP ${res.status}`);
    }
    const data = await res.json();
    await writeClipboard(JSON.stringify(data, null, 2));
    const count = Array.isArray(data) ? data.length : 0;
    toast.success("Cookies copied to clipboard", `${label} · ${plural(count, "cookie")} JSON ready to paste`);
    return true;
  } catch (e) {
    toast.error("Could not copy cookies", (e as Error).message);
    return false;
  }
}

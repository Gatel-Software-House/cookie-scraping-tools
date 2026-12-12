import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Check, ChevronLeft, ChevronRight, Copy, Download, ExternalLink, Eye, EyeOff, FileText, RefreshCw, Square, Upload } from "lucide-react";
import { api, copyCookiesJson, type AppDto, type BackupJobDto, type CatalogSource, type CredsDto, type DownloaderStatusDto, type FetchJobKind, type ItemDto, type ListAccountDto, type TurnitinItemDto, type TurnitinStatusDto } from "@/lib/api";
import { EmptyState, ResultCount, SearchField, SegmentedFilter, type FilterOption } from "@/components/filters";
import { Pagination } from "@/components/Pagination";
import { cn, plural } from "@/lib/utils";
import { AppIcon } from "@/components/AppIcon";
import { useIsAdmin } from "@/lib/me";
import { toast } from "@/lib/toast";

function timeAgo(ts: number | null) {
  if (!ts) return "never";
  const s = Math.floor(Date.now() / 1000) - ts;
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

const TARGET_LABEL: Record<string, string> = {
  cookies: "Cookie (Get available)",
  local: "Cookie (Get available)",
  autofill: "Account credentials (Get available)",
  list: "Account list (Get available)",
  link: "Direct link",
};

/** App "link" yang URL-nya halaman /manual-account/{service} (mis. Gemini AI, Vision+). */
const isManualAccountApp = (app: AppDto | null) =>
  !!app && app.targetType === "link" && !!app.url && /\/manual-account\//i.test(app.url);

/** Turnitin / Similarity Checker dijalankan via portal PPE (ppe.premiumportal.id), bukan kredensial/cookie. */
const isTurnitinApp = (app: AppDto | null) =>
  !!app && (/turnitin/i.test(app.name) || /\/turnitins?ai\b|\/turnitin\b/i.test(app.url ?? ""));

/**
 * App yang cookie-nya diambil per item. Selain "cookies", portal juga memakai
 * targetType "local" untuk app seperti Exclusive Disney+ Hotstar -- item-nya
 * tetap menjawab /extensions/get-cookies/{itemId} dengan cookie siap pakai.
 */
const isCookieApp = (app: AppDto | null) => !!app && (app.targetType === "cookies" || app.targetType === "local");

/**
 * App "link" yang halaman tujuannya /downloader/{service} (Creative-Fabrica,
 * Pngtree, Slidesdocs, Envato-Elements, ...). Bukan cookie/kredensial: pengguna
 * mengirim tautan aset, provider memprosesnya, hasilnya tautan unduhan.
 */
const isDownloaderApp = (app: AppDto | null) =>
  !!app && app.targetType === "link" && !!app.url && /\/downloader\//i.test(app.url);

/**
 * App "link" yang punya item katalog ternyata juga menyimpan kredensial per
 * item lewat /items/creds/single/{itemId} (Gemini AI, Vision+, Dracindo,
 * Envato-Elements, IconScout, Magnific, Vecteezy, Komik Klasik).
 */
const isLinkCredsApp = (app: AppDto | null) => !!app && app.targetType === "link" && app.itemCount > 0 && !isTurnitinApp(app);

/** App yang kredensialnya diambil PER ITEM lewat /items/creds/single/{itemId}. */
const isPerItemCredsApp = (app: AppDto | null) =>
  !!app && (app.targetType === "autofill" || isLinkCredsApp(app));

/** App yang akunnya diambil sekaligus lewat tombol "Get accounts". */
const isAccountListApp = (app: AppDto | null) => !!app && app.targetType === "list";

/** "autofill", "list", dan link-credential sama-sama menampilkan username/password. */
const showsCreds = (app: AppDto | null) => isPerItemCredsApp(app) || isAccountListApp(app);

const targetLabel = (app: AppDto) =>
  isTurnitinApp(app)
    ? "Similarity checker"
    : isPerItemCredsApp(app) && app.targetType === "link"
      ? "Account credentials (Get available)"
      : (TARGET_LABEL[app.targetType ?? ""] ?? app.targetType ?? "?");
/** Baris username/password untuk 1 item "autofill" -- disembunyikan sampai diklik. */
function CredsRow({ creds }: { creds: CredsDto }) {
  const [shown, setShown] = useState(false);
  async function copy(label: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copied`);
    } catch {
      toast.error("Could not copy", "The browser blocked clipboard access.");
    }
  }
  const field = (label: string, value: string | null, mask: boolean) =>
    value && (
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="w-16 shrink-0 text-xs text-muted-foreground">{label}</span>
        <span className="truncate font-mono text-xs">{mask && !shown ? "•".repeat(Math.min(value.length, 14)) : value}</span>
        <Button size="icon-sm" variant="ghost" className="size-6 shrink-0" title={`Copy ${label.toLowerCase()}`} onClick={() => void copy(label, value)}>
          <Copy className="size-3" />
        </Button>
      </div>
    );
  return (
    <div className="flex flex-col gap-1 rounded-lg bg-secondary px-2.5 py-2">
      {field("Username", creds.username, false)}
      <div className="flex items-center gap-1.5">
        {field("Password", creds.password, true)}
        {creds.password && (
          <Button size="icon-sm" variant="ghost" className="size-6 shrink-0" title={shown ? "Hide password" : "Show password"} onClick={() => setShown((v) => !v)}>
            {shown ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
          </Button>
        )}
      </div>
      {creds.url && (
        <a href={creds.url} target="_blank" rel="noreferrer" className="truncate text-xs text-brand underline-offset-2 hover:underline">
          {creds.url}
        </a>
      )}
    </div>
  );
}

const TURNITIN_MAX_BYTES = 20 * 1024 * 1024;

function TurnitinPanel({ accountId }: { accountId: string }) {
  const isAdmin = useIsAdmin();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<TurnitinStatusDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<"regular" | "advanced">("regular");
  const [includeQuotes, setIncludeQuotes] = useState(true);
  const [includeBibliography, setIncludeBibliography] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [activeCheck, setActiveCheck] = useState<{
    id: string;
    fileName: string;
    progress: number;
    status: string;
    plagiarismPercentage?: number;
    downloadUrl?: string | null;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const load = useCallback(async (targetPage: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.turnitinStatus(accountId, targetPage, 7);
      setStatus(res);
      const running = res.items.find((it) => it.status === "processing" || it.status === "queued");
      if (running) {
        setActiveCheck((prev) =>
          prev && prev.id === running.id ? prev : { id: running.id, fileName: running.fileName, progress: 0, status: running.status },
        );
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  useEffect(() => {
    setPage(1);
    setActiveCheck(null);
    void load(1);
  }, [accountId, load]);

  useEffect(() => {
    if (!activeCheck || activeCheck.status === "reviewed" || activeCheck.status === "success" || activeCheck.status === "failed") return;
    let cancelled = false;
    const poll = async () => {
      try {
        const p = await api.turnitinProgress(accountId, activeCheck.id, status?.engine);
        if (cancelled) return;
        if (p.status === "reviewed" || p.status === "success") {
          toast.success("Similarity check finished", `${p.plagiarismPercentage}% similarity`);
          setActiveCheck((cur) =>
            cur && cur.id === p.id
              ? { ...cur, status: p.status, progress: 100, plagiarismPercentage: p.plagiarismPercentage, downloadUrl: p.downloadUrl }
              : null,
          );
          void load(page);
          return;
        }
        if (p.status === "failed") {
          toast.error("Similarity check failed", "Could not process document");
          setActiveCheck((cur) => (cur && cur.id === p.id ? { ...cur, status: "failed", progress: 0 } : null));
          void load(page);
          return;
        }
        setActiveCheck((cur) => (cur && cur.id === p.id ? { ...cur, progress: p.progress, status: p.status } : cur));
      } catch {
        // abaikan gangguan polling sementara, timer berikutnya akan mencoba lagi
      }
    };
    const timer = window.setInterval(() => void poll(), 2500);
    void poll();
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [accountId, activeCheck?.id, activeCheck?.status, load, page, status?.engine]);

  const engine = status?.engine ?? "ppe";
  const acceptExts = engine === "turnitinsai" ? ".pdf,.doc,.docx,.ppt,.pptx" : ".pdf,.docx";

  function pickFile(f: File | undefined) {
    if (!f) return;
    const lower = f.name.toLowerCase();
    const allowed = engine === "turnitinsai" ? [".pdf", ".doc", ".docx", ".ppt", ".pptx"] : [".pdf", ".docx"];
    if (!allowed.some((ext) => lower.endsWith(ext))) {
      toast.error("Unsupported file format", `Use ${allowed.join(", ")}`);
      return;
    }
    if (f.size === 0 || f.size > TURNITIN_MAX_BYTES) {
      toast.error("Invalid file size", "Maximum file size is 20 MB");
      return;
    }
    setFile(f);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!file || submitting) return;
    const cost = mode === "advanced" ? 2 : 1;
    if (status && status.points < cost) {
      toast.error("Insufficient points", `Need ${plural(cost, "point")}, ${status.points} remaining`);
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.turnitinSubmit(accountId, file, { mode, includeQuotes, includeBibliography, engine });
      toast.success("Document submitted", file.name);
      if (res.id) setActiveCheck({ id: res.id, fileName: file.name, progress: 0, status: "processing" });
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      await load(1);
      setPage(1);
    } catch (err) {
      toast.error("Submission failed", (err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  const items: TurnitinItemDto[] = status?.items ?? [];
  const totalPages = status?.pagination.totalPages ?? 1;
  const portalUrl =
    engine === "turnitinsai"
      ? "https://premiumportal.id/turnitinsai"
      : "https://ppe.premiumportal.id/dashboard/similarity-checker";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-secondary/40 px-3.5 py-2.5">
        <div className="flex items-center gap-2 text-sm">
          <span className="font-medium">Monthly quota:</span>
          {status ? (
            <>
              <Badge variant={status.points > 0 ? "success" : "secondary"}>{plural(status.points, "point")}</Badge>
              <Badge variant="outline">{engine === "turnitinsai" ? "Turnitins.ai" : "PPE"}</Badge>
            </>
          ) : (
            <Skeleton className="h-5 w-16" />
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="ghost" onClick={() => window.open(portalUrl, "_blank")}>
            <ExternalLink className="size-3.5" />
            {engine === "turnitinsai" ? "Open Turnitins.ai" : "Open PPE"}
          </Button>
          <Button size="sm" variant="outline" disabled={loading} onClick={() => void load(page)}>
            <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {error && (
        <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
        </p>
      )}

      {activeCheck && (
        <div className="flex flex-col gap-2 rounded-xl border border-primary/40 bg-primary/5 p-3">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="truncate font-medium">
              {activeCheck.status === "reviewed" || activeCheck.status === "success"
                ? `${activeCheck.fileName}: ${activeCheck.plagiarismPercentage ?? 0}% similarity`
                : activeCheck.status === "failed"
                  ? `${activeCheck.fileName}: check failed`
                  : `Processing ${activeCheck.fileName}`}
            </span>
            <span className="tabular-nums text-muted-foreground">{activeCheck.progress}%</span>
          </div>
          {activeCheck.status === "reviewed" || activeCheck.status === "success" ? (
            <div className="flex items-center gap-2">
              {activeCheck.downloadUrl && (
                <Button size="sm" variant="outline" onClick={() => window.open(activeCheck.downloadUrl!, "_blank")}>
                  <Download className="size-3.5" />
                  Download report
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => setActiveCheck(null)}>
                Dismiss
              </Button>
            </div>
          ) : activeCheck.status === "failed" ? (
            <Button size="sm" variant="ghost" className="w-fit" onClick={() => setActiveCheck(null)}>
              Dismiss
            </Button>
          ) : (
            <Progress value={activeCheck.progress} />
          )}
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-3 rounded-xl border border-border p-3.5">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setMode("regular")}
            className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors ${mode === "regular" ? "border-primary bg-primary/10 font-medium" : "border-border hover:bg-accent"}`}
          >
            <div>Regular (1 point)</div>
            <div className="text-[11px] text-muted-foreground">Up to 5,000 words</div>
          </button>
          <button
            type="button"
            onClick={() => setMode("advanced")}
            className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors ${mode === "advanced" ? "border-primary bg-primary/10 font-medium" : "border-border hover:bg-accent"}`}
          >
            <div>Advanced (2 points)</div>
            <div className="text-[11px] text-muted-foreground">Up to 10,000 words</div>
          </button>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <label className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-xs">
            <span>Include quotes</span>
            <Switch checked={includeQuotes} onCheckedChange={setIncludeQuotes} />
          </label>
          <label className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-xs">
            <span>Include bibliography</span>
            <Switch checked={includeBibliography} onCheckedChange={setIncludeBibliography} />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-border px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2 text-xs">
            <FileText className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{file ? `${file.name} (${(file.size / 1024).toFixed(0)} KB)` : `Select ${acceptExts.replaceAll(",", ", ")} (max 20 MB)`}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept={acceptExts}
              className="hidden"
              onChange={(e) => pickFile(e.target.files?.[0])}
            />
            <Button type="button" size="sm" variant="outline" onClick={() => fileInputRef.current?.click()}>
              <Upload className="size-3.5" />
              Choose file
            </Button>
            <Button type="submit" size="sm" disabled={!file || submitting}>
              {submitting ? "Uploading…" : `Check (${mode === "advanced" ? 2 : 1} pt)`}
            </Button>
          </div>
        </div>
      </form>

      {isAdmin ? (
        <div className="flex flex-col gap-2">
          <div className="text-xs font-medium text-muted-foreground">Recent checks (Admin)</div>
          {loading && !status ? (
            <>
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </>
          ) : items.length === 0 ? (
            <p className="text-xs text-muted-foreground">No similarity checks yet.</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {items.map((it) => (
                <li key={it.id} className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{it.fileName}</div>
                    <div className="text-muted-foreground">
                      {it.createdAt ? new Date(it.createdAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "-"}
                      {", "}
                      {it.status === "reviewed" ? `${it.plagiarismPercentage}% similarity` : it.status}
                    </div>
                  </div>
                  {it.status === "reviewed" && it.downloadUrl ? (
                    <Button size="sm" variant="outline" onClick={() => window.open(it.downloadUrl!, "_blank")}>
                      <Download className="size-3.5" />
                      Report
                    </Button>
                  ) : (
                    <Badge variant={it.status === "failed" ? "destructive" : "secondary"}>{it.status}</Badge>
                  )}
                </li>
              ))}
            </ul>
          )}
          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground">
              <Button size="sm" variant="outline" disabled={page <= 1 || loading} onClick={() => { const next = page - 1; setPage(next); void load(next); }}>
                <ChevronLeft className="size-3.5" /> Previous
              </Button>
              <span>Page {page} of {totalPages}</span>
              <Button size="sm" variant="outline" disabled={page >= totalPages || loading} onClick={() => { const next = page + 1; setPage(next); void load(next); }}>
                Next <ChevronRight className="size-3.5" />
              </Button>
            </div>
          )}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Upload history and CDN files are restricted to admins.</p>
      )}
    </div>
  );
}

/** Kirim tautan aset ke portal /downloader/{service}; hasil muncul di riwayat sebagai tautan unduhan. */
function DownloaderPanel({ accountId, app }: { accountId: string; app: AppDto }) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<DownloaderStatusDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [assetUrl, setAssetUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(
    async (targetPage: number, silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await api.downloaderStatus(accountId, app.appId, targetPage, 10);
        setStatus(res);
        setError(null);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [accountId, app.appId],
  );

  useEffect(() => {
    setPage(1);
    setStatus(null);
    setAssetUrl("");
    void load(1);
  }, [load]);

  const pending = !!status?.history.some((h) => (h.status ?? "").toLowerCase() === "processing");
  useEffect(() => {
    if (!pending) return;
    const timer = window.setInterval(() => void load(page, true), 12_000);
    return () => window.clearInterval(timer);
  }, [pending, page, load]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const url = assetUrl.trim();
    if (!url || submitting) return;
    const prefix = status?.service.url ?? "";
    if (prefix && !url.includes(prefix)) {
      toast.error("Link not from this service", `The asset link must contain ${prefix}`);
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.downloaderSubmit(accountId, app.appId, url);
      toast.success("Download request submitted", res.message);
      setAssetUrl("");
      setPage(1);
      await load(1);
    } catch (err) {
      toast.error("Could not submit download request", (err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  const quota = status?.quota;
  const exhausted = !!quota && quota.limit != null && quota.limit > 0 && quota.used >= quota.limit;
  const unavailable = !!quota && !quota.available;
  const totalPages = status?.pagination.totalPages ?? 1;
  const history = status?.history ?? [];

  const renderStatus = (row: DownloaderStatusDto["history"][number]) => {
    const s = (row.status ?? "").toLowerCase();
    if (s === "processing") return <Badge variant="secondary">Processing</Badge>;
    if (s === "url not valid") return <Badge variant="destructive">URL not valid</Badge>;
    if (s.startsWith("done")) {
      return row.downloadUrl ? (
        <Button size="sm" variant="outline" onClick={() => window.open(row.downloadUrl!, "_blank")}>
          <Download className="size-3.5" />
          Download
        </Button>
      ) : (
        <Badge variant="success">Done</Badge>
      );
    }
    return <Badge variant="destructive">{row.status || "Error"}</Badge>;
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-secondary/40 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">Daily downloads:</span>
          {quota ? (
            <>
              <Badge variant={exhausted || unavailable ? "destructive" : "success"}>
                {quota.used}/{quota.limit ?? "?"}
              </Badge>
              <Badge variant="outline" className="capitalize">
                {status?.service.status ?? "unknown"}
              </Badge>
            </>
          ) : (
            <Skeleton className="h-5 w-16" />
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {status?.service.url && (
            <Button size="sm" variant="ghost" onClick={() => window.open(status.service.url!, "_blank")}>
              <ExternalLink className="size-3.5" />
              Open {app.name}
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={loading} onClick={() => void load(page)}>
            <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {error && (
        <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</p>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-2 rounded-xl border border-border p-3.5">
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            value={assetUrl}
            onChange={(e) => setAssetUrl(e.target.value)}
            placeholder={status?.service.url ? `Paste an asset link from ${status.service.url}` : "Paste an asset link"}
            className="flex-1"
            disabled={submitting || unavailable}
          />
          <Button type="submit" disabled={submitting || !assetUrl.trim() || unavailable}>
            {submitting ? "Submitting…" : "Request download"}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {unavailable
            ? "This service is outside its available hours (06.00–24.00 WIB) right now."
            : `The provider processes each request; the finished file appears in the history below${
                status?.service.url ? ` (link must come from ${status.service.url})` : ""
              }.`}
        </p>
      </form>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>Download history</span>
          <span>
            {status ? `${status.pagination.total} request(s)` : ""}
          </span>
        </div>
        {loading && !status ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : history.length === 0 ? (
          <EmptyState title="No download requests yet" hint="Paste an asset link above and submit it; results appear here." />
        ) : (
          <ul className="flex flex-col divide-y divide-border/60">
            {history.map((row, i) => (
              <li key={row.id ?? `${row.requestUrl}-${i}`} className="flex flex-col gap-1.5 py-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-xs text-muted-foreground">
                      {row.createdAt ? new Date(row.createdAt).toLocaleString() : "just now"}
                    </div>
                    <div className="truncate text-sm" title={row.requestUrl ?? undefined}>
                      {row.requestUrl ?? "(no link)"}
                    </div>
                  </div>
                  <div className="shrink-0">{renderStatus(row)}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
        {totalPages > 1 && (
          <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground">
            <Button
              size="sm"
              variant="outline"
              disabled={page <= 1 || loading}
              onClick={() => {
                const next = page - 1;
                setPage(next);
                void load(next);
              }}
            >
              <ChevronLeft className="size-3.5" /> Previous
            </Button>
            <span>
              Page {page} of {totalPages}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={page >= totalPages || loading}
              onClick={() => {
                const next = page + 1;
                setPage(next);
                void load(next);
              }}
            >
              Next <ChevronRight className="size-3.5" />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

type AppKind = "all" | "cookies" | "creds" | "downloader" | "link" | "turnitin" | "backup";
type ItemState = "all" | "fetched" | "never" | "error";
type AppSort = "name" | "items";

const kindOf = (app: AppDto): Exclude<AppKind, "all" | "backup"> =>
  isTurnitinApp(app)
    ? "turnitin"
    : isDownloaderApp(app)
      ? "downloader"
      : isCookieApp(app)
        ? "cookies"
        : showsCreds(app)
          ? "creds"
          : "link";

const KIND_LABEL: Record<Exclude<AppKind, "all" | "backup">, string> = {
  cookies: "Cookies",
  creds: "Login details",
  downloader: "Downloader",
  link: "Links only",
  turnitin: "Similarity check",
};

const ITEMS_PAGE = 20;
/** Catatan portal kadang cuma "-" atau HTML kosong; itu tidak perlu ditampilkan. */
const hasNote = (html: string | null) => !!html && html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim().replace(/^[-–—.\s]+$/, "") !== "";
/** Nilai penanda "semua kategori" -- bukan "all", karena katalog portal punya kategori bernama "all". */
const ALL_CATEGORIES = "__all__";

/** Katalog app + item/slot 1 akun -- cari, filter, pilih app, pilih item, Get cookie, download. */
export function AppsExplorer({
  accountId,
  initialAppId,
  initialAppSource,
  onInitialAppConsumed,
}: {
  accountId: string;
  initialAppId?: string | null;
  initialAppSource?: CatalogSource;
  onInitialAppConsumed?: () => void;
}) {
  const isAdmin = useIsAdmin();
  const [apps, setApps] = useState<AppDto[] | null>(null);
  const [backupApps, setBackupApps] = useState<AppDto[] | null>(null);
  const [selectedApp, setSelectedApp] = useState<AppDto | null>(null);
  const [selectedSource, setSelectedSource] = useState<CatalogSource>("live");
  const [items, setItems] = useState<ItemDto[] | null>(null);
  const [appSearch, setAppSearch] = useState("");
  const [appKind, setAppKind] = useState<AppKind>("all");
  const [category, setCategory] = useState(ALL_CATEGORIES);
  const [appSort, setAppSort] = useState<AppSort>("name");
  const [itemSearch, setItemSearch] = useState("");
  const [itemState, setItemState] = useState<ItemState>("all");
  const [itemPage, setItemPage] = useState(1);
  const [busyItem, setBusyItem] = useState<string | null>(null);
  const [copyingItem, setCopyingItem] = useState<string | null>(null);
  const [copiedItem, setCopiedItem] = useState<string | null>(null);
  const [busyApp, setBusyApp] = useState(false);
  const [creds, setCreds] = useState<Record<string, CredsDto>>({});
  const [hasFetchedList, setHasFetchedList] = useState(false);
  const [fetchJob, setFetchJob] = useState<BackupJobDto | null>(null);
  const [serverDelaySec, setServerDelaySec] = useState(30);
  const [delayBounds, setDelayBounds] = useState({ min: 0, max: 900 });
  const [delayInput, setDelayInput] = useState("30");
  const delayEditedRef = useRef(false);
  const [jobBusy, setJobBusy] = useState(false);
  const [clockTick, setClockTick] = useState(() => Math.floor(Date.now() / 1000));
  const lastJobRef = useRef<{ id: string; status: string; completed: number } | null>(null);

  useEffect(() => {
    setApps(null);
    setBackupApps(null);
    setSelectedApp(null);
    setSelectedSource("live");
    void Promise.all([api.apps(accountId, "live"), api.apps(accountId, "backup")]).then(([live, backup]) => {
      setApps(live);
      setBackupApps(backup);
    });
  }, [accountId]);

  useEffect(() => {
    if (!initialAppId) return;
    const src: CatalogSource = initialAppSource ?? "live";
    const pool = src === "backup" ? backupApps : apps;
    if (!pool) return;
    const match = pool.find((a) => a.appId === initialAppId) ?? backupApps?.find((a) => a.appId === initialAppId) ?? null;
    if (match) {
      setSelectedSource(src === "backup" || !apps?.some((a) => a.appId === initialAppId) ? "backup" : "live");
      if (src === "backup") setAppKind("backup");
      setSelectedApp(match);
    }
    onInitialAppConsumed?.();
  }, [initialAppId, initialAppSource, apps, backupApps, onInitialAppConsumed]);

  useEffect(() => {
    setItems(null);
    setCreds({});
    setHasFetchedList(false);
    setItemSearch("");
    setItemState("all");
    setItemPage(1);
    if (selectedApp) void api.items(accountId, selectedApp.appId, selectedSource).then(setItems);
  }, [accountId, selectedApp, selectedSource]);

  useEffect(() => setItemPage(1), [itemSearch, itemState]);

  const reloadItems = useCallback(async () => {
    if (!selectedApp) return;
    setItems(await api.items(accountId, selectedApp.appId, selectedSource));
  }, [accountId, selectedApp, selectedSource]);

  async function handleGet(itemId: string) {
    setBusyItem(itemId);
    try {
      const { cookieCount } = await api.fetchItemCookies(accountId, itemId);
      toast.success("Cookies fetched", plural(cookieCount, "cookie"));
      await reloadItems();
    } catch (e) {
      toast.error("Could not fetch cookies", (e as Error).message);
    } finally {
      setBusyItem(null);
    }
  }

  async function handleCopyItem(item: ItemDto) {
    setCopyingItem(item.itemId);
    try {
      const ok = await copyCookiesJson(api.itemCookiesUrl(accountId, item.itemId), item.itemName ?? item.itemId);
      if (ok) {
        setCopiedItem(item.itemId);
        window.setTimeout(() => setCopiedItem((cur) => (cur === item.itemId ? null : cur)), 2000);
      }
    } finally {
      setCopyingItem(null);
    }
  }

  /** "Get"/"Refresh" -- selalu ambil ulang dari provider dan langsung tampilkan hasilnya. */
  async function handleGetCreds(itemId: string) {
    setBusyItem(itemId);
    try {
      const res = await api.fetchItemCreds(accountId, itemId);
      setCreds((c) => ({ ...c, [itemId]: res }));
      toast.success("Login details fetched");
      await reloadItems();
    } catch (e) {
      toast.error("Could not fetch login details", (e as Error).message);
    } finally {
      setBusyItem(null);
    }
  }

  /** "View" -- tampilkan kredensial yang sudah tersimpan, tanpa memanggil provider lagi. */
  async function handleViewCreds(itemId: string) {
    setBusyItem(itemId);
    try {
      setCreds((c) => ({ ...c, [itemId]: null as unknown as CredsDto }));
      const res = await api.itemCreds(accountId, itemId);
      setCreds((c) => ({ ...c, [itemId]: res }));
    } catch (e) {
      toast.error("Could not load login details", (e as Error).message);
      setCreds((c) => {
        const { [itemId]: _drop, ...rest } = c;
        return rest;
      });
    } finally {
      setBusyItem(null);
    }
  }

  /**
   * App bertipe "list" -- 1 klik mengambil SEMUA akun yang tersedia untuk app
   * ini sekaligus (bukan per item, beda dari autofill), lalu langsung
   * ditampilkan di bawah tiap item yang sesuai.
   */
  async function handleGetListAccounts() {
    if (!selectedApp) return;
    setBusyApp(true);
    try {
      const res = await api.fetchListAccounts(accountId, selectedApp.appId);
      setCreds((c) => {
        const next = { ...c };
        for (const a of res.accounts as ListAccountDto[]) next[a.itemId] = a;
        return next;
      });
      setHasFetchedList(true);
      toast.success("Accounts fetched", plural(res.accounts.length, "account"));
      await reloadItems();
    } catch (e) {
      toast.error("Could not fetch accounts", (e as Error).message);
    } finally {
      setBusyApp(false);
    }
  }

  const activeSource: CatalogSource = appKind === "backup" ? "backup" : "live";
  const sourceApps = activeSource === "backup" ? backupApps : apps;

  const cookieApps = useMemo(
    () => (sourceApps ?? []).filter((a) => isCookieApp(a) && a.itemCount > 0),
    [sourceApps],
  );

  const jobRunning = fetchJob?.status === "running";
  const jobForThisAccount = !!fetchJob && (!fetchJob.scopeAccountId || fetchJob.scopeAccountId === accountId);
  const thisRunning = jobRunning && jobForThisAccount;
  const otherRunning = jobRunning && !jobForThisAccount;

  const syncFetchJob = useCallback(async () => {
    try {
      const res = await api.fetchJob(accountId);
      setServerDelaySec(res.delaySec);
      setDelayBounds({ min: res.minDelaySec, max: res.maxDelaySec });
      if (!delayEditedRef.current) setDelayInput(String(res.delaySec));
      setFetchJob(res.job);
      const prev = lastJobRef.current;
      const cur = res.job;
      if (cur) {
        const sameJob = prev?.id === cur.id;
        if (sameJob && cur.completed !== prev.completed) {
          void reloadItems();
        }
        if (sameJob && prev.status === "running" && cur.status !== "running") {
          void reloadItems();
          const parts = [`${cur.fetched} fetched`];
          if (cur.existing > 0) parts.push(`${cur.existing} existing`);
          if (cur.capped > 0) parts.push(`${cur.capped} capped`);
          if (cur.failed > 0) parts.push(`${cur.failed} failed`);
          const summary = parts.join(", ");
          const firstFailure = cur.results.find((r) => r.outcome === "error");
          const errDetail = firstFailure?.error ? `${summary} · ${firstFailure.itemName}: ${firstFailure.error}` : summary;
          if (cur.status === "cancelled") {
            toast.error("Fetch stopped", summary);
          } else if (cur.error || cur.failed > 0) {
            toast.error(cur.error ?? "Fetch finished with errors", errDetail);
          } else {
            toast.success(cur.refresh ? "Refresh complete" : "Fetch complete", plural(cur.fetched, "item"));
          }
        }
        lastJobRef.current = { id: cur.id, status: cur.status, completed: cur.completed };
      } else {
        lastJobRef.current = null;
      }
    } catch {
      // Ignore transient poll errors; next tick retries.
    }
  }, [accountId, reloadItems]);

  useEffect(() => {
    void syncFetchJob();
  }, [syncFetchJob]);

  useEffect(() => {
    if (!jobRunning) return;
    const poll = window.setInterval(() => void syncFetchJob(), 2000);
    const sec = window.setInterval(() => setClockTick(Math.floor(Date.now() / 1000)), 1000);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(sec);
    };
  }, [jobRunning, syncFetchJob]);

  const activeDelaySec = (() => {
    const n = Math.floor(Number(delayInput));
    if (delayInput.trim() === "" || !Number.isFinite(n)) return null;
    if (n < delayBounds.min || n > delayBounds.max) return null;
    return n;
  })();

  async function toggleServerFetchJob(opts: { appId?: string; source: CatalogSource; kind: FetchJobKind; refresh?: boolean }) {
    if (thisRunning) {
      setJobBusy(true);
      try {
        await api.cancelFetchJob(accountId);
        await syncFetchJob();
      } catch (e) {
        toast.error("Could not stop fetch job", (e as Error).message);
      } finally {
        setJobBusy(false);
      }
      return;
    }
    if (activeDelaySec === null) {
      toast.error("Invalid delay", `Enter a delay between ${delayBounds.min} and ${delayBounds.max} seconds.`);
      return;
    }
    setJobBusy(true);
    try {
      if (isAdmin && activeDelaySec !== serverDelaySec) {
        await api.setWorkerSettings({ fetchDelaySec: activeDelaySec }).then(() => setServerDelaySec(activeDelaySec)).catch(() => {});
      }
      const { job } = await api.startFetchJob(accountId, { ...opts, delaySec: activeDelaySec });
      delayEditedRef.current = false;
      lastJobRef.current = { id: job.id, status: job.status, completed: job.completed };
      setFetchJob(job);
      toast.success(
        opts.refresh ? "Background refresh started" : "Background fetch started",
        `${job.totalItems} item(s) · ${job.delaySec}s worker delay`,
      );
    } catch (e) {
      toast.error("Could not start fetch job", (e as Error).message);
    } finally {
      setJobBusy(false);
    }
  }

  const secondsLeft = thisRunning && fetchJob?.nextRunAt ? Math.max(0, fetchJob.nextRunAt - clockTick) : null;
  const thisAppJobRunning =
    thisRunning && (!fetchJob?.scopeAppId || (selectedApp != null && fetchJob.scopeAppId === selectedApp.appId));
  const jobPercent = fetchJob && fetchJob.totalItems ? Math.round((fetchJob.completed / fetchJob.totalItems) * 100) : 0;

  // ---- daftar app ----
  const categories = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of sourceApps ?? []) if (a.category) m.set(a.category, (m.get(a.category) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [sourceApps]);

  const filterBySearchAndCategory = useCallback(
    (list: AppDto[] | null) => {
      const q = appSearch.trim().toLowerCase();
      return (list ?? []).filter(
        (a) => (category === ALL_CATEGORIES || a.category === category) && (!q || a.name.toLowerCase().includes(q) || (a.category ?? "").toLowerCase().includes(q)),
      );
    },
    [appSearch, category],
  );

  const liveBase = useMemo(() => filterBySearchAndCategory(apps), [filterBySearchAndCategory, apps]);
  const backupBase = useMemo(() => filterBySearchAndCategory(backupApps), [filterBySearchAndCategory, backupApps]);
  const appBase = appKind === "backup" ? backupBase : liveBase;

  const filteredApps = useMemo(() => {
    const list = appKind === "backup" ? appBase : appBase.filter((a) => appKind === "all" || kindOf(a) === appKind);
    return [...list].sort(appSort === "items" ? (a, b) => b.itemCount - a.itemCount || a.name.localeCompare(b.name) : (a, b) => a.name.localeCompare(b.name));
  }, [appBase, appKind, appSort]);

  const countKind = (k: AppKind) => (k === "backup" ? backupBase.length : liveBase.filter((a) => k === "all" || kindOf(a) === k).length);
  const appFiltering = !!appSearch || appKind !== "all" || category !== ALL_CATEGORIES;
  const resetApps = () => {
    setAppSearch("");
    setAppKind("all");
    setCategory(ALL_CATEGORIES);
  };

  // ---- daftar item ----
  const credsMode = showsCreds(selectedApp);
  const stateOf = (it: ItemDto): Exclude<ItemState, "all"> => {
    const err = credsMode ? it.lastCredsError : it.lastError;
    const fetched = credsMode ? it.lastCredsFetchedAt != null : it.lastCookieCount != null;
    return err ? "error" : fetched ? "fetched" : "never";
  };
  const itemBase = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    return (items ?? [])
      .filter((it) => !q || (it.itemName ?? it.itemId).toLowerCase().includes(q))
      .sort((a, b) => (a.itemName ?? a.itemId).localeCompare(b.itemName ?? b.itemId, undefined, { numeric: true, sensitivity: "base" }));
  }, [items, itemSearch]);
  const filteredItems = itemBase.filter((it) => itemState === "all" || stateOf(it) === itemState);
  const countState = (s: ItemState) => itemBase.filter((it) => s === "all" || stateOf(it) === s).length;
  const itemPageNow = Math.min(itemPage, Math.max(1, Math.ceil(filteredItems.length / ITEMS_PAGE)));
  const pagedItems = filteredItems.slice((itemPageNow - 1) * ITEMS_PAGE, itemPageNow * ITEMS_PAGE);

  const delayLabelSec = activeDelaySec ?? serverDelaySec;

  const renderDelayControl = (disabled: boolean) => (
    <label
      className="flex items-center gap-1.5 text-xs text-muted-foreground"
      title={`Delay between requests (${delayBounds.min}–${delayBounds.max}s)`}
    >
      <span>Delay</span>
      <Input
        type="number"
        min={delayBounds.min}
        max={delayBounds.max}
        step={1}
        disabled={disabled}
        aria-label="Fetch delay in seconds"
        className="h-8 w-16 px-2 text-xs tabular-nums"
        value={delayInput}
        onChange={(e) => {
          delayEditedRef.current = true;
          setDelayInput(e.target.value);
        }}
      />
      <span>s</span>
    </label>
  );

  const renderAppJobButtons = (kind: FetchJobKind) => {
    if (!selectedApp || !items || items.length === 0) return null;
    const isThisKindRunning = thisAppJobRunning && fetchJob?.kind === kind;
    const otherJobActive = jobBusy || otherRunning || (thisRunning && !isThisKindRunning);
    if (isThisKindRunning && fetchJob) {
      return (
        <Button
          size="sm"
          variant="destructive"
          disabled={jobBusy}
          onClick={() => void toggleServerFetchJob({ appId: selectedApp.appId, source: selectedSource, kind })}
          title="Stop background fetch job"
        >
          <Square className="size-3.5" />
          {`Stop (${fetchJob.completed}/${fetchJob.totalItems}${secondsLeft ? ` · ${secondsLeft}s` : ""})`}
        </Button>
      );
    }
    const unfetchedCount = items.filter((it) => (kind === "creds" ? !it.hasCreds : it.lastCookieCount == null)).length;
    const fetchedCount = items.length - unfetchedCount;
    const noun = kind === "creds" ? "credentials" : "cookie slots";
    return (
      <>
        {renderDelayControl(otherJobActive)}
        {unfetchedCount > 0 && (
          <Button
            size="sm"
            variant={fetchedCount > 0 ? "outline" : "secondary"}
            disabled={otherJobActive}
            onClick={() => void toggleServerFetchJob({ appId: selectedApp.appId, source: selectedSource, kind, refresh: false })}
            title={`Fetch unfetched ${noun} in background (${delayLabelSec}s worker delay)`}
          >
            <RefreshCw className="size-3.5" />
            {fetchedCount > 0 ? `Fetch missing (${unfetchedCount})` : `Fetch all (${delayLabelSec}s)`}
          </Button>
        )}
        {fetchedCount > 0 && (
          <Button
            size="sm"
            variant="secondary"
            disabled={otherJobActive}
            onClick={() => void toggleServerFetchJob({ appId: selectedApp.appId, source: selectedSource, kind, refresh: true })}
            title={`Refresh all ${noun} in background (${delayLabelSec}s worker delay)`}
          >
            <RefreshCw className="size-3.5" />
            {`Refresh all (${delayLabelSec}s)`}
          </Button>
        )}
      </>
    );
  };

  if (selectedApp) {
    const turnitin = isTurnitinApp(selectedApp);
    return (
      <Card>
        <CardHeader className="grid-cols-[minmax(0,1fr)] gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="ghost" onClick={() => setSelectedApp(null)} className="-ml-2">
              <ChevronLeft className="size-4" /> All apps
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <AppIcon url={selectedApp.url} logo={selectedApp.logo} name={selectedApp.name} className="size-10" />
            <div className="min-w-0 flex-1">
              <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
                {selectedApp.name}
                {selectedApp.hiddenInLive && <Badge variant="secondary">Hidden on portal</Badge>}
                {selectedApp.url && (
                  <a
                    href={selectedApp.url}
                    target="_blank"
                    rel="noreferrer"
                    title={`Open ${selectedApp.name}'s website`}
                    className="rounded-full p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    <ExternalLink className="size-3.5" />
                  </a>
                )}
              </CardTitle>
              <CardDescription>
                {[selectedApp.category, KIND_LABEL[kindOf(selectedApp)], !turnitin && !isDownloaderApp(selectedApp) && plural(selectedApp.itemCount, "item")].filter(Boolean).join(", ")}
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isCookieApp(selectedApp) && (
                <>
                  {items?.some((it) => it.lastCookieCount != null) && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        window.open(api.appCookiesUrl(accountId, selectedApp.appId, selectedSource), "_blank");
                        toast.success("Download started", `${selectedApp.name} cookies`);
                      }}
                    >
                      <Download className="size-3.5" />
                      Download all
                    </Button>
                  )}
                  {renderAppJobButtons("cookies")}
                </>
              )}
              {showsCreds(selectedApp) && items?.some((it) => it.hasCreds) && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      window.open(api.appCredsExportUrl(accountId, selectedApp.appId, "json", selectedSource), "_blank");
                      toast.success("Export started", `${selectedApp.name} JSON`);
                    }}
                  >
                    <Download className="size-3.5" />
                    JSON
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      window.open(api.appCredsExportUrl(accountId, selectedApp.appId, "csv", selectedSource), "_blank");
                      toast.success("Export started", `${selectedApp.name} CSV`);
                    }}
                  >
                    <Download className="size-3.5" />
                    CSV
                  </Button>
                </>
              )}
              {isPerItemCredsApp(selectedApp) && renderAppJobButtons("creds")}
              {isAccountListApp(selectedApp) && (
                <Button variant="secondary" disabled={busyApp} onClick={() => void handleGetListAccounts()}>
                  <RefreshCw className={`size-4 ${busyApp ? "animate-spin" : ""}`} />
                  {hasFetchedList ? "Refresh accounts" : "Get accounts"}
                </Button>
              )}
            </div>
          </div>
          <CardDescription>
            {turnitin
              ? "Check a document for similarity. Each check uses this account's monthly points."
              : isDownloaderApp(selectedApp)
                ? "Paste an asset link and the portal downloads it for you. Each request uses this account's daily quota."
                : isAccountListApp(selectedApp)
                  ? "Get accounts fetches every login currently available for this app in one go."
                  : credsMode
                    ? "Get fetches the username and password for one slot. Each slot is fetched separately."
                    : "Get fetches fresh cookies for one item. Some apps have a daily limit set by the provider."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {turnitin ? (
            <TurnitinPanel accountId={accountId} />
          ) : (
            <>
              {isDownloaderApp(selectedApp) && <DownloaderPanel accountId={accountId} app={selectedApp} />}
              {(!isDownloaderApp(selectedApp) || (items?.length ?? 0) > 0) && (
                <>
              {thisAppJobRunning && fetchJob && (
                <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-muted/40 p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-foreground">
                      Worker running: {fetchJob.currentItemName ?? "Preparing…"}
                    </span>
                    <span className="text-muted-foreground">
                      {fetchJob.fetched} fetched · {fetchJob.failed} failed{secondsLeft ? ` · next in ${secondsLeft}s` : ""}
                    </span>
                  </div>
                  <Progress value={jobPercent} />
                </div>
              )}
              {hasNote(selectedApp.note) && (
                <div
                  className="rounded-lg bg-warning/60 px-3 py-2 text-xs text-warning-foreground [&_p]:m-0"
                  dangerouslySetInnerHTML={{ __html: selectedApp.note ?? "" }}
                />
              )}
              {!isCookieApp(selectedApp) && !credsMode && (
                <p className="rounded-lg bg-secondary px-3 py-2 text-xs text-muted-foreground">
                  This app only offers direct links, so there are no cookies to export. Use the link button on each item.
                </p>
              )}
              {(isAccountListApp(selectedApp) || isManualAccountApp(selectedApp)) && (
                <p className="rounded-lg bg-warning/60 px-3 py-2 text-xs text-warning-foreground">
                  The provider resets these logins weekly, and sometimes sooner. If one stops working, click{" "}
                  <strong>{isAccountListApp(selectedApp) ? "Refresh accounts" : "Refresh"}</strong> {isAccountListApp(selectedApp) ? "above" : "on that item"}.
                </p>
              )}

              {items && items.length > 0 && (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <SegmentedFilter<ItemState>
                    label="Item status"
                    value={itemState}
                    onChange={setItemState}
                    options={[
                      { value: "all", label: "All", count: countState("all") },
                      { value: "fetched", label: "Fetched", count: countState("fetched") },
                      { value: "never", label: "Not fetched", count: countState("never") },
                      { value: "error", label: "Errors", count: countState("error"), tone: "alert" },
                    ]}
                  />
                  {items.length > 5 && <SearchField value={itemSearch} onChange={setItemSearch} placeholder="Search items" className="sm:w-60" />}
                </div>
              )}

              {items === null ? (
                <div className="flex flex-col gap-2">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : items.length === 0 ? (
                <EmptyState title="This app has no items yet" hint="Ask an admin to refresh the account; the catalog updates after each sign-in." />
              ) : filteredItems.length === 0 ? (
                <EmptyState
                  title="No items match these filters"
                  action={
                    <button type="button" onClick={() => { setItemSearch(""); setItemState("all"); }} className="text-sm font-medium text-brand hover:underline">
                      Clear filters
                    </button>
                  }
                />
              ) : (
                <ul className="flex flex-col divide-y divide-border/60">
                  {pagedItems.map((item) => {
                    const st = stateOf(item);
                    const err = credsMode ? item.lastCredsError : item.lastError;
                    return (
                      <li key={item.itemId} className="flex flex-col gap-2 py-2.5">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex min-w-0 items-start gap-2.5">
                            <span
                              aria-hidden
                              className={cn(
                                "mt-1.5 size-2 shrink-0 rounded-full",
                                st === "error" ? "bg-destructive" : st === "fetched" ? "bg-brand" : "bg-muted-foreground/40",
                              )}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 truncate text-sm font-medium">
                                <span className="truncate">{item.itemName ?? item.itemId}</span>
                                {item.hiddenInLive && (
                                  <Badge variant="outline" className="shrink-0 px-1.5 py-0 text-[10px]">
                                    Hidden
                                  </Badge>
                                )}
                              </div>
                              <div className="text-xs text-muted-foreground">
                                {credsMode
                                  ? item.lastCredsFetchedAt != null
                                    ? `Fetched ${timeAgo(item.lastCredsFetchedAt)}`
                                    : "Not fetched yet"
                                  : item.lastCookieCount != null
                                    ? `${plural(item.lastCookieCount, "cookie")}, fetched ${timeAgo(item.lastFetchedAt)}`
                                    : "Not fetched yet"}
                              </div>
                              {err && <div className="mt-0.5 text-xs text-destructive">{err}</div>}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {(item.url ?? selectedApp.url) && (
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                title={`Open ${item.itemName ?? "item"}'s website`}
                                onClick={() => window.open(item.url ?? selectedApp.url ?? undefined, "_blank")}
                              >
                                <ExternalLink className="size-3.5" />
                              </Button>
                            )}
                            {isCookieApp(selectedApp) && (
                              <>
                                {item.lastCookieCount != null && (
                                  <>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      disabled={copyingItem === item.itemId}
                                      title="Copy Cookie-Editor JSON directly to clipboard"
                                      onClick={() => void handleCopyItem(item)}
                                    >
                                      {copiedItem === item.itemId ? <Check className="size-3.5 text-brand" /> : <Copy className="size-3.5" />}
                                      <span className="hidden sm:inline">{copiedItem === item.itemId ? "Copied" : "Copy JSON"}</span>
                                    </Button>
                                    {isAdmin && (
                                      <Button
                                        size="icon-sm"
                                        variant="ghost"
                                        title="Download cookie.json"
                                        aria-label={`Download cookie.json for ${item.itemName ?? item.itemId}`}
                                        onClick={() => {
                                          window.open(api.itemCookiesUrl(accountId, item.itemId), "_blank");
                                          toast.success("Download started", item.itemName ?? item.itemId);
                                        }}
                                      >
                                        <Download className="size-3.5" />
                                      </Button>
                                    )}
                                  </>
                                )}
                                <Button size="sm" variant="secondary" disabled={busyItem === item.itemId} onClick={() => void handleGet(item.itemId)}>
                                  <RefreshCw className={`size-3.5 ${busyItem === item.itemId ? "animate-spin" : ""}`} />
                                  {item.lastCookieCount != null ? "Refresh" : "Get"}
                                </Button>
                              </>
                            )}
                            {isPerItemCredsApp(selectedApp) && (
                              <>
                                {item.hasCreds && !creds[item.itemId] && (
                                  <Button size="sm" variant="outline" disabled={busyItem === item.itemId} onClick={() => void handleViewCreds(item.itemId)}>
                                    <Eye className="size-3.5" />
                                    View
                                  </Button>
                                )}
                                <Button size="sm" variant="secondary" disabled={busyItem === item.itemId} onClick={() => void handleGetCreds(item.itemId)}>
                                  <RefreshCw className={`size-3.5 ${busyItem === item.itemId ? "animate-spin" : ""}`} />
                                  {item.hasCreds ? "Refresh" : "Get"}
                                </Button>
                              </>
                            )}
                            {isAccountListApp(selectedApp) && item.hasCreds && !creds[item.itemId] && (
                              <Button size="sm" variant="outline" disabled={busyItem === item.itemId} onClick={() => void handleViewCreds(item.itemId)}>
                                <Eye className="size-3.5" />
                                View
                              </Button>
                            )}
                          </div>
                        </div>
                        {credsMode && creds[item.itemId] && <CredsRow creds={creds[item.itemId]!} />}
                      </li>
                    );
                  })}
                </ul>
              )}
              <Pagination page={itemPageNow} total={filteredItems.length} onChange={setItemPage} size={ITEMS_PAGE} noun="items" />
                </>
              )}
            </>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="grid-cols-[minmax(0,1fr)] gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>Apps</CardTitle>
            <CardDescription>The list updates after each sign-in. Pick an app to fetch its cookies or login details.</CardDescription>
          </div>
          {cookieApps.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {thisRunning && !fetchJob?.scopeAppId && fetchJob?.kind !== "creds" ? (
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={jobBusy}
                  onClick={() => void toggleServerFetchJob({ source: activeSource, kind: "cookies" })}
                  title="Stop background fetch job"
                >
                  <Square className="size-3.5" />
                  {`Stop (${fetchJob.completed}/${fetchJob.totalItems}${secondsLeft ? ` · ${secondsLeft}s` : ""})`}
                </Button>
              ) : (
                <>
                  {renderDelayControl(jobBusy || otherRunning || (thisRunning && !!fetchJob?.scopeAppId))}
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={jobBusy || otherRunning || (thisRunning && !!fetchJob?.scopeAppId)}
                    onClick={() => void toggleServerFetchJob({ source: activeSource, kind: "cookies", refresh: false })}
                    title={`Fetch unfetched cookies across all cookie apps in background (${delayLabelSec}s worker delay)`}
                  >
                    <RefreshCw className="size-3.5" />
                    {`Fetch missing (${delayLabelSec}s)`}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={jobBusy || otherRunning || (thisRunning && !!fetchJob?.scopeAppId)}
                    onClick={() => void toggleServerFetchJob({ source: activeSource, kind: "cookies", refresh: true })}
                    title={`Fetch missing and refresh all existing cookies across all cookie apps in background (${delayLabelSec}s worker delay)`}
                  >
                    <RefreshCw className="size-3.5" />
                    {`Refresh all cookies (${delayLabelSec}s)`}
                  </Button>
                </>
              )}
            </div>
          )}
        </div>
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_11rem_9.5rem]">
          <SearchField value={appSearch} onChange={setAppSearch} placeholder="Search apps, e.g. Netflix or ChatGPT" />
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger aria-label="Category">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_CATEGORIES}>All categories</SelectItem>
              {categories.map(([c, n]) => (
                <SelectItem key={c} value={c}>
                  <span className="capitalize">{c}</span> ({n})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={appSort} onValueChange={(v) => setAppSort(v as AppSort)}>
            <SelectTrigger aria-label="Sort apps">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="name">Name A–Z</SelectItem>
              <SelectItem value="items">Most items</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <SegmentedFilter<AppKind>
          label="What the app gives you"
          value={appKind}
          onChange={setAppKind}
          options={[
            { value: "all", label: "All", count: countKind("all") },
            { value: "cookies", label: KIND_LABEL.cookies, count: countKind("cookies") },
            { value: "creds", label: KIND_LABEL.creds, count: countKind("creds") },
            { value: "downloader", label: KIND_LABEL.downloader, count: countKind("downloader") },
            { value: "turnitin", label: KIND_LABEL.turnitin, count: countKind("turnitin") },
            { value: "link", label: KIND_LABEL.link, count: countKind("link") },
            { value: "backup", label: "Backup", count: countKind("backup") },
          ].filter((o) => o.value === "all" || o.count > 0) as FilterOption<AppKind>[]}
        />
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {thisRunning && fetchJob && (
          <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-muted/40 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-foreground">
                Worker: {fetchJob.currentAppName ? `${fetchJob.currentAppName} · ` : ""}{fetchJob.currentItemName ?? "Preparing…"}
              </span>
              <span className="text-muted-foreground">
                {fetchJob.completed}/{fetchJob.totalItems} · {fetchJob.fetched} fetched · {fetchJob.failed} failed
                {secondsLeft ? ` · next in ${secondsLeft}s` : ""}
              </span>
            </div>
            <Progress value={jobPercent} />
          </div>
        )}
        {sourceApps === null ? (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-16 w-full" />
            ))}
          </div>
        ) : sourceApps.length === 0 ? (
          <EmptyState title="No apps yet" hint="The app list loads after the account signs in once. Ask an admin to refresh this account." />
        ) : filteredApps.length === 0 ? (
          <EmptyState
            title="No apps match these filters"
            action={
              <button type="button" onClick={resetApps} className="text-sm font-medium text-brand hover:underline">
                Clear filters
              </button>
            }
          />
        ) : (
          <>
            {appFiltering && <ResultCount shown={filteredApps.length} total={(sourceApps ?? []).length} noun="apps" onReset={resetApps} />}
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {filteredApps.map((app) => {
                const k = kindOf(app);
                return (
                  <li key={app.appId}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSource(activeSource);
                        setSelectedApp(app);
                      }}
                      className="flex h-full w-full items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5 text-left outline-none transition-colors hover:border-brand/50 hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <AppIcon url={app.url} logo={app.logo} name={app.name} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 truncate text-sm font-medium">
                          <span className="truncate">{app.name}</span>
                          {app.hiddenInLive && (
                            <Badge variant="outline" className="shrink-0 px-1.5 py-0 text-[10px]">
                              Hidden
                            </Badge>
                          )}
                        </div>
                        <div className="truncate text-xs text-muted-foreground">
                          <span className={cn(k === "link" ? "" : "text-foreground/80")}>{KIND_LABEL[k]}</span>
                          {k === "downloader" ? ", paste link" : k !== "turnitin" && `, ${plural(app.itemCount, "item")}`}
                        </div>
                      </div>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  );
}

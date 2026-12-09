import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
import { ChevronLeft, ChevronRight, Copy, Download, ExternalLink, Eye, EyeOff, FileText, RefreshCw, Search, Upload } from "lucide-react";
import { api, type AppDto, type CredsDto, type ItemDto, type ListAccountDto, type TurnitinItemDto, type TurnitinStatusDto } from "@/lib/api";
import { plural } from "@/lib/utils";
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
                ? `${activeCheck.fileName} · ${activeCheck.plagiarismPercentage ?? 0}% similarity`
                : activeCheck.status === "failed"
                  ? `${activeCheck.fileName} · Failed`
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
                      {" · "}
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

/** Katalog app + item/slot 1 akun -- search, pilih app, pilih item, Get cookie, download. */
export function AppsExplorer({ accountId }: { accountId: string }) {
  const [apps, setApps] = useState<AppDto[] | null>(null);
  const [selectedApp, setSelectedApp] = useState<AppDto | null>(null);
  const [items, setItems] = useState<ItemDto[] | null>(null);
  const [appSearch, setAppSearch] = useState("");
  const [itemSearch, setItemSearch] = useState("");
  const [busyItem, setBusyItem] = useState<string | null>(null);
  const [busyApp, setBusyApp] = useState(false);
  const [creds, setCreds] = useState<Record<string, CredsDto>>({});
  const [hasFetchedList, setHasFetchedList] = useState(false);

  useEffect(() => {
    setApps(null);
    setSelectedApp(null);
    setAppSearch("");
    void api.apps(accountId).then(setApps);
  }, [accountId]);

  useEffect(() => {
    if (!selectedApp) {
      setItems(null);
      return;
    }
    setItems(null);
    setCreds({});
    setHasFetchedList(false);
    void api.items(accountId, selectedApp.appId).then(setItems);
  }, [accountId, selectedApp]);

  async function reloadItems() {
    if (!selectedApp) return;
    setItems(await api.items(accountId, selectedApp.appId));
  }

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

  /** "Get"/"Refresh" -- selalu ambil ulang dari provider dan langsung tampilkan hasilnya. */
  async function handleGetCreds(itemId: string) {
    setBusyItem(itemId);
    try {
      const res = await api.fetchItemCreds(accountId, itemId);
      setCreds((c) => ({ ...c, [itemId]: res }));
      toast.success("Credentials fetched");
      await reloadItems();
    } catch (e) {
      toast.error("Could not fetch credentials", (e as Error).message);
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
      toast.error("Could not load credentials", (e as Error).message);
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

  const filteredApps = useMemo(() => {
    if (!apps) return null;
    const q = appSearch.trim().toLowerCase();
    if (!q) return apps;
    return apps.filter((a) => a.name.toLowerCase().includes(q) || (a.category ?? "").toLowerCase().includes(q));
  }, [apps, appSearch]);

  const filteredItems = useMemo(() => {
    if (!items) return null;
    const q = itemSearch.trim().toLowerCase();
    if (!q) return items;
    return items.filter((it) => (it.itemName ?? it.itemId).toLowerCase().includes(q));
  }, [items, itemSearch]);

  return (
    <Card className="shadow-panel">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {selectedApp && (
            <button type="button" onClick={() => setSelectedApp(null)} className="rounded-full p-1 hover:bg-accent" aria-label="Back to app list">
              <ChevronLeft className="size-4" />
            </button>
          )}
          {selectedApp && <AppIcon url={selectedApp.url} className="size-6" />}
          {selectedApp ? selectedApp.name : "App list"}
          {selectedApp?.url && (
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
          {isAccountListApp(selectedApp) && (
            <Button size="sm" variant="secondary" className="ml-auto" disabled={busyApp} onClick={() => void handleGetListAccounts()}>
              <RefreshCw className={`size-3.5 ${busyApp ? "animate-spin" : ""}`} />
              {hasFetchedList ? "Refresh accounts" : "Get accounts"}
            </Button>
          )}
        </CardTitle>
        <CardDescription>
           {selectedApp
            ? isTurnitinApp(selectedApp)
              ? "Check document similarity via Premium Portal Extended (uses monthly quota on this account)."
              : isAccountListApp(selectedApp)
                ? "Click \"Get accounts\" to fetch every account currently available for this app (manual, once per click)."
                : isManualAccountApp(selectedApp)
                  ? "Click \"Get\" on any item to fetch that slot's username/password (manual, once per click -- every slot is fetched separately)."
                  : "Click \"Get\" to fetch this item's cookies or credentials (manual, once per click -- some apps have a daily limit set by the provider)."
             : "The catalog syncs automatically on sign-in/refresh. Search to narrow it down."}
         </CardDescription>
       </CardHeader>
       <CardContent className="flex flex-col gap-3">
        {!isTurnitinApp(selectedApp) && (
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-8"
              placeholder={selectedApp ? "Search items/account slots…" : "Search apps (Netflix, ChatGPT, etc.)…"}
              value={selectedApp ? itemSearch : appSearch}
              onChange={(e) => (selectedApp ? setItemSearch(e.target.value) : setAppSearch(e.target.value))}
            />
          </div>
        )}
        {!selectedApp && (
          <ul className="flex max-h-[28rem] flex-col gap-1.5 overflow-y-auto">
            {filteredApps === null && (
              <>
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
              </>
            )}
            {filteredApps?.length === 0 && (
              <p className="text-sm text-muted-foreground">
                {apps?.length === 0
                  ? "No app catalog yet. Wait for the worker to sign in once, or ask an admin to refresh this account."
                  : "No apps match your search."}
              </p>
            )}
            {filteredApps?.map((app) => (
              <li key={app.appId}>
                <button
                  type="button"
                  onClick={() => setSelectedApp(app)}
                  className="flex w-full items-center justify-between gap-3 rounded-xl border border-border px-3 py-2.5 text-left hover:bg-accent"
                >
                  <AppIcon url={app.url} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{app.name}</div>
                    <div className="flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground">
                      {app.category && <span className="truncate capitalize">{app.category}</span>}
                      {app.category && <span>·</span>}
                      <span>{plural(app.itemCount, "item")}</span>
                    </div>
                    {/* Layar sempit: badge di bawah nama supaya nama app tidak terpotong. */}
                     <Badge
                      variant={app.targetType === "cookies" || showsCreds(app) || isTurnitinApp(app) ? "success" : "secondary"}
                       className="mt-1.5 max-w-full whitespace-normal text-left sm:hidden"
                     >
                       {targetLabel(app)}
                     </Badge>
                   </div>
                   <Badge
                    variant={app.targetType === "cookies" || showsCreds(app) || isTurnitinApp(app) ? "success" : "secondary"}
                     className="hidden shrink-0 sm:inline-flex"
                   >
                     {targetLabel(app)}
                   </Badge>
                 </button>
               </li>
             ))}
           </ul>
         )}
 
        {selectedApp && isTurnitinApp(selectedApp) && <TurnitinPanel accountId={accountId} />}

        {selectedApp && !isTurnitinApp(selectedApp) && (
          <div className="flex flex-col gap-2">
            {selectedApp.note && (
              <div
                className="rounded-lg bg-warning/60 px-3 py-2 text-xs text-warning-foreground [&_p]:m-0"
                dangerouslySetInnerHTML={{ __html: selectedApp.note }}
              />
            )}
            {selectedApp.targetType !== "cookies" && !showsCreds(selectedApp) && (
              <p className="rounded-lg bg-secondary px-3 py-2 text-xs text-muted-foreground">
                This app uses the <strong>{targetLabel(selectedApp)}</strong>,
                method; automatic cookie export is not supported for it yet.
              </p>
            )}
            {(isAccountListApp(selectedApp) || isManualAccountApp(selectedApp)) && (
              <p className="rounded-lg bg-warning/60 px-3 py-2 text-xs text-warning-foreground">
                The provider resets this login info weekly (and it may change at any other time too) -- if it stops
                working, click <strong>{isAccountListApp(selectedApp) ? "Refresh accounts" : "Refresh"}</strong>{" "}
                {isAccountListApp(selectedApp) ? "above" : "on that item"}.
              </p>
            )}
            <ul className="flex max-h-[24rem] flex-col gap-1.5 overflow-y-auto">
              {filteredItems === null && (
                <>
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                </>
              )}
              {filteredItems?.length === 0 && items !== null && (
                <p className="text-sm text-muted-foreground">No items match your search.</p>
              )}
              {filteredItems?.map((item) => (
                <li key={item.itemId} className="flex flex-col gap-2 rounded-xl border border-border px-3 py-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{item.itemName ?? item.itemId}</div>
                      <div className="text-xs text-muted-foreground">
                        {showsCreds(selectedApp)
                          ? item.lastCredsFetchedAt != null
                            ? `fetched ${timeAgo(item.lastCredsFetchedAt)}`
                            : "never fetched"
                          : item.lastCookieCount != null
                            ? `${plural(item.lastCookieCount, "cookie")} · ${timeAgo(item.lastFetchedAt)}`
                            : "never fetched"}
                        {(showsCreds(selectedApp) ? item.lastCredsError : item.lastError) && (
                          <span className="text-destructive"> · {showsCreds(selectedApp) ? item.lastCredsError : item.lastError}</span>
                        )}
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
                      {selectedApp.targetType === "cookies" && (
                        <>
                          <Button size="sm" variant="secondary" disabled={busyItem === item.itemId} onClick={() => void handleGet(item.itemId)}>
                            <RefreshCw className={`size-3.5 ${busyItem === item.itemId ? "animate-spin" : ""}`} />
                            Get
                          </Button>
                          {item.lastCookieCount != null && (
                            <Button
                              size="icon-sm"
                              variant="outline"
                              title="Export cookie.json (format Cookie-Editor)"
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
                  {showsCreds(selectedApp) && creds[item.itemId] && <CredsRow creds={creds[item.itemId]!} />}
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

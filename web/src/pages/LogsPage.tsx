import { useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { AccessLog } from "@/components/AccessLog";
import { Pagination, pageCountOf } from "@/components/Pagination";
import { EmptyState, groupByDay, ResultCount, SearchField, SegmentedFilter } from "@/components/filters";
import { LogIn, ShieldCheck, RefreshCcw, Cookie, FileText, Download, Copy, X } from "lucide-react";
import { api, type AccountDto, type RunDto, type TurnitinCdnHistoryDto } from "@/lib/api";
import { PageHeader } from "@/components/PageHeader";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";

const PAGE = 20;

const KIND_META: Record<RunDto["kind"], { label: string; icon: typeof LogIn }> = {
  login: { label: "Sign-in", icon: LogIn },
  check: { label: "Session check", icon: ShieldCheck },
  "apps-sync": { label: "App list sync", icon: RefreshCcw },
  "item-fetch": { label: "Cookie fetch", icon: Cookie },
};

type Kind = "all" | RunDto["kind"];
type Result = "all" | "ok" | "failed";
type Range = "24h" | "7d" | "all";
type Tab = "auth" | "cookie" | "system" | "turnitin-cdn";

const TABS: Tab[] = ["auth", "cookie", "system", "turnitin-cdn"];
const clock = (ts: number) => new Date(ts * 1000).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const fullTime = (ts: number) => new Date(ts * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" });

function initialTab(): Tab {
  const h = window.location.hash.slice(1) as Tab;
  return TABS.includes(h) ? h : "auth";
}

export function LogsPage() {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [ip, setIp] = useState(""); // dipakai bersama tab Sign-ins & Cookies

  useEffect(() => {
    const onHash = () => setTab(initialTab());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  function changeTab(v: string) {
    setTab(v as Tab);
    // Tab tersimpan di URL supaya bisa dibagikan / tetap sama setelah reload.
    window.history.replaceState(null, "", `#${v}`);
  }

  return (
    <div className="min-h-full">
      <PageHeader title="Logs" subtitle="Who used the dashboard, which cookies were taken, and what the worker did." />

      <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6 sm:px-6 sm:py-8">
        <Tabs value={tab} onValueChange={changeTab}>
          <TabsList className="max-w-full overflow-x-auto">
            <TabsTrigger value="auth">Sign-ins</TabsTrigger>
            <TabsTrigger value="cookie">Cookie access</TabsTrigger>
            <TabsTrigger value="system">Worker</TabsTrigger>
            <TabsTrigger value="turnitin-cdn">Turnitin files</TabsTrigger>
          </TabsList>
          <TabsContent value="auth">
            <AccessLog type="auth" ip={ip} onIpChange={setIp} />
          </TabsContent>
          <TabsContent value="cookie">
            <AccessLog type="cookie" ip={ip} onIpChange={setIp} />
          </TabsContent>
          <TabsContent value="system">{tab === "system" && <WorkerLog />}</TabsContent>
          <TabsContent value="turnitin-cdn">{tab === "turnitin-cdn" && <TurnitinFiles />}</TabsContent>
        </Tabs>
      </main>
    </div>
  );
}

function WorkerLog() {
  const [runs, setRuns] = useState<RunDto[] | null>(null);
  const [accounts, setAccounts] = useState<AccountDto[]>([]);
  const [kind, setKind] = useState<Kind>("all");
  const [result, setResult] = useState<Result>("all");
  const [range, setRange] = useState<Range>("7d");
  const [account, setAccount] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    try {
      const [r, a] = await Promise.all([api.runs(1000), api.accounts()]);
      setRuns(r);
      setAccounts(a);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 10_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => setPage(1), [kind, result, range, account, search]);

  const labelOf = useMemo(() => {
    const m = new Map(accounts.map((a) => [a.id, a.label]));
    return (id: string) => m.get(id) ?? id;
  }, [accounts]);

  // Filter non-jenis lebih dulu, supaya angka di chip jenis ikut filter lainnya.
  const base = useMemo(() => {
    if (!runs) return null;
    const since = range === "all" ? 0 : Math.floor(Date.now() / 1000) - (range === "24h" ? 86400 : 7 * 86400);
    const q = search.trim().toLowerCase();
    return runs.filter(
      (r) =>
        r.at >= since &&
        (account === "all" || r.account_id === account) &&
        (!q || labelOf(r.account_id).toLowerCase().includes(q) || (r.message ?? "").toLowerCase().includes(q)),
    );
  }, [runs, range, account, search, labelOf]);

  const byKind = useMemo(() => (base ?? []).filter((r) => kind === "all" || r.kind === kind), [base, kind]);
  const filtered = useMemo(() => byKind.filter((r) => result === "all" || (result === "ok" ? r.ok : !r.ok)), [byKind, result]);

  const countKind = (k: Kind) => (base ?? []).filter((r) => k === "all" || r.kind === k).length;
  const failedCount = byKind.filter((r) => !r.ok).length;
  const currentPage = Math.min(page, pageCountOf(filtered.length, PAGE));
  const visible = filtered.slice((currentPage - 1) * PAGE, currentPage * PAGE);
  const filtering = kind !== "all" || result !== "all" || range !== "7d" || account !== "all" || !!search;

  function reset() {
    setKind("all");
    setResult("all");
    setRange("7d");
    setAccount("all");
    setSearch("");
  }

  return (
    <Card>
      <CardHeader className="grid-cols-[minmax(0,1fr)] gap-3">
        <CardDescription>Every sign-in, session check, app list sync and cookie fetch the worker ran. The newest 1,000 runs are kept.</CardDescription>
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_12rem]">
          <SearchField value={search} onChange={setSearch} placeholder="Search account or message" />
          <Select value={account} onValueChange={setAccount}>
            <SelectTrigger aria-label="Account">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All accounts</SelectItem>
              {accounts.map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  {a.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <SegmentedFilter<Kind>
          label="Run type"
          value={kind}
          onChange={setKind}
          options={[
            { value: "all", label: "All", count: countKind("all") },
            ...(Object.keys(KIND_META) as RunDto["kind"][]).map((k) => ({ value: k, label: KIND_META[k].label, count: countKind(k) })),
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedFilter<Result>
            label="Result"
            size="sm"
            value={result}
            onChange={setResult}
            options={[
              { value: "all", label: "All results" },
              { value: "ok", label: "Succeeded" },
              { value: "failed", label: "Failed", count: failedCount, tone: "alert" },
            ]}
          />
          <SegmentedFilter<Range>
            label="Time range"
            size="sm"
            value={range}
            onChange={setRange}
            options={[
              { value: "24h", label: "24 hours" },
              { value: "7d", label: "7 days" },
              { value: "all", label: "All time" },
            ]}
          />
          {filtering && (
            <button type="button" onClick={reset} className="ml-auto flex items-center gap-1 text-xs font-medium text-brand hover:underline">
              <X className="size-3.5" /> Clear filters
            </button>
          )}
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {error && <p className="text-sm text-destructive">{error}</p>}
        {!runs ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            title={runs.length === 0 ? "The worker hasn't run yet" : "No runs match these filters"}
            hint={runs.length === 0 ? "Runs appear here once the worker checks or signs in an account." : "Widen the time range or clear the filters."}
            action={
              filtering && (
                <button type="button" onClick={reset} className="text-sm font-medium text-brand hover:underline">
                  Clear filters
                </button>
              )
            }
          />
        ) : (
          <div className="flex flex-col gap-4">
            {groupByDay(visible, (r) => r.at).map((g) => (
              <section key={g.label}>
                <h3 className="mb-1 py-1 text-xs font-semibold text-muted-foreground">{g.label}</h3>
                <ul className="flex flex-col divide-y divide-border/60">
                  {g.rows.map((r) => {
                    const meta = KIND_META[r.kind] ?? { label: r.kind, icon: ShieldCheck };
                    const Icon = meta.icon;
                    return (
                      <li key={r.id} className="grid grid-cols-[4.5rem_2rem_minmax(0,1fr)_auto] items-start gap-x-3 py-2.5">
                        <span className="pt-1.5 text-xs tabular-nums text-muted-foreground" title={fullTime(r.at)}>
                          {clock(r.at)}
                        </span>
                        <span
                          className={cn("grid size-8 place-content-center rounded-lg", r.ok ? "bg-accent text-brand" : "bg-destructive/10 text-destructive")}
                          title={r.ok ? "Succeeded" : "Failed"}
                        >
                          <Icon className="size-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                            <button type="button" onClick={() => setAccount(r.account_id)} className="font-medium text-foreground hover:underline" title="Show only this account">
                              {labelOf(r.account_id)}
                            </button>
                            <span className="text-xs text-muted-foreground">{meta.label}</span>
                            {!r.ok && <span className="text-xs font-medium text-destructive">Failed</span>}
                          </div>
                          {r.message && (
                            <p className={cn("mt-0.5 break-words text-xs", r.ok ? "text-muted-foreground" : "text-destructive")}>{r.message}</p>
                          )}
                        </div>
                        <span className="pt-1.5 text-xs tabular-nums text-muted-foreground">{(r.duration_ms / 1000).toFixed(1)}s</span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
        <Pagination page={currentPage} total={filtered.length} onChange={setPage} size={PAGE} noun="runs" />
      </CardContent>
    </Card>
  );
}

type Engine = "all" | "ppe" | "turnitinsai";
type CheckStatus = "all" | "reviewed" | "pending" | "failed";

const statusGroup = (s: string): Exclude<CheckStatus, "all"> => (s === "reviewed" || s === "success" ? "reviewed" : s === "failed" ? "failed" : "pending");

function TurnitinFiles() {
  const [cdn, setCdn] = useState<TurnitinCdnHistoryDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [engine, setEngine] = useState<Engine>("all");
  const [status, setStatus] = useState<CheckStatus>("all");
  const [account, setAccount] = useState("all");
  const [page, setPage] = useState(1);
  const [uploadsPage, setUploadsPage] = useState(1);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      setCdn(await api.turnitinCdnHistory());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    setPage(1);
    setUploadsPage(1);
  }, [search, engine, status, account]);

  const q = search.trim().toLowerCase();
  const base = useMemo(
    () =>
      (cdn?.items ?? []).filter(
        (it) =>
          (engine === "all" || it.engine === engine) &&
          (account === "all" || it.accountId === account) &&
          (!q ||
            it.fileName.toLowerCase().includes(q) ||
            it.accountLabel.toLowerCase().includes(q) ||
            (it.uploadedBy ?? "").toLowerCase().includes(q)),
      ),
    [cdn, engine, account, q],
  );
  const items = base.filter((it) => status === "all" || statusGroup(it.status) === status);
  const countStatus = (s: CheckStatus) => base.filter((it) => s === "all" || statusGroup(it.status) === s).length;
  const currentPage = Math.min(page, pageCountOf(items.length));
  const visible = items.slice((currentPage - 1) * 10, currentPage * 10);

  const uploads = (cdn?.localUploads ?? []).filter(
    (u) =>
      (account === "all" || u.account_id === account) &&
      (!q || (u.message ?? "").toLowerCase().includes(q) || (u.username ?? "").toLowerCase().includes(q) || (u.account_label ?? "").toLowerCase().includes(q)),
  );
  const currentUploadsPage = Math.min(uploadsPage, pageCountOf(uploads.length));
  const filtering = !!q || engine !== "all" || status !== "all" || account !== "all";

  function reset() {
    setSearch("");
    setEngine("all");
    setStatus("all");
    setAccount("all");
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Saldo poin per akun: angka dulu, satu kotak per akun. */}
      {cdn && cdn.accounts.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {cdn.accounts.map((a) => (
            <button
              key={a.accountId}
              type="button"
              onClick={() => setAccount(account === a.accountId ? "all" : a.accountId)}
              aria-pressed={account === a.accountId}
              className={cn(
                "flex flex-col gap-1 rounded-xl border bg-card px-4 py-3 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                account === a.accountId ? "border-brand" : "border-border hover:border-brand/50",
              )}
            >
              <span className="text-sm font-medium">{a.accountLabel}</span>
              {a.error ? (
                <span className="text-xs text-destructive">{a.error}</span>
              ) : (
                <span className="flex gap-4 text-xs text-muted-foreground">
                  <span>
                    PPE <span className="text-base font-semibold tabular-nums text-foreground">{a.ppePoints ?? "–"}</span> pt
                  </span>
                  <span>
                    Turnitins.ai <span className="text-base font-semibold tabular-nums text-foreground">{a.turnitinsaiPoints ?? "–"}</span> pt
                  </span>
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      <Card>
        <CardHeader className="grid-cols-[minmax(0,1fr)] gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardDescription>Documents checked for similarity, and the report files stored on the CDN.</CardDescription>
            <Button size="sm" variant="outline" disabled={loading} onClick={() => void load()}>
              <RefreshCcw className={cn("size-3.5", loading && "animate-spin")} />
              Reload
            </Button>
          </div>
          <SearchField value={search} onChange={setSearch} placeholder="Search file name, account or uploader" />
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedFilter<CheckStatus>
              label="Status"
              value={status}
              onChange={setStatus}
              options={[
                { value: "all", label: "All", count: countStatus("all") },
                { value: "reviewed", label: "Reviewed", count: countStatus("reviewed") },
                { value: "pending", label: "In progress", count: countStatus("pending") },
                { value: "failed", label: "Failed", count: countStatus("failed"), tone: "alert" },
              ]}
            />
            <SegmentedFilter<Engine>
              label="Checker"
              size="sm"
              value={engine}
              onChange={setEngine}
              options={[
                { value: "all", label: "Both checkers" },
                { value: "ppe", label: "PPE" },
                { value: "turnitinsai", label: "Turnitins.ai" },
              ]}
            />
            {filtering && (
              <button type="button" onClick={reset} className="ml-auto flex items-center gap-1 text-xs font-medium text-brand hover:underline">
                <X className="size-3.5" /> Clear filters
              </button>
            )}
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {error && <p className="text-sm text-destructive">{error}</p>}
          {!cdn ? (
            <div className="flex flex-col gap-2">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              title={cdn.items.length === 0 ? "No checked documents yet" : "No documents match these filters"}
              hint={cdn.items.length === 0 ? "Documents appear here after a similarity check on the Apps page." : undefined}
              action={
                filtering && (
                  <button type="button" onClick={reset} className="text-sm font-medium text-brand hover:underline">
                    Clear filters
                  </button>
                )
              }
            />
          ) : (
            <>
              <ResultCount shown={items.length} total={cdn.items.length} noun="documents" />
              <ul className="flex flex-col divide-y divide-border/60">
                {visible.map((it) => {
                  const g = statusGroup(it.status);
                  return (
                    <li key={`${it.accountId}:${it.engine}:${it.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                      <FileText className="size-5 shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium" title={it.fileName}>
                          {it.fileName}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {it.createdAt ? new Date(it.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "Unknown date"}
                          {", "}
                          {it.accountLabel}, {it.engine === "turnitinsai" ? "Turnitins.ai" : "PPE"}
                          {it.uploadedBy ? `, uploaded by ${it.uploadedBy}` : ", uploaded on the portal"}
                        </div>
                      </div>
                      {g === "reviewed" ? (
                        <span
                          className={cn(
                            "rounded-md px-2 py-0.5 text-sm font-semibold tabular-nums",
                            it.plagiarismPercentage >= 25 ? "bg-destructive/10 text-destructive" : "bg-success text-success-foreground",
                          )}
                          title="Similarity"
                        >
                          {it.plagiarismPercentage}%
                        </span>
                      ) : (
                        <Badge variant={g === "failed" ? "destructive" : "secondary"}>{g === "failed" ? "Failed" : "In progress"}</Badge>
                      )}
                      {it.cdnUrl ? (
                        <div className="flex items-center gap-1">
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            title="Copy CDN link"
                            onClick={() => {
                              void navigator.clipboard.writeText(it.cdnUrl!);
                              toast.success("CDN link copied", it.fileName);
                            }}
                          >
                            <Copy className="size-3.5" />
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => window.open(it.cdnUrl!, "_blank")}>
                            <Download className="size-3.5" />
                            Report
                          </Button>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">No CDN file yet</span>
                      )}
                    </li>
                  );
                })}
              </ul>
              <Pagination page={currentPage} total={items.length} onChange={setPage} noun="documents" />
            </>
          )}
        </CardContent>
      </Card>

      {cdn && cdn.localUploads.length > 0 && (
        <Card>
          <CardHeader>
            <CardDescription>Uploads made through this website, newest first.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {uploads.length === 0 ? (
              <p className="text-sm text-muted-foreground">No uploads match these filters.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border/60">
                {uploads.slice((currentUploadsPage - 1) * 10, currentUploadsPage * 10).map((u) => (
                  <li key={u.id} className="flex items-center gap-3 py-2 text-sm">
                    <span className={cn("size-1.5 shrink-0 rounded-full", u.ok ? "bg-brand" : "bg-destructive")} aria-label={u.ok ? "Succeeded" : "Failed"} />
                    <span className="min-w-0 flex-1 truncate">
                      <span className="font-medium">{u.username ?? "Unknown user"}</span>
                      <span className="text-muted-foreground">
                        {" "}
                        on {u.account_label ?? u.account_id ?? "unknown account"}: {u.message ?? "no details"}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground" title={fullTime(u.at)}>
                      {new Date(u.at * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <Pagination page={currentUploadsPage} total={uploads.length} onChange={setUploadsPage} noun="uploads" />
          </CardContent>
        </Card>
      )}
    </div>
  );
}

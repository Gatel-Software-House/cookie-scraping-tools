import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { SearchField } from "@/components/filters";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertTriangle, Archive, Check, CircleCheck, Copy, Download, KeyRound, LayoutGrid, RefreshCw, UserCog, type LucideIcon } from "lucide-react";
import { StatusBadge } from "@/components/StatusBadge";
import { Pagination, PAGE_SIZE, pageCountOf } from "@/components/Pagination";
import { BackupDialog } from "@/components/BackupDialog";
import { SessionRunway } from "@/components/dashboard/SessionRunway";
import { ActivityChart } from "@/components/dashboard/ActivityChart";
import { fullDate, nowSec, timeAgo, untilText } from "@/components/dashboard/time";
import { api, copyCookiesJson, type AccountDto, type RunDto } from "@/lib/api";
import { PageHeader } from "@/components/PageHeader";
import { useIsAdmin } from "@/lib/me";
import { cn, plural } from "@/lib/utils";
import { toast } from "@/lib/toast";

const RUN_KIND: Record<RunDto["kind"], { label: string; icon: LucideIcon }> = {
  check: { label: "Session check", icon: CircleCheck },
  login: { label: "Sign-in", icon: KeyRound },
  "apps-sync": { label: "App list sync", icon: LayoutGrid },
  "item-fetch": { label: "Cookie fetch", icon: Download },
};

const isActiveAccount = (a: AccountDto) => a.enabled && a.status === "valid";
const needsAttention = (a: AccountDto) => a.enabled && (a.status === "error" || a.status === "expired");

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Dashboard({
  onOpenAccount,
  onOpenLogs,
  onOpenAccounts,
}: {
  onOpenAccount: (id: string) => void;
  onOpenLogs: () => void;
  onOpenAccounts?: () => void;
}) {
  const isAdmin = useIsAdmin();
  const [accounts, setAccounts] = useState<AccountDto[] | null>(null);
  const [runs, setRuns] = useState<RunDto[]>([]);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [copyingId, setCopyingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [retryingFailed, setRetryingFailed] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const [, setTick] = useState(0);
  const accountsRef = useRef<HTMLElement>(null);
  const activityRef = useRef<HTMLElement>(null);

  async function load() {
    try {
      const [a, r] = await Promise.all([api.accounts(), isAdmin ? api.runs(500) : Promise.resolve([])]);
      setAccounts(a);
      setRuns(r);
      setError(null);
      setLoadedAt(nowSec());
    } catch (e) {
      setError((e as Error).message);
    }
  }

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 10_000);
    // Waktu relatif ("12s ago", sisa sesi) ikut berjalan di antara dua load.
    const clock = setInterval(() => setTick((n) => n + 1), 5_000);
    return () => {
      clearInterval(t);
      clearInterval(clock);
    };
  }, []);

  const summary = useMemo(() => {
    const list = accounts ?? [];
    const enabled = list.filter((a) => a.enabled);
    const dayAgo = nowSec() - 86400;
    const day = runs.filter((r) => r.at >= dayAgo);
    const soonest = enabled
      .filter((a) => a.status === "valid" && a.expiresAt && a.expiresAt > nowSec())
      .sort((x, y) => x.expiresAt! - y.expiresAt!)[0];
    // Run terakhir per akun: kalau gagal dalam 24 jam, tampilkan banner retry.
    const latest = new Map<string, RunDto>();
    for (const r of runs) {
      const cur = latest.get(r.account_id);
      if (!cur || r.at > cur.at) latest.set(r.account_id, r);
    }
    const failedAccounts = enabled.filter((a) => {
      const run = latest.get(a.id);
      return Boolean(run && !run.ok && run.at >= dayAgo);
    });
    return {
      total: list.length,
      enabled: enabled.length,
      active: enabled.filter((a) => a.status === "valid").length,
      attention: list.filter(needsAttention).length,
      disabled: list.length - enabled.length,
      soonest,
      runs24: day.length,
      failed24: day.filter((r) => !r.ok).length,
      failedAccounts,
      latest,
    };
  }, [accounts, runs]);

  useEffect(() => {
    setPage(1);
  }, [search]);

  const activeAccounts = useMemo(() => (accounts ?? []).filter(isActiveAccount), [accounts]);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeAccounts.filter(
      (a) => !q || a.label.toLowerCase().includes(q) || a.email.toLowerCase().includes(q),
    );
  }, [activeAccounts, search]);

  const currentPage = Math.min(page, pageCountOf(filteredAccounts.length, PAGE_SIZE));
  const pagedAccounts = filteredAccounts.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const labelOf = useMemo(() => new Map((accounts ?? []).map((a) => [a.id, a.label])), [accounts]);

  function scrollToAccounts() {
    accountsRef.current?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
  }
  async function refreshOne(id: string) {
    setRefreshingId(id);
    const label = labelOf.get(id) ?? id;
    try {
      await api.refreshAccount(id);
      toast.success("Account refreshed", label);
      await load();
    } catch (e) {
      toast.error(`Could not refresh ${label}`, (e as Error).message);
    } finally {
      setRefreshingId(null);
    }
  }

  async function retryFailed() {
    setRetryingFailed(true);
    try {
      for (const account of summary.failedAccounts) {
        try {
          await api.refreshAccount(account.id);
        } catch {
          // Biarkan akun lain tetap dicoba; ringkasan dimuat ulang di akhir.
        }
      }
      toast.success("Retry finished", `${plural(summary.failedAccounts.length, "account")} checked`);
      await load();
    } finally {
      setRetryingFailed(false);
    }
  }
  async function refreshAll() {
    setRefreshingAll(true);
    try {
      const { results } = await api.refreshAll();
      const failed = results.filter((r) => !r.ok).length;
      if (failed) toast.error("Refresh finished with errors", `${failed} of ${plural(results.length, "account")} failed.`);
      else toast.success("All accounts refreshed", plural(results.length, "account"));
      await load();
    } catch (e) {
      toast.error("Could not refresh accounts", (e as Error).message);
    } finally {
      setRefreshingAll(false);
    }
  }
  function exportCookies(a: AccountDto) {
    window.open(api.cookiesUrl(a.id), "_blank");
    toast.success("Download started", `cookie.json for ${a.label}`);
  }
  async function copyCookies(a: AccountDto) {
    setCopyingId(a.id);
    try {
      const ok = await copyCookiesJson(api.cookiesUrl(a.id), a.label);
      if (ok) {
        setCopiedId(a.id);
        window.setTimeout(() => setCopiedId((cur) => (cur === a.id ? null : cur)), 2000);
      }
    } finally {
      setCopyingId(null);
    }
  }

  function actionsFor(a: AccountDto) {
    return (
      <>
        <Button
          size="sm"
          variant="outline"
          disabled={refreshingId === a.id}
          onClick={() => void refreshOne(a.id)}
          aria-label={`Refresh ${a.label}`}
          title="Sign in again now"
        >
          <RefreshCw className={cn("size-3.5", refreshingId === a.id && "animate-spin")} />
        </Button>
        <Button size="sm" variant="secondary" disabled={copyingId === a.id} onClick={() => void copyCookies(a)} title="Copy Cookie-Editor JSON to clipboard">
          {copiedId === a.id ? <Check className="size-3.5 text-brand" /> : <Copy className="size-3.5" />}
          {copiedId === a.id ? "Copied" : "Copy JSON"}
        </Button>
        <Button size="icon-sm" variant="ghost" onClick={() => exportCookies(a)} aria-label={`Download cookie.json for ${a.label}`} title="Download cookie.json">
          <Download className="size-3.5" />
        </Button>
      </>
    );
  }

  const statusCell = (a: AccountDto) => (a.enabled ? <StatusBadge status={a.status} /> : <Badge variant="outline">Disabled</Badge>);

  return (
    <div className="min-h-full">
      <PageHeader
        title="Dashboard"
        subtitle={
          <span className="flex items-center gap-1.5">
            <span className={cn("live-dot", error && "live-dot-off")} aria-hidden />
            {error ? "Can't reach the server, retrying every 10 seconds" : loadedAt ? `Live, updated ${timeAgo(loadedAt)}` : "Loading…"}
          </span>
        }
        actions={
          isAdmin && (
            <Button variant="secondary" disabled={refreshingAll} onClick={() => void refreshAll()} aria-label="Refresh all accounts" title="Sign every enabled account in again">
              <RefreshCw className={cn("size-4", refreshingAll && "animate-spin")} />
              <span className="hidden sm:inline">{refreshingAll ? "Refreshing…" : "Refresh all"}</span>
            </Button>
          )
        }
      />

      <main className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-6 sm:gap-6 sm:px-6 sm:py-8">
        {error && accounts && (
          <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-2.5 text-sm text-destructive">
            Showing data from {timeAgo(loadedAt)}. {error}
          </p>
        )}
        {isAdmin && accounts && summary.failedAccounts.length > 0 && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
            <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="min-w-0 flex-1">
              <div className="font-medium">
                Worker failed for {summary.failedAccounts.length} {summary.failedAccounts.length === 1 ? "account" : "accounts"}
              </div>
              <div className="truncate text-xs text-muted-foreground">
                {summary.failedAccounts
                  .slice(0, 3)
                  .map((a) => `${a.label}: ${summary.latest.get(a.id)?.message ?? "unknown error"}`)
                  .join(" · ")}
                {summary.failedAccounts.length > 3 ? ` · +${summary.failedAccounts.length - 3} more` : ""}
              </div>
            </div>
            <Button size="sm" variant="outline" disabled={retryingFailed} onClick={() => void retryFailed()}>
              <RefreshCw className={cn("size-3.5", retryingFailed && "animate-spin")} />
              {retryingFailed ? "Retrying…" : "Retry failed"}
            </Button>
          </div>
        )}

        {/* KPI: satu strip terbagi, tiap sel memfilter tabel akun di bawah. */}
        <section aria-label="Summary" className="kpi-strip">
          <KpiCell
            label="Accounts"
            value={accounts ? summary.total : null}
            hint={summary.disabled ? `${summary.disabled} disabled` : "All enabled"}
            onClick={() => (isAdmin && onOpenAccounts ? onOpenAccounts() : scrollToAccounts())}
          />
          <KpiCell
            label="Active sessions"
            value={accounts ? summary.active : null}
            suffix={summary.enabled ? `/ ${summary.enabled}` : undefined}
            hint={summary.soonest ? `Next expiry in ${untilText(summary.soonest.expiresAt).replace(" left", "")}` : summary.active ? "Expiry not reported" : "No live session"}
            share={summary.enabled ? summary.active / summary.enabled : undefined}
            onClick={scrollToAccounts}
          />
          <KpiCell
            label="Needs attention"
            value={accounts ? summary.attention : null}
            tone={summary.attention ? "destructive" : undefined}
            hint={summary.attention ? "Expired or sign-in failed" : "Nothing to fix"}
            onClick={() => (isAdmin && onOpenAccounts ? onOpenAccounts() : scrollToAccounts())}
          />
          {isAdmin && (
            <KpiCell
              label="Worker runs, 24h"
              value={accounts ? summary.runs24 : null}
              tone={summary.failed24 ? "destructive" : undefined}
              hint={summary.runs24 ? (summary.failed24 ? `${summary.failed24} failed` : "All successful") : "Worker idle"}
              onClick={() => activityRef.current?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" })}
            />
          )}
        </section>

        {/* Elemen utama: kapan sesi tiap akun habis. */}
        <Card>
          <CardHeader>
            <CardTitle>Session expiry</CardTitle>
            <CardDescription>
              Soonest first. The worker signs in again before a session ends; red bars have less than an hour left.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!accounts ? (
              <div className="flex flex-col gap-3">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-4/5" />
                <Skeleton className="h-8 w-3/5" />
              </div>
            ) : activeAccounts.length === 0 ? (
              <EmptyAccounts isAdmin={isAdmin} hasInactive={(accounts?.length ?? 0) > 0} onManage={onOpenAccounts} />
            ) : (
              <SessionRunway accounts={activeAccounts} onOpenAccount={onOpenAccount} />
            )}
          </CardContent>
        </Card>

        <section ref={accountsRef} className="scroll-mt-20" aria-labelledby="accounts-title">
          <Card>
            <CardHeader className="grid-cols-[minmax(0,1fr)] gap-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <CardTitle id="accounts-title">Active accounts</CardTitle>
                  <CardDescription>
                    Showing active sessions only. <strong className="font-medium text-foreground">Primary</strong> keeps retrying even when others fail.
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <SearchField value={search} onChange={setSearch} placeholder="Search name or email" className="w-full sm:w-64" />
                  {isAdmin && (
                    <>
                      <Button variant="outline" onClick={() => setBackupOpen(true)} title="Back up app cookies">
                        <Archive className="size-4" />
                        <span className="hidden sm:inline">Back up cookies</span>
                      </Button>
                      {onOpenAccounts && (
                        <Button onClick={onOpenAccounts}>
                          <UserCog className="size-4" />
                          <span className="hidden sm:inline">Manage accounts</span>
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {!accounts ? (
                <div className="flex flex-col gap-2">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : activeAccounts.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {accounts.length > 0 ? "No active accounts right now. Check account status in Accounts." : "Active accounts appear here once checked."}
                </p>
              ) : filteredAccounts.length === 0 ? (
                <div className="flex flex-col items-start gap-2 rounded-xl border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">
                  No active accounts match "{search}".
                  {search && (
                    <Button variant="ghost" size="sm" onClick={() => setSearch("")}>
                      Clear search
                    </Button>
                  )}
                </div>
              ) : (
                <>
                  {/* Layar kecil: satu kartu per akun, supaya status dan tombol aksi
                      tidak tersembunyi di balik tabel yang harus digeser ke samping. */}
                  <ul className="flex flex-col gap-3 md:hidden">
                    {pagedAccounts.map((a) => (
                      <li key={a.id} className="rounded-xl border border-border bg-surface/60 p-3.5">
                        <div className="flex items-start justify-between gap-3">
                          <button type="button" className="min-w-0 text-left" onClick={() => onOpenAccount(a.id)}>
                            <div className="flex flex-wrap items-center gap-1.5 font-medium">
                              {a.label}
                              {a.isPrimary && <Badge variant="soft">Primary</Badge>}
                            </div>
                            <div className="truncate text-xs text-muted-foreground">{a.email}</div>
                          </button>
                          {statusCell(a)}
                        </div>
                        {a.enabled && a.status === "error" && a.lastError && (
                          <p className="mt-2 line-clamp-2 text-xs text-destructive" title={a.lastError}>
                            {a.lastError}
                          </p>
                        )}
                        <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
                          <div>
                            <dt className="text-muted-foreground">Checked</dt>
                            <dd className="font-medium">{timeAgo(a.lastCheckedAt)}</dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">Session</dt>
                            <dd className="font-medium">{untilText(a.expiresAt)}</dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">Apps</dt>
                            <dd className="font-medium tabular-nums">{a.appCount}</dd>
                          </div>
                        </dl>
                        {isAdmin && <div className="mt-3 flex flex-wrap items-center justify-end gap-1.5 border-t border-border/70 pt-3">{actionsFor(a)}</div>}
                      </li>
                    ))}
                  </ul>
                  <Table containerClassName="hidden md:block">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Account</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Checked</TableHead>
                        <TableHead>Session</TableHead>
                        <TableHead className="text-right">Apps</TableHead>
                        {isAdmin && <TableHead className="text-right">Actions</TableHead>}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pagedAccounts.map((a) => (
                        <TableRow key={a.id}>
                          <TableCell>
                            <button type="button" onClick={() => onOpenAccount(a.id)} className="rounded text-left outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                              <span className="flex items-center gap-1.5 font-medium">
                                {a.label}
                                {a.isPrimary && <Badge variant="soft">Primary</Badge>}
                              </span>
                              <span className="block text-xs text-muted-foreground">{a.email}</span>
                            </button>
                          </TableCell>
                          <TableCell>
                            {statusCell(a)}
                            {a.enabled && a.status === "error" && a.lastError && (
                              <div className="mt-1 max-w-56 truncate text-xs text-destructive" title={a.lastError}>
                                {a.lastError}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground" title={a.lastCheckedAt ? fullDate(a.lastCheckedAt) : undefined}>
                            {timeAgo(a.lastCheckedAt)}
                          </TableCell>
                          <TableCell className="text-sm tabular-nums text-muted-foreground" title={a.expiresAt ? fullDate(a.expiresAt) : undefined}>
                            {untilText(a.expiresAt)}
                          </TableCell>
                          <TableCell className="text-right">
                            <button type="button" onClick={() => onOpenAccount(a.id)} title={`Open apps for ${a.label}`} className="rounded text-sm font-medium tabular-nums outline-none hover:text-brand hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                              {plural(a.appCount, "app")}
                            </button>
                          </TableCell>
                          {isAdmin && (
                            <TableCell className="text-right">
                              <div className="flex items-center justify-end gap-1.5">{actionsFor(a)}</div>
                            </TableCell>
                          )}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <Pagination page={currentPage} total={filteredAccounts.length} onChange={setPage} size={PAGE_SIZE} noun="accounts" />
                </>
              )}
            </CardContent>
          </Card>
        </section>

        {isAdmin && (
          <section ref={activityRef} className="grid scroll-mt-20 grid-cols-[minmax(0,1fr)] gap-5 sm:gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-start" aria-label="Worker activity">
            <Card>
              <CardHeader>
                <CardTitle>Worker activity</CardTitle>
                <CardDescription>Successful and failed runs. Point at a column to see its numbers.</CardDescription>
              </CardHeader>
              <CardContent>
                {accounts ? <ActivityChart runs={runs} /> : <Skeleton className="h-44 w-full" />}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="has-data-[slot=card-action]:grid-cols-[1fr_auto]">
                <CardTitle>Recent runs</CardTitle>
                <CardDescription>Sign-ins, session checks, app sync and cookie fetches.</CardDescription>
                <div data-slot="card-action" className="col-start-2 row-span-2 row-start-1">
                  <Button variant="ghost" size="sm" onClick={() => onOpenLogs()}>
                    Open logs
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                {runs.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">
                    The worker hasn't run yet. Runs show up here as soon as it checks or signs in an account.
                  </p>
                ) : (
                  <ol className="flex flex-col">
                    {runs.slice(0, 7).map((r) => {
                      const kind = RUN_KIND[r.kind] ?? RUN_KIND.check;
                      const Icon = kind.icon;
                      return (
                        <li key={r.id} className="flex items-center gap-3 border-b border-border/60 py-2.5 first:pt-0 last:border-0 last:pb-0">
                          <span
                            className={cn(
                              "grid size-8 shrink-0 place-content-center rounded-lg",
                              r.ok ? "bg-accent text-brand" : "bg-destructive/10 text-destructive",
                            )}
                            title={r.ok ? "Succeeded" : "Failed"}
                          >
                            <Icon className="size-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline gap-2 text-sm">
                              <span className="truncate font-medium text-foreground">{labelOf.get(r.account_id) ?? r.account_id}</span>
                              <span className="shrink-0 text-xs text-muted-foreground">{kind.label}</span>
                            </div>
                            <div className={cn("truncate text-xs", r.ok ? "text-muted-foreground" : "text-destructive")} title={r.message ?? ""}>
                              {r.message || (r.ok ? "Done" : "Failed")}
                            </div>
                          </div>
                          <span className="shrink-0 text-right text-xs tabular-nums text-muted-foreground" title={fullDate(r.at)}>
                            {timeAgo(r.at)}
                            {r.duration_ms > 0 && <span className="block text-[11px] opacity-75">{(r.duration_ms / 1000).toFixed(1)}s</span>}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </CardContent>
            </Card>
          </section>
        )}

        {error && !accounts && (
          <p role="alert" className="text-sm text-destructive">
            Could not load accounts: {error}
          </p>
        )}
      </main>

      <BackupDialog open={backupOpen} onOpenChange={setBackupOpen} />
    </div>
  );
}

function EmptyAccounts({
  isAdmin,
  hasInactive,
  onManage,
}: {
  isAdmin: boolean;
  hasInactive: boolean;
  onManage?: () => void;
}) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-xl border border-dashed border-border px-5 py-6">
      <div>
        <p className="font-medium text-foreground">{hasInactive ? "No active accounts" : "No accounts yet"}</p>
        <p className="mt-1 max-w-prose text-sm text-muted-foreground">
          {isAdmin ? (
            hasInactive ? (
              "Added accounts are pending check, expired, errored, or disabled. Open Accounts to manage and check them."
            ) : (
              <>
                Add accounts in Accounts, or set <code>ACCOUNT_1_EMAIL</code> and <code>ACCOUNT_1_PASSWORD</code> in <code>.env</code> and restart the worker.
              </>
            )
          ) : (
            "An admin needs an active account before sessions appear here."
          )}
        </p>
      </div>
      {isAdmin && onManage && (
        <Button onClick={onManage}>
          <UserCog className="size-4" />
          Manage accounts
        </Button>
      )}
    </div>
  );
}

function KpiCell({
  label,
  value,
  suffix,
  hint,
  tone,
  share,
  onClick,
}: {
  label: string;
  value: number | null;
  suffix?: string;
  hint: string;
  tone?: "destructive";
  /** 0..1 -- kalau diisi, tampil sebagai bar tipis di bawah angka. */
  share?: number;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className="kpi-cell group">
      <span className="text-[13px] font-medium text-muted-foreground group-hover:text-foreground">{label}</span>
      <span className="flex items-baseline gap-1.5">
        {value === null ? (
          <Skeleton className="h-8 w-12" />
        ) : (
          <span className={cn("text-3xl font-semibold tracking-tight tabular-nums", tone === "destructive" && value > 0 && "text-destructive")}>{value}</span>
        )}
        {suffix && value !== null && <span className="text-base font-medium tabular-nums text-muted-foreground">{suffix}</span>}
      </span>
      {share !== undefined ? (
        <span className="flex items-center gap-2">
          <span className="h-1 flex-1 overflow-hidden rounded-full bg-secondary">
            <span className="block h-full rounded-full bg-brand transition-[width] duration-500" style={{ width: `${share * 100}%` }} />
          </span>
        </span>
      ) : null}
      <span className={cn("truncate text-xs", tone === "destructive" && value ? "text-destructive" : "text-muted-foreground")}>{hint}</span>
    </button>
  );
}

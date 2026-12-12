import { useEffect, useMemo, useState } from "react";
import { Check, Clock, Copy, Download, ListPlus, Pencil, RefreshCw, UserPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AccountFormDialog } from "@/components/AccountFormDialog";
import { BulkAccountDialog } from "@/components/BulkAccountDialog";
import { PageHeader } from "@/components/PageHeader";
import { PAGE_SIZE, Pagination, pageCountOf } from "@/components/Pagination";
import { StatusBadge } from "@/components/StatusBadge";
import { SearchField, SegmentedFilter } from "@/components/filters";
import { fullDate, nowSec, timeAgo, untilText } from "@/components/dashboard/time";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, copyCookiesJson, type AccountDto, type WorkerSettingsDto } from "@/lib/api";
import { toast } from "@/lib/toast";
import { cn, plural } from "@/lib/utils";

type Filter = "all" | "active" | "attention" | "pending" | "no-session" | "disabled";

const needsAttention = (a: AccountDto) => a.enabled && (a.status === "error" || a.status === "expired");
const isPendingCheck = (a: AccountDto) => a.enabled && (a.status === "unknown" || a.status === "refreshing");
const hasNoSession = (a: AccountDto) => !a.expiresAt;

function matchesFilter(a: AccountDto, f: Filter) {
  if (f === "active") return a.enabled && a.status === "valid";
  if (f === "attention") return needsAttention(a);
  if (f === "pending") return isPendingCheck(a);
  if (f === "no-session") return hasNoSession(a);
  if (f === "disabled") return !a.enabled;
  return true;
}

const minutesOf = (sec: number) => Math.max(1, Math.round(sec / 60));

/** Pengaturan jeda cek & fetch-all di background worker (lihat /api/settings/worker). */
function AutoCheckSettingsCard() {
  const [settings, setSettings] = useState<WorkerSettingsDto | null>(null);
  const [minutes, setMinutes] = useState("");
  const [fetchDelay, setFetchDelay] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    api.workerSettings().then(
      (s) => {
        setSettings(s);
        setMinutes(String(minutesOf(s.checkIntervalSec)));
        setFetchDelay(String(s.fetchDelaySec));
      },
      (e: Error) => setLoadError(e.message),
    );
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.setWorkerSettings({
        checkIntervalSec: Math.round(Number(minutes) * 60),
        fetchDelaySec: Math.round(Number(fetchDelay)),
      });
      setSettings((s) => (s ? { ...s, ...res } : s));
      setMinutes(String(minutesOf(res.checkIntervalSec)));
      setFetchDelay(String(res.fetchDelaySec));
      toast.success(
        "Worker settings saved",
        `Check every ${plural(minutesOf(res.checkIntervalSec), "minute")} · fetch-all delay ${res.fetchDelaySec}s.`,
      );
    } catch (e) {
      toast.error("Could not save", (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (loadError) return <p className="text-sm text-destructive">{loadError}</p>;
  if (!settings) return <Skeleton className="h-32 w-full rounded-2xl" />;

  const minMinutes = Math.max(1, Math.ceil(settings.minSec / 60));
  const maxMinutes = Math.floor(settings.maxSec / 60);
  const dirty =
    minutes !== String(minutesOf(settings.checkIntervalSec)) || fetchDelay !== String(settings.fetchDelaySec);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Clock className="size-4 text-brand" /> Worker intervals
        </CardTitle>
        <CardDescription>
          Background timing for account session checks and server-side Fetch all jobs.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={(e) => void save(e)} className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="worker-check-min">Auto-check (minutes)</Label>
              <Input
                id="worker-check-min"
                type="number"
                min={minMinutes}
                max={maxMinutes}
                step={1}
                className="w-28"
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {[1, 5, 15, 30, 60].filter((m) => m >= minMinutes && m <= maxMinutes).map((m) => (
                <Button key={m} type="button" size="sm" variant={Number(minutes) === m ? "secondary" : "ghost"} onClick={() => setMinutes(String(m))}>
                  {m < 60 ? `${m}m` : `${m / 60}h`}
                </Button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="worker-fetch-delay">Fetch-all delay (seconds)</Label>
              <Input
                id="worker-fetch-delay"
                type="number"
                min={settings.minFetchDelaySec}
                max={settings.maxFetchDelaySec}
                step={1}
                className="w-28"
                value={fetchDelay}
                onChange={(e) => setFetchDelay(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {[0, 1, 5, 10, 30, 60, 120].filter((s) => s >= settings.minFetchDelaySec && s <= settings.maxFetchDelaySec).map((s) => (
                <Button key={s} type="button" size="sm" variant={Number(fetchDelay) === s ? "secondary" : "ghost"} onClick={() => setFetchDelay(String(s))}>
                  {s}s
                </Button>
              ))}
            </div>
            <Button type="submit" disabled={busy || !minutes || !fetchDelay || !dirty}>
              {busy ? "Saving…" : "Save"}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Auto-check: {minMinutes}–{maxMinutes}m. Fetch-all delay: {settings.minFetchDelaySec}–{settings.maxFetchDelaySec}s (default 30s, applied immediately on server-side Fetch all jobs).
          </p>
        </form>
      </CardContent>
    </Card>
  );
}

export function AccountsPage({ onOpenAccount }: { onOpenAccount: (id: string) => void }) {
  const [accounts, setAccounts] = useState<AccountDto[] | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [copyingId, setCopyingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [accountDialog, setAccountDialog] = useState<{ open: boolean; account: AccountDto | null }>({ open: false, account: null });
  const [bulkOpen, setBulkOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);

  async function load() {
    try {
      const list = await api.accounts();
      setAccounts(list);
      setError(null);
      setLoadedAt(nowSec());
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const hasPending = useMemo(() => (accounts ?? []).some(isPendingCheck), [accounts]);

  useEffect(() => {
    void load();
    const intervalMs = hasPending ? 5_000 : 10_000;
    const t = setInterval(() => void load(), intervalMs);
    return () => clearInterval(t);
  }, [hasPending]);

  useEffect(() => {
    setPage(1);
  }, [filter, search]);

  const counts = useMemo(() => {
    const list = accounts ?? [];
    return {
      all: list.length,
      active: list.filter((a) => a.enabled && a.status === "valid").length,
      attention: list.filter(needsAttention).length,
      pending: list.filter(isPendingCheck).length,
      noSession: list.filter(hasNoSession).length,
      disabled: list.filter((a) => !a.enabled).length,
    };
  }, [accounts]);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (accounts ?? []).filter(
      (a) => matchesFilter(a, filter) && (!q || a.label.toLowerCase().includes(q) || a.email.toLowerCase().includes(q)),
    );
  }, [accounts, filter, search]);

  const currentPage = Math.min(page, pageCountOf(filteredAccounts.length, PAGE_SIZE));
  const pagedAccounts = filteredAccounts.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  async function refreshOne(a: AccountDto) {
    setRefreshingId(a.id);
    try {
      await api.refreshAccount(a.id);
      toast.success("Account checked", a.label);
      await load();
    } catch (e) {
      toast.error(`Check failed for ${a.label}`, (e as Error).message);
    } finally {
      setRefreshingId(null);
    }
  }

  async function refreshAll() {
    setRefreshingAll(true);
    try {
      const { results } = await api.refreshAll();
      const failed = results.filter((r) => !r.ok).length;
      if (failed) toast.error("Check finished with errors", `${failed} of ${plural(results.length, "account")} failed.`);
      else toast.success("All enabled accounts checked", plural(results.length, "account"));
      await load();
    } catch (e) {
      toast.error("Could not check accounts", (e as Error).message);
    } finally {
      setRefreshingAll(false);
    }
  }

  async function toggleAccount(a: AccountDto, enabled: boolean) {
    setTogglingId(a.id);
    try {
      await api.updateAccount(a.id, { active: enabled });
      toast.success(
        enabled ? "Account enabled" : "Account disabled",
        enabled ? `${a.label} will be checked on the next worker tick.` : `${a.label} is excluded from worker checks and Dashboard.`,
      );
      await load();
    } catch (e) {
      toast.error("Could not update account", (e as Error).message);
    } finally {
      setTogglingId(null);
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
    const canExport = a.enabled && (a.status === "valid" || a.status === "expired");
    return (
      <>
        <Button
          size="sm"
          variant="outline"
          disabled={!a.enabled || refreshingId === a.id}
          onClick={() => void refreshOne(a)}
          aria-label={`Check ${a.label}`}
          title="Sign in / check account now"
        >
          <RefreshCw className={cn("size-3.5", refreshingId === a.id && "animate-spin")} />
          <span className="hidden xl:inline">Check</span>
        </Button>
        <Button size="sm" variant="secondary" disabled={!canExport || copyingId === a.id} onClick={() => void copyCookies(a)} title="Copy Cookie-Editor JSON to clipboard">
          {copiedId === a.id ? <Check className="size-3.5 text-brand" /> : <Copy className="size-3.5" />}
          {copiedId === a.id ? "Copied" : "Copy JSON"}
        </Button>
        <Button size="icon-sm" variant="ghost" disabled={!canExport} onClick={() => exportCookies(a)} aria-label={`Download cookie.json for ${a.label}`} title="Download cookie.json">
          <Download className="size-3.5" />
        </Button>
        {a.source === "ui" && (
          <Button size="sm" variant="ghost" onClick={() => setAccountDialog({ open: true, account: a })} aria-label={`Edit ${a.label}`} title="Edit account">
            <Pencil className="size-3.5" />
          </Button>
        )}
        <span className="mx-0.5 h-5 w-px bg-border" aria-hidden />
        <Switch
          checked={a.enabled}
          disabled={togglingId === a.id}
          onCheckedChange={(v) => void toggleAccount(a, v)}
          aria-label={a.enabled ? `Disable ${a.label}` : `Enable ${a.label}`}
          title={a.enabled ? "Enabled: click to disable" : "Disabled: click to enable"}
        />
      </>
    );
  }

  const statusCell = (a: AccountDto) => (a.enabled ? <StatusBadge status={a.status} /> : <Badge variant="outline">Disabled</Badge>);

  return (
    <div className="min-h-full">
      <PageHeader
        title="Accounts"
        subtitle={
          <span className="flex items-center gap-1.5">
            <span className={cn("live-dot", error && "live-dot-off")} aria-hidden />
            {error
              ? "Can't reach the server, retrying…"
              : accounts
                ? `${counts.active} active · ${counts.attention} attention · ${counts.pending} pending · updated ${timeAgo(loadedAt)}`
                : "Loading…"}
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" disabled={refreshingAll} onClick={() => void refreshAll()} title="Check all enabled accounts now">
              <RefreshCw className={cn("size-4", refreshingAll && "animate-spin")} />
              <span className="hidden sm:inline">{refreshingAll ? "Checking…" : "Check all"}</span>
            </Button>
            <Button variant="outline" onClick={() => setBulkOpen(true)}>
              <ListPlus className="size-4" />
              <span className="hidden sm:inline">Bulk add</span>
            </Button>
            <Button onClick={() => setAccountDialog({ open: true, account: null })}>
              <UserPlus className="size-4" />
              <span className="hidden sm:inline">Add account</span>
            </Button>
          </div>
        }
      />

      <main className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-6 sm:gap-6 sm:px-6 sm:py-8">
        {error && accounts && (
          <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-2.5 text-sm text-destructive">
            Showing data from {timeAgo(loadedAt)}. {error}
          </p>
        )}

        <AutoCheckSettingsCard />

        <Card>
          <CardHeader className="grid-cols-[minmax(0,1fr)] gap-3">
            <div>
              <CardTitle>Account management & check</CardTitle>
              <CardDescription>
                Manage credentials, bulk import <code className="font-mono text-xs">username|password</code>, and check session validity. Only active accounts appear on Dashboard.
              </CardDescription>
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <SegmentedFilter<Filter>
                label="Filter accounts"
                value={filter}
                onChange={setFilter}
                options={[
                  { value: "all", label: "All", count: counts.all },
                  { value: "active", label: "Active", count: counts.active },
                  { value: "attention", label: "Needs attention", count: counts.attention, tone: "alert" },
                  { value: "pending", label: "Pending", count: counts.pending },
                  { value: "no-session", label: "No session", count: counts.noSession },
                  { value: "disabled", label: "Disabled", count: counts.disabled },
                ]}
              />
              <SearchField value={search} onChange={setSearch} placeholder="Search name or username" className="sm:w-64" />
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {!accounts ? (
              <div className="flex flex-col gap-2">
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
              </div>
            ) : accounts.length === 0 ? (
              <div className="flex flex-col items-start gap-3 rounded-xl border border-dashed border-border px-5 py-6">
                <p className="text-sm text-muted-foreground">No accounts yet. Add one account or bulk import username|password lines.</p>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => setBulkOpen(true)}>
                    <ListPlus className="size-4" /> Bulk add
                  </Button>
                  <Button variant="outline" onClick={() => setAccountDialog({ open: true, account: null })}>
                    <UserPlus className="size-4" /> Add account
                  </Button>
                </div>
              </div>
            ) : filteredAccounts.length === 0 ? (
              <div className="flex flex-col items-start gap-2 rounded-xl border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">
                No accounts match this filter.
                {(search || filter !== "all") && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSearch("");
                      setFilter("all");
                    }}
                  >
                    Show all accounts
                  </Button>
                )}
              </div>
            ) : (
              <>
                <ul className="flex flex-col gap-3 md:hidden">
                  {pagedAccounts.map((a) => (
                    <li key={a.id} className={cn("rounded-xl border border-border bg-surface/60 p-3.5", !a.enabled && "opacity-70")}>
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
                      <div className="mt-3 flex flex-wrap items-center justify-end gap-1.5 border-t border-border/70 pt-3">{actionsFor(a)}</div>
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
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pagedAccounts.map((a) => (
                      <TableRow key={a.id} className={cn(!a.enabled && "text-muted-foreground")}>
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
                          <button
                            type="button"
                            onClick={() => onOpenAccount(a.id)}
                            title={`Open apps for ${a.label}`}
                            className="rounded text-sm font-medium tabular-nums outline-none hover:text-brand hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {plural(a.appCount, "app")}
                          </button>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1.5">{actionsFor(a)}</div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>

                <Pagination page={currentPage} total={filteredAccounts.length} onChange={setPage} size={PAGE_SIZE} noun="accounts" />
              </>
            )}
          </CardContent>
        </Card>

        {error && !accounts && (
          <p role="alert" className="text-sm text-destructive">
            Could not load accounts: {error}
          </p>
        )}
      </main>

      <AccountFormDialog
        open={accountDialog.open}
        onOpenChange={(open) => setAccountDialog((s) => ({ ...s, open }))}
        account={accountDialog.account}
        onSaved={load}
      />
      <BulkAccountDialog open={bulkOpen} onOpenChange={setBulkOpen} onSaved={load} />
    </div>
  );
}

import { useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AccessLog } from "@/components/AccessLog";
import { Pagination, pageCountOf, PAGE_SIZE } from "@/components/Pagination";
import { LogIn, ShieldCheck, RefreshCcw, Cookie, Search, FileText, Download, Copy } from "lucide-react";
import { api, type AccountDto, type RunDto, type TurnitinCdnHistoryDto } from "@/lib/api";
import { PageHeader } from "@/components/PageHeader";
import { toast } from "@/lib/toast";

function timeAgo(ts: number) {
  const s = Math.floor(Date.now() / 1000) - ts;
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

const KIND_META: Record<string, { label: string; icon: typeof LogIn; tone: string }> = {
  login: { label: "Login / refresh", icon: LogIn, tone: "text-brand" },
  check: { label: "Session check", icon: ShieldCheck, tone: "text-muted-foreground" },
  "apps-sync": { label: "App catalog sync", icon: RefreshCcw, tone: "text-highlight" },
  "item-fetch": { label: "Cookie fetch (Get)", icon: Cookie, tone: "text-success-foreground" },
};

const FILTERS: { key: string; label: string }[] = [
  { key: "all", label: "All" },
  { key: "item-fetch", label: "Cookie fetch" },
  { key: "login", label: "Login / refresh" },
  { key: "apps-sync", label: "App sync" },
  { key: "check", label: "Session check" },
];

export function LogsPage() {
  const [runs, setRuns] = useState<RunDto[] | null>(null);
  const [accounts, setAccounts] = useState<AccountDto[]>([]);
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [ip, setIp] = useState(""); // dipakai bersama tab login & pengambilan cookie
  const [cdn, setCdn] = useState<TurnitinCdnHistoryDto | null>(null);
  const [cdnLoading, setCdnLoading] = useState(false);
  const [cdnError, setCdnError] = useState<string | null>(null);
  const [cdnSearch, setCdnSearch] = useState("");
  const [cdnPage, setCdnPage] = useState(1);
  const [localUploadsPage, setLocalUploadsPage] = useState(1);
  async function loadCdn() {
    setCdnLoading(true);
    setCdnError(null);
    try {
      setCdn(await api.turnitinCdnHistory());
    } catch (e) {
      setCdnError((e as Error).message);
    } finally {
      setCdnLoading(false);
    }
  }
  async function load() {
    try {
      const [r, a] = await Promise.all([api.runs(1000), api.accounts()]);
      setRuns(r);
      setAccounts(a);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 10_000);
    return () => clearInterval(t);
  }, []);

  const labelFor = useMemo(() => {
    const m = new Map(accounts.map((a) => [a.id, a.label]));
    return (id: string) => m.get(id) ?? id;
  }, [accounts]);

  const filtered = useMemo(() => {
    if (!runs) return null;
    const q = search.trim().toLowerCase();
    return runs.filter((r) => {
      if (filter !== "all" && r.kind !== filter) return false;
      if (!q) return true;
      return labelFor(r.account_id).toLowerCase().includes(q) || (r.message ?? "").toLowerCase().includes(q);
    });
  }, [runs, filter, search, labelFor]);

  // dijepit di sini supaya halaman tetap valid kalau jumlah log menyusut
  const currentPage = Math.min(page, pageCountOf(filtered?.length ?? 0));
  const visible = filtered?.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const cdnFiltered = useMemo(() => {
    if (!cdn) return [];
    const q = cdnSearch.trim().toLowerCase();
    if (!q) return cdn.items;
    return cdn.items.filter(
      (it) =>
        it.fileName.toLowerCase().includes(q) ||
        it.accountLabel.toLowerCase().includes(q) ||
        (it.uploadedBy ?? "").toLowerCase().includes(q) ||
        (it.cdnUrl ?? "").toLowerCase().includes(q),
    );
  }, [cdn, cdnSearch]);
  const currentCdnPage = Math.min(cdnPage, pageCountOf(cdnFiltered.length));
  const visibleCdn = cdnFiltered.slice((currentCdnPage - 1) * PAGE_SIZE, currentCdnPage * PAGE_SIZE);
  const cdnLocalFiltered = useMemo(() => {
    if (!cdn) return [];
    const q = cdnSearch.trim().toLowerCase();
    if (!q) return cdn.localUploads;
    return cdn.localUploads.filter(
      (u) =>
        (u.message ?? "").toLowerCase().includes(q) ||
        (u.username ?? "").toLowerCase().includes(q) ||
        (u.account_label ?? "").toLowerCase().includes(q),
    );
  }, [cdn, cdnSearch]);
  const currentLocalPage = Math.min(localUploadsPage, pageCountOf(cdnLocalFiltered.length));
  const visibleLocal = cdnLocalFiltered.slice((currentLocalPage - 1) * PAGE_SIZE, currentLocalPage * PAGE_SIZE);

  return (
    <div className="min-h-full bg-background">
      <PageHeader title="Logs" subtitle="Dashboard access history, cookie fetches, and system activity." />

      <main className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6 sm:px-6 sm:py-8">
        <Tabs defaultValue="auth" onValueChange={(v) => { if (v === "turnitin-cdn" && !cdn && !cdnLoading) void loadCdn(); }}>
          <TabsList>
            <TabsTrigger value="auth">
              Sign-ins
            </TabsTrigger>
            <TabsTrigger value="cookie">
              Cookies
            </TabsTrigger>
            <TabsTrigger value="system">
              System
            </TabsTrigger>
            <TabsTrigger value="turnitin-cdn">
              Turnitin CDN
            </TabsTrigger>
          </TabsList>
          <TabsContent value="auth">
            <AccessLog type="auth" ip={ip} onIpChange={setIp} />
          </TabsContent>
          <TabsContent value="cookie">
            <AccessLog type="cookie" ip={ip} onIpChange={setIp} />
          </TabsContent>
          <TabsContent value="system">
            <Card className="shadow-panel">
              <CardHeader>
                <div className="flex flex-col gap-3">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input className="pl-8" placeholder="Search accounts or log messages…" value={search} onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }} />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {FILTERS.map((f) => (
                      <Button
                        key={f.key}
                        size="sm"
                        variant={filter === f.key ? "default" : "outline"}
                        onClick={() => {
                          setFilter(f.key);
                          setPage(1);
                        }}
                      >
                        {f.label}
                      </Button>
                    ))}
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {!filtered ? (
                  <div className="flex flex-col gap-2">
                    <Skeleton className="h-12 w-full" />
                    <Skeleton className="h-12 w-full" />
                    <Skeleton className="h-12 w-full" />
                  </div>
                ) : filtered.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No matching logs.</p>
                ) : (
                  <ul className="flex flex-col gap-1">
                    {visible!.map((r) => {
                      const meta = KIND_META[r.kind] ?? { label: r.kind, icon: ShieldCheck, tone: "text-muted-foreground" };
                      const Icon = meta.icon;
                      return (
                        <li key={r.id} className="flex items-start gap-3 rounded-xl border border-border/60 px-3 py-2.5">
                          <Icon className={`mt-0.5 size-4 shrink-0 ${meta.tone}`} />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5 text-sm">
                              <span className="font-medium text-foreground">{labelFor(r.account_id)}</span>
                              <Badge variant={r.ok ? "success" : "destructive"}>{meta.label}</Badge>
                              {!r.ok && <span className="text-xs text-destructive">failed</span>}
                            </div>
                            <p className="mt-0.5 truncate text-xs text-muted-foreground" title={r.message ?? ""}>
                              {r.message}
                            </p>
                          </div>
                          <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(r.at)}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {filtered && (
                  <div className="mt-3">
                    <Pagination page={currentPage} total={filtered.length} onChange={setPage} />
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
          <TabsContent value="turnitin-cdn">
            <Card className="shadow-panel">
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="relative min-w-0 flex-1">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      className="pl-8"
                      placeholder="Search CDN files, accounts, or uploader…"
                      value={cdnSearch}
                      onChange={(e) => {
                        setCdnSearch(e.target.value);
                        setCdnPage(1);
                        setLocalUploadsPage(1);
                      }}
                    />
                  </div>
                  <Button size="sm" variant="outline" disabled={cdnLoading} onClick={() => void loadCdn()}>
                    <RefreshCcw className={`size-3.5 ${cdnLoading ? "animate-spin" : ""}`} />
                    Refresh CDN
                  </Button>
                </div>
                {cdn && (
                  <div className="flex flex-wrap gap-1.5 pt-2">
                    {cdn.accounts.map((a) => (
                      <Badge key={a.accountId} variant={a.error ? "destructive" : "secondary"}>
                        {a.accountLabel}
                        {a.error
                          ? `: ${a.error}`
                          : ` · PPE ${a.ppePoints ?? "-"} pt · Turnitins.ai ${a.turnitinsaiPoints ?? "-"} pt`}
                      </Badge>
                    ))}
                  </div>
                )}
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {cdnError && <p className="text-sm text-destructive">{cdnError}</p>}
                {cdnLoading && !cdn ? (
                  <div className="flex flex-col gap-2">
                    <Skeleton className="h-12 w-full" />
                    <Skeleton className="h-12 w-full" />
                  </div>
                ) : !cdn || cdn.items.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No uploaded CDN documents found yet.</p>
                ) : (
                  <>
                    <ul className="flex flex-col gap-1.5">
                      {visibleCdn.map((it) => (
                        <li key={`${it.accountId}:${it.engine}:${it.id}`} className="flex flex-col gap-1.5 rounded-xl border border-border/60 px-3 py-2.5 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <FileText className="size-4 shrink-0 text-muted-foreground" />
                              <span className="truncate font-medium text-foreground">{it.fileName}</span>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <Badge variant="outline">{it.accountLabel}</Badge>
                              <Badge variant="secondary">{it.engine === "turnitinsai" ? "Turnitins.ai" : "PPE"}</Badge>
                              <Badge variant={it.status === "reviewed" ? "success" : it.status === "failed" ? "destructive" : "secondary"}>
                                {it.status === "reviewed" ? `${it.plagiarismPercentage}%` : it.status}
                              </Badge>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
                            <span>
                              {it.createdAt ? new Date(it.createdAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "-"}
                              {it.uploadedBy ? ` · uploaded via site by ${it.uploadedBy}` : " · portal upload"}
                            </span>
                            {it.cdnUrl ? (
                              <div className="flex items-center gap-1.5">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    void navigator.clipboard.writeText(it.cdnUrl!);
                                    toast.success("CDN URL copied");
                                  }}
                                >
                                  <Copy className="size-3.5" />
                                  Copy CDN
                                </Button>
                                <Button size="sm" variant="outline" onClick={() => window.open(it.cdnUrl!, "_blank")}>
                                  <Download className="size-3.5" />
                                  Download
                                </Button>
                              </div>
                            ) : (
                              <span>CDN file pending</span>
                            )}
                          </div>
                          {it.cdnUrl && (
                            <div className="truncate font-mono text-[11px] text-muted-foreground" title={it.cdnUrl}>
                              {it.cdnUrl}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                    <Pagination page={currentCdnPage} total={cdnFiltered.length} onChange={setCdnPage} />
                  </>
                )}
                {cdn && cdn.localUploads.length > 0 && (
                  <div className="flex flex-col gap-1.5 border-t border-border pt-3">
                    <div className="text-xs font-medium text-muted-foreground">Website upload log</div>
                    <ul className="flex flex-col gap-1">
                      {visibleLocal.map((u) => (
                        <li key={u.id} className="flex items-center justify-between gap-2 rounded-lg border border-border/50 px-2.5 py-1.5 text-xs">
                          <span className="truncate">
                            <strong>{u.username ?? "?"}</strong> · {u.account_label ?? u.account_id ?? "-"} · {u.message ?? "-"}
                          </span>
                          <Badge variant={u.ok ? "success" : "destructive"}>{u.ok ? "ok" : "failed"}</Badge>
                        </li>
                      ))}
                    </ul>
                    <Pagination page={currentLocalPage} total={cdnLocalFiltered.length} onChange={setLocalUploadsPage} />
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        {error && <p className="text-sm text-destructive">{error}</p>}
      </main>
    </div>
  );
}

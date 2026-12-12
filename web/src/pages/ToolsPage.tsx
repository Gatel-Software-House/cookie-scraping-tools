import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowUp,
  BookOpen,
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  EyeOff,
  ExternalLink,
  FileSearch,
  FileText,
  Globe,
  ImagePlus,
  KeyRound,
  Languages,
  Lightbulb,
  MessageSquareText,
  PenLine,
  Plus,
  Pin,
  Presentation,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  SpellCheck,
  Trash2,
  X,
} from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { AccountPicker, EmptyState, SearchField } from "@/components/filters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsCount, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  api,
  type AccountDto,
  type PpeApiKeyDto,
  type PpeChatFileDto,
  type PpeChatHistoryItemDto,
  type PpeChatMessageDto,
  type PpeGrammarResultDto,
  type PpeLanguageDto,
  type PpeParaphraseResultDto,
  type PpePresentationLimitsDto,
  type PpePresentationProjectDto,
} from "@/lib/api";
import { useIsAdmin } from "@/lib/me";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { buildGatewayDailyUsage, isGatewaySuccess, summarizeGatewayLogs } from "@/lib/gateway";
import {
  formatAskUserAnswer,
  looksLikeAskUser,
  parseAskUser,
  type AskUserEnvelope,
  type AskUserQuestion,
} from "@/lib/askUser";

const Markdown = lazy(() => import("@/components/Markdown").then((module) => ({ default: module.Markdown })));

type ToolId =
  | "chat"
  | "coding"
  | "grammar"
  | "paraphrase"
  | "presentation"
  | "research"
  | "similarity"
  | "translate";

interface ToolDef {
  id: ToolId;
  name: string;
  description: string;
  icon: typeof Sparkles;
  isNew?: boolean;
  /** Tidak dirender untuk role "user"; API-nya juga ditolak server. */
  adminOnly?: boolean;
  ppeUrl: string;
}

const TOOLS: ToolDef[] = [
  { id: "chat", name: "AI Chat Assistant", description: "Asisten AI serbaguna", icon: MessageSquareText, ppeUrl: "https://ppe.premiumportal.id/dashboard/chat" },
  { id: "coding", name: "Coding Portal", description: "Multi-model, Satu API Key (admin)", icon: Code2, isNew: true, adminOnly: true, ppeUrl: "https://ppe.premiumportal.id/dashboard/ai-gateway" },
  { id: "grammar", name: "Grammar Checker", description: "Koreksi tata bahasa", icon: SpellCheck, ppeUrl: "https://ppe.premiumportal.id/dashboard/grammar-checker" },
  { id: "paraphrase", name: "Paraphraser", description: "Tulis ulang teks dengan AI", icon: PenLine, ppeUrl: "https://ppe.premiumportal.id/dashboard/paraphrase" },
  { id: "presentation", name: "Presentation Maker", description: "Buat presentasi dengan AI", icon: Presentation, ppeUrl: "https://ppe.premiumportal.id/dashboard/presentation" },
  { id: "research", name: "Research Assistant", description: "Journal, Paper & Citations", icon: BookOpen, ppeUrl: "https://ppe.premiumportal.id/dashboard/citation-chat" },
  { id: "similarity", name: "Similarity Checker", description: "Cek Plagiarisme tulisan", icon: FileSearch, ppeUrl: "https://ppe.premiumportal.id/dashboard/similarity-checker" },
  { id: "translate", name: "Translation Workspace", description: "Semua tools terjemahan", icon: Languages, ppeUrl: "https://ppe.premiumportal.id/dashboard/file-translator" },
];

async function copyText(text: string, label: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success("Copied", label);
  } catch {
    toast.error("Could not copy", "Clipboard access was blocked.");
  }
}

// ---------- Coding Portal (AI Gateway) ----------
const EXPIRY_OPTIONS = ["1 day", "1 week", "1 month", "1 year"] as const;
const localDateInput = (date: Date) => {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};
const fmtDate = (v: unknown) => {
  if (!v) return null;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString(undefined, { dateStyle: "medium" });
};
const fmtDateTime = (v: unknown) => {
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? "–" : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
};
/** 10_637_888 -> "10.6M" supaya kuota token terbaca dalam satu kartu. */
const fmtTokens = (n: number) => {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(n);
};
/** API keys stay readable only after an explicit reveal. */
const maskKey = (key: string) => (key.length <= 8 ? "•".repeat(key.length) : `${key.slice(0, 4)}••••••••${key.slice(-4)}`);
function CodingPortalPanel({ accountId }: { accountId: string }) {
  const [keys, setKeys] = useState<PpeApiKeyDto[] | null>(null);
  const [summary, setSummary] = useState<Record<string, unknown> | null>(null);
  const [logs, setLogs] = useState<Record<string, unknown>[] | null>(null);
  const [usageLogs, setUsageLogs] = useState<Record<string, unknown>[]>([]);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [logsPage, setLogsPage] = useState(1);
  const [logsPagination, setLogsPagination] = useState<{ page: number; totalPages: number; total: number } | null>(null);
  const [dateRange, setDateRange] = useState(() => {
    const to = new Date();
    const from = new Date(to);
    from.setDate(from.getDate() - 6);
    return { from: localDateInput(from), to: localDateInput(to) };
  });
  const [metric, setMetric] = useState<"requests" | "tokens">("tokens");
  const [logSearch, setLogSearch] = useState("");
  const [usageRefresh, setUsageRefresh] = useState(0);
  const [tab, setTab] = useState("keys");
  const [loading, setLoading] = useState(false);
  const [label, setLabel] = useState("");
  const [limitTime, setLimitTime] = useState<string>("1 month");
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [kRes, sRes, lRes] = await Promise.allSettled([
        api.ppeGatewayKeys(accountId),
        api.ppeGatewaySummary(accountId),
        api.ppeGatewayLogs(accountId, logsPage, 10),
      ]);
      if (kRes.status === "fulfilled") setKeys(kRes.value.items);
      else toast.error("Failed to load API keys", kRes.reason instanceof Error ? kRes.reason.message : "Unknown error");
      if (sRes.status === "fulfilled") setSummary(sRes.value.summary);
      if (lRes.status === "fulfilled") {
        setLogs(lRes.value.items);
        setLogsPagination(lRes.value.pagination ?? null);
        setLogsError(null);
      } else {
        setLogsError(lRes.reason instanceof Error ? lRes.reason.message : "Unknown error");
        setLogs((current) => current ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [accountId, logsPage]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setLogsPage(1);
    setLogSearch("");
  }, [accountId]);

  function refreshUsage() {
    setUsageRefresh((version) => version + 1);
    void load();
  }

  useEffect(() => {
    let active = true;
    const loadUsageRange = async () => {
      const dates = buildGatewayDailyUsage([], dateRange.from, dateRange.to);
      if (!dates.length) {
        setUsageLogs([]);
        setAnalyticsLoading(false);
        setAnalyticsError("Choose a valid date range of up to 30 days.");
        return;
      }
      const monthStart = localDateInput(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
      const historyFrom = dateRange.from < monthStart ? dateRange.from : monthStart;
      setUsageLogs([]);
      setAnalyticsLoading(true);
      setAnalyticsError(null);
      const collected: Record<string, unknown>[] = [];
      try {
        let page = 1;
        let totalPages = 1;
        do {
          const result = await api.ppeGatewayLogs(accountId, page, 50);
          if (!active) return;
          collected.push(...result.items);
          totalPages = result.pagination?.totalPages ?? page;
          const oldest = result.items.reduce<number>((time, item) => {
            const value = new Date(String(item.createdAt ?? item.created_at ?? "")).getTime();
            return Number.isFinite(value) ? Math.min(time, value) : time;
          }, Number.POSITIVE_INFINITY);
          const from = new Date(`${historyFrom}T00:00:00`).getTime();
          if (oldest < from || result.items.length === 0) break;
          page += 1;
        } while (page <= totalPages);
        if (active) {
          setUsageLogs(collected);
          setAnalyticsError(null);
        }
      } catch (error) {
        if (active) {
          setUsageLogs([]);
          setAnalyticsError(error instanceof Error ? error.message : "Unknown error");
          toast.error("Failed to load usage history", error instanceof Error ? error.message : "Unknown error");
        }
      } finally {
        if (active) setAnalyticsLoading(false);
      }
    };
    void loadUsageRange();
    return () => { active = false; };
  }, [accountId, dateRange.from, dateRange.to, usageRefresh]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!label.trim()) return;
    setCreating(true);
    try {
      const isUnlimit = limitTime === "unlimited";
      await api.ppeGatewayCreateKey(accountId, { label: label.trim(), isUnlimit, limitTime: isUnlimit ? undefined : limitTime });
      setLabel("");
      setTab("keys");
      toast.success("API key created", "Copy it now — store it in your editor's settings.");
      await load();
    } catch (err) {
      toast.error("Create failed", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(publicId: string) {
    setDeletingId(publicId);
    try {
      await api.ppeGatewayDeleteKey(accountId, publicId);
      setKeys((prev) => prev?.filter((k) => k.publicId !== publicId) ?? null);
      setConfirmId(null);
      toast.success("API key revoked");
    } catch (err) {
      toast.error("Delete failed", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setDeletingId(null);
    }
  }

  async function copyKey(k: PpeApiKeyDto) {
    try {
      await navigator.clipboard.writeText(k.key);
      setCopiedId(k.publicId);
      window.setTimeout(() => setCopiedId((id) => (id === k.publicId ? null : id)), 1600);
      toast.success("Copied", k.label);
    } catch {
      toast.error("Could not copy", "Clipboard access was blocked.");
    }
  }

  function toggleReveal(id: string) {
    setRevealed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const unlimitedCount = keys?.filter((k) => k.rules?.isUnlimit).length ?? 0;
  /**
   * Ringkasan kuota gateway: bentuknya `{totalUsed,totalLimit,resetAt,models[]}`.
   * Tampilkan pemakaian jendela pendek + reset berikutnya, bukan angka mentah.
   */
  const quota = (() => {
    const used = Number(summary?.totalUsed);
    const limit = Number(summary?.totalLimit);
    if (!Number.isFinite(used) || !Number.isFinite(limit) || limit <= 0) return null;
    return { pct: Math.min(100, Math.round((used / limit) * 100)), used, limit, resetAt: summary?.resetAt ?? null };
  })();
  const summaryPeriod = Number(summary?.resetInterval);
  const summaryPeriodLabel = Number.isFinite(summaryPeriod) && summaryPeriod > 0
    ? `Current ${summaryPeriod >= 24 ? `${summaryPeriod / 24}-day` : `${summaryPeriod}-hour`} quota`
    : "Current quota usage";
  const secondary = summary?.secondary as Record<string, unknown> | undefined;
  const secondaryUsed = Number(secondary?.totalUsed);
  const secondaryLimit = Number(secondary?.totalLimit);
  const secondaryQuota = Number.isFinite(secondaryUsed) && Number.isFinite(secondaryLimit) && secondaryLimit > 0
    ? { used: secondaryUsed, limit: secondaryLimit, pct: Math.min(100, Math.round((secondaryUsed / secondaryLimit) * 100)), resetAt: secondary?.resetAt }
    : null;
  const currentMonthStart = localDateInput(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const monthLogs = usageLogs.filter((row) => {
    const timestamp = new Date(String(row.createdAt ?? row.created_at ?? "")).getTime();
    return Number.isFinite(timestamp) && localDateInput(new Date(timestamp)) >= currentMonthStart;
  });
  const monthlyTokens = summarizeGatewayLogs(monthLogs).tokens;
  const rangeLogs = usageLogs.filter((row) => {
    const timestamp = new Date(String(row.createdAt ?? row.created_at ?? "")).getTime();
    if (!Number.isFinite(timestamp)) return false;
    const date = localDateInput(new Date(timestamp));
    return date >= dateRange.from && date <= dateRange.to;
  });
  const logMetrics = summarizeGatewayLogs(rangeLogs);
  const dailyUsage = buildGatewayDailyUsage(rangeLogs, dateRange.from, dateRange.to);
  const maxDailyValue = Math.max(1, ...dailyUsage.map((day) => day[metric]));
  const successRate = rangeLogs.length ? Math.round((logMetrics.successful / rangeLogs.length) * 100) : null;
  const modelUsage: Record<string, unknown>[] = Array.isArray(summary?.models)
    ? summary.models as Record<string, unknown>[]
    : [...logMetrics.byModel].map(([model, usage]) => ({ model, used: usage.tokens, limit: 0, requests: usage.requests }));
  const filteredLogs = (logs ?? []).filter((row) => {
    const key = row.apiKey as { label?: string } | undefined;
    const query = logSearch.trim().toLowerCase();
    const searchable = [row.model, row.endpoint, row.status, key?.label].filter(Boolean).join(" ").toLowerCase();
    return !query || searchable.includes(query);
  });
  const rangeValid = dailyUsage.length > 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-3 rounded-2xl border border-border/70 bg-soft/50 px-4 py-3 text-sm text-soft-foreground">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" />
        <p>
          <span className="font-semibold">Admin only.</span> This panel issues Coding Portal API keys for the account's
          subscription. User accounts can't see or call it.
        </p>
      </div>

      <div className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <div className="text-sm font-semibold">Usage</div>
          <p className="text-xs text-muted-foreground">Requests and tokens recorded in the selected period. Maximum 30 days.</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-xs text-muted-foreground">From
            <Input aria-label="Usage from date" type="date" value={dateRange.from} max={dateRange.to} onChange={(event) => setDateRange((range) => ({ ...range, from: event.target.value }))} />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">To
            <Input aria-label="Usage to date" type="date" value={dateRange.to} min={dateRange.from} max={localDateInput(new Date())} onChange={(event) => setDateRange((range) => ({ ...range, to: event.target.value }))} />
          </label>
          <Button variant="outline" size="icon-sm" aria-label="Refresh Coding Portal" onClick={refreshUsage} disabled={loading || analyticsLoading}>
            <RefreshCw className={cn("size-4", loading && "animate-spin")} />
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card variant="inset" className="gap-1 px-4 py-3.5">
          <div className="text-xs font-medium text-muted-foreground">Total requests</div>
          <div className="text-2xl font-semibold tabular-nums">{analyticsLoading && !usageLogs.length ? "…" : logMetrics.requests.toLocaleString()}</div>
          <div className="text-xs text-muted-foreground">Selected date range</div>
        </Card>
        <Card variant="inset" className="gap-1 px-4 py-3.5">
          <div className="text-xs font-medium text-muted-foreground">Total tokens</div>
          <div className="text-2xl font-semibold tabular-nums">{analyticsLoading && !usageLogs.length ? "…" : fmtTokens(logMetrics.tokens)}</div>
          <div className="text-xs text-muted-foreground">Selected date range</div>
        </Card>
        <Card variant="inset" className="gap-1 px-4 py-3.5">
          <div className="text-xs font-medium text-muted-foreground">Success rate</div>
          <div className="text-2xl font-semibold tabular-nums">{successRate === null ? "–" : `${successRate}%`}</div>
          <div className="text-xs text-muted-foreground">{logMetrics.successful.toLocaleString()} successful requests</div>
        </Card>
        <Card variant="inset" className="gap-1 px-4 py-3.5">
          <div className="flex items-baseline justify-between gap-2"><span className="text-xs font-medium text-muted-foreground">{summaryPeriodLabel}</span><span className="text-xs tabular-nums text-muted-foreground">{quota ? `${quota.pct}%` : "–"}</span></div>
          <div className="text-2xl font-semibold tabular-nums">{quota ? `${fmtTokens(quota.used)} / ${fmtTokens(quota.limit)}` : "–"}</div>
          {quota && <Progress value={quota.pct} className="h-1.5" />}
          <div className="text-xs text-muted-foreground">{quota ? `Resets ${fmtDateTime(quota.resetAt)} · ${fmtTokens(monthlyTokens)} tokens this month` : analyticsError ? "Usage history unavailable" : analyticsLoading ? "Loading usage…" : "Quota unavailable"}</div>
        </Card>
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
        <Card variant="inset" className="gap-4 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-sm">Daily usage</CardTitle>
              <CardDescription className="mt-1">{rangeValid ? `${fmtDate(dateRange.from)} – ${fmtDate(dateRange.to)}` : "Choose a valid range up to 30 days."}</CardDescription>
            </div>
            <div className="flex gap-1 rounded-full bg-muted p-1">
              {(["requests", "tokens"] as const).map((value) => (
                <Button key={value} size="sm" variant={metric === value ? "secondary" : "ghost"} onClick={() => setMetric(value)}>{value === "requests" ? "Requests" : "Tokens"}</Button>
              ))}
            </div>
          </div>
          {!rangeValid ? <p className="py-12 text-center text-sm text-muted-foreground">Date range must be valid and no longer than 30 days.</p> : (
            <div className="flex h-56 items-end gap-1 overflow-x-auto border-b border-border/70 px-1 pt-4" role="img" aria-label={`Daily ${metric} bar chart`}>
              {dailyUsage.map((day) => {
                const value = day[metric];
                const height = value ? Math.max(3, (value / maxDailyValue) * 100) : 0;
                return <div key={day.date} className="group relative flex h-full min-w-5 flex-1 flex-col justify-end" title={`${fmtDate(day.date)}: ${metric === "tokens" ? fmtTokens(value) : value.toLocaleString()} ${metric}`}>
                  <div className="mx-auto w-full max-w-10 rounded-t-md bg-primary/80 transition-[height] group-hover:bg-primary" style={{ height: `${height}%` }} />
                  <span className="mt-2 truncate text-center text-[10px] text-muted-foreground">{new Date(`${day.date}T12:00:00`).toLocaleDateString(undefined, { day: "2-digit", month: "short" })}</span>
                </div>;
              })}
            </div>
          )}
        </Card>
        <Card variant="inset" className="gap-4 p-4">
          <div className="flex items-center justify-between gap-2"><CardTitle className="text-sm">Per model</CardTitle><Badge variant="soft">{modelUsage.length} models</Badge></div>
          {modelUsage.length ? <ul className="space-y-4">{modelUsage.map((model, index) => {
            const name = String(model.model ?? model.name ?? `Model ${index + 1}`);
            const used = Number(model.used ?? model.totalUsed ?? 0);
            const limit = Number(model.limit ?? model.totalLimit ?? 0);
            const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
            const weekly = model.secondary as Record<string, unknown> | undefined;
            const weeklyUsed = Number(weekly?.used);
            const weeklyLimit = Number(weekly?.limit);
            const weeklyPct = weeklyLimit > 0 ? Math.min(100, Math.round((weeklyUsed / weeklyLimit) * 100)) : 0;
            return <li key={name} className="space-y-1.5"><div className="flex justify-between gap-2 text-xs"><span className="truncate font-medium">{name}</span><span className="tabular-nums">{limit > 0 ? `${pct}%` : fmtTokens(used)}</span></div>{limit > 0 && <Progress value={pct} className="h-1.5" />}<div className="text-[11px] text-muted-foreground">{fmtTokens(used)} tokens{limit > 0 ? ` / ${fmtTokens(limit)}` : ""}{model.requests != null ? ` · ${Number(model.requests).toLocaleString()} requests` : ""}</div>{weeklyLimit > 0 && <><div className="flex justify-between gap-2 text-[11px] text-muted-foreground"><span>7-day quota</span><span>{fmtTokens(weeklyUsed)} / {fmtTokens(weeklyLimit)}</span></div><Progress value={weeklyPct} className="h-1" /></>}</li>;
          })}</ul> : <EmptyState title="No model usage" hint="Model usage will appear after gateway requests are made." />}
        </Card>
      </div>

      {secondaryQuota && <Card variant="inset" className="gap-3 p-4">
        <div className="flex items-center justify-between gap-2"><div><CardTitle className="text-sm">Overall quota</CardTitle><CardDescription className="mt-1">Secondary quota period</CardDescription></div><Badge variant="soft">{secondaryQuota.pct}% used</Badge></div>
        <div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1.5"><div className="flex justify-between text-xs"><span>Token limit</span><span>{fmtTokens(secondaryQuota.used)} / {fmtTokens(secondaryQuota.limit)}</span></div><Progress value={secondaryQuota.pct} /></div><div className="text-xs text-muted-foreground">Resets {fmtDateTime(secondaryQuota.resetAt)}</div></div>
      </Card>}

      <div className="grid gap-3 sm:grid-cols-2">
        <Card variant="inset" className="gap-1 px-4 py-3.5">
          <div className="text-xs font-medium text-muted-foreground">Active API keys</div>
          <div className="text-2xl font-semibold tabular-nums">{keys === null ? "–" : keys.length}</div>
        </Card>
        <Card variant="inset" className="gap-1 px-4 py-3.5">
          <div className="text-xs font-medium text-muted-foreground">Unlimited keys</div>
          <div className="text-2xl font-semibold tabular-nums">{keys === null ? "–" : unlimitedCount}</div>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Create API key</CardTitle>
          <CardDescription>One key works with every model behind the Coding Portal gateway.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1 space-y-1.5">
              <Label htmlFor="gw-label">Label</Label>
              <Input
                id="gw-label"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                maxLength={80}
                placeholder="e.g. VS Code, Cursor, CI pipeline"
              />
            </div>
            <div className="w-full space-y-1.5 sm:w-44">
              <Label>Expiry</Label>
              <Select value={limitTime} onValueChange={setLimitTime}>
                <SelectTrigger aria-label="Key expiry">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EXPIRY_OPTIONS.map((o) => (
                    <SelectItem key={o} value={o}>
                      {o}
                    </SelectItem>
                  ))}
                  <SelectItem value="unlimited">Unlimited</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button type="submit" disabled={creating || !label.trim()}>
              <Plus className="size-4" />
              {creating ? "Creating…" : "Create key"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="text-base">Keys &amp; activity</CardTitle>
            <CardDescription>Keys stay hidden until you reveal them. Revoking is immediate.</CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={refreshUsage} disabled={loading || analyticsLoading}>
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
            Refresh
          </Button>
        </CardHeader>
        <CardContent>
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="max-w-full overflow-x-auto">
              <TabsTrigger value="keys">
                API keys {keys !== null && <TabsCount>{keys.length}</TabsCount>}
              </TabsTrigger>
              <TabsTrigger value="logs">
                Request history {logsPagination !== null && <TabsCount>{logsPagination.total.toLocaleString()}</TabsCount>}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="keys">
              {!keys ? (
                <Skeleton className="h-24 w-full" />
              ) : keys.length === 0 ? (
                <EmptyState
                  title="No API keys yet"
                  hint="Create one above. Every key can call all gateway models, so name it after the tool that will use it."
                />
              ) : (
                <ul className="flex flex-col divide-y divide-border/60">
                  {keys.map((k) => {
                    const shown = revealed.has(k.publicId);
                    const confirming = confirmId === k.publicId;
                    return (
                      <li key={k.publicId} className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                          <div className="flex min-w-0 items-center gap-2">
                            <KeyRound className="size-4 shrink-0 text-brand" />
                            <span className="truncate font-medium">{k.label}</span>
                            <Badge variant={k.rules?.isUnlimit ? "soft" : "outline"}>
                              {k.rules?.isUnlimit ? "Unlimited" : k.rules?.limitTime ?? "Limited"}
                            </Badge>
                          </div>
                          <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                            <code className="truncate font-mono">{shown ? k.key : maskKey(k.key)}</code>
                            {k.createdAt && <span className="shrink-0">· created {fmtDate(k.createdAt)}</span>}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {confirming ? (
                            <>
                              <span className="text-xs text-destructive">Revoke this key?</span>
                              <Button
                                size="sm"
                                variant="destructive"
                                disabled={deletingId === k.publicId}
                                onClick={() => void handleDelete(k.publicId)}
                              >
                                {deletingId === k.publicId ? "Revoking…" : "Revoke"}
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => setConfirmId(null)}>
                                Cancel
                              </Button>
                            </>
                          ) : (
                            <>
                              <Button size="icon-sm" variant="ghost" aria-label={shown ? "Hide key" : "Reveal key"} onClick={() => toggleReveal(k.publicId)}>
                                {shown ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                              </Button>
                              <Button size="sm" variant="outline" onClick={() => void copyKey(k)} aria-label={`Copy ${k.label}`}>
                                {copiedId === k.publicId ? <Check className="size-3.5 text-success-foreground" /> : <Copy className="size-3.5" />}
                                {copiedId === k.publicId ? "Copied" : "Copy"}
                              </Button>
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                aria-label={`Revoke ${k.label}`}
                                onClick={() => setConfirmId(k.publicId)}
                              >
                                <Trash2 className="size-4 text-destructive" />
                              </Button>
                            </>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </TabsContent>
            <TabsContent value="logs">
              {logsError ? (
                <EmptyState title="Could not load request history" hint={logsError} />
              ) : !logs ? (
                <Skeleton className="h-24 w-full" />
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs text-muted-foreground">{logsPagination?.total.toLocaleString() ?? logs.length} request records · latest page first</p>
                    <Input aria-label="Search request history" placeholder="Search model, endpoint, key, status…" value={logSearch} onChange={(event) => setLogSearch(event.target.value)} className="sm:max-w-xs" />
                  </div>
                  {!filteredLogs.length ? <EmptyState title={logs.length ? "No matching requests" : "No requests yet"} hint={logs.length ? "Try changing date range or search terms." : "Gateway calls from your editor appear here once you use a key."} /> : (
                    <div className="overflow-x-auto rounded-xl border border-border/70">
                      <table className="w-full min-w-[720px] text-left text-sm">
                        <thead className="bg-muted/60 text-xs text-muted-foreground"><tr><th className="px-3 py-2.5 font-medium">Date</th><th className="px-3 py-2.5 font-medium">Model</th><th className="px-3 py-2.5 font-medium">Endpoint</th><th className="px-3 py-2.5 font-medium">API key</th><th className="px-3 py-2.5 text-right font-medium">Input / output</th><th className="px-3 py-2.5 text-right font-medium">Duration</th><th className="px-3 py-2.5 text-right font-medium">Status</th></tr></thead>
                        <tbody className="divide-y divide-border/60">{filteredLogs.map((row, index) => {
                          const key = row.apiKey as { label?: string } | undefined;
                          const input = Number(row.inputTokens ?? 0);
                          const output = Number(row.outputTokens ?? 0);
                          const duration = Number(row.durationMs);
                          return <tr key={String(row.publicId ?? row.id ?? index)} className="hover:bg-muted/30">
                            <td className="whitespace-nowrap px-3 py-2.5 text-xs text-muted-foreground">{fmtDateTime(row.createdAt ?? row.created_at)}</td>
                            <td className="max-w-48 truncate px-3 py-2.5 font-medium" title={String(row.model ?? "Unknown")}>{String(row.model ?? "Unknown")}</td>
                            <td className="px-3 py-2.5 text-xs">{String(row.endpoint ?? "–")}{row.stream === true ? " · stream" : ""}</td>
                            <td className="max-w-36 truncate px-3 py-2.5 text-xs" title={key?.label}>{key?.label ?? "–"}</td>
                            <td className="whitespace-nowrap px-3 py-2.5 text-right text-xs tabular-nums">{input.toLocaleString()} / {output.toLocaleString()}</td>
                            <td className="whitespace-nowrap px-3 py-2.5 text-right text-xs tabular-nums">{Number.isFinite(duration) ? `${(duration / 1000).toFixed(1)}s` : "–"}</td>
                            <td className="px-3 py-2.5 text-right"><Badge variant={isGatewaySuccess(row.status ?? row.statusCode) ? "soft" : "destructive"}>{String(row.status ?? row.statusCode ?? "unknown")}</Badge></td>
                          </tr>;
                        })}</tbody>
                      </table>
                    </div>
                  )}
                  {logsPagination && logsPagination.totalPages > 1 && <div className="flex items-center justify-between"><span className="text-xs text-muted-foreground">Page {logsPagination.page} of {logsPagination.totalPages}</span><div className="flex gap-2"><Button variant="outline" size="sm" disabled={logsPage <= 1 || loading} onClick={() => setLogsPage((page) => page - 1)}>Previous</Button><Button variant="outline" size="sm" disabled={logsPage >= logsPagination.totalPages || loading} onClick={() => setLogsPage((page) => page + 1)}>Next</Button></div></div>}
                </div>
              )}
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}
// ---------- Translation Workspace ----------
interface TranslateHistoryItem {
  id?: string;
  title?: string;
  textFrom?: string;
  textTo?: string;
  languageFrom?: string;
  languageFromName?: string;
  languageToName?: string;
  createdAt?: string;
}
function TranslationPanel({ accountId }: { accountId: string }) {
  const [languages, setLanguages] = useState<PpeLanguageDto[]>([]);
  const [sourceLang, setSourceLang] = useState("auto");
  const [targetLang, setTargetLang] = useState("id");
  const [text, setText] = useState("");
  const [output, setOutput] = useState("");
  const [translating, setTranslating] = useState(false);
  const [history, setHistory] = useState<TranslateHistoryItem[] | null>(null);
  const loadHistory = useCallback(async () => {
    try {
      const res = await api.ppeTranslateHistory(accountId);
      setHistory(res.items as unknown as TranslateHistoryItem[]);
    } catch {
      setHistory([]);
    }
  }, [accountId]);
  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    void api.ppeTranslateLanguages(accountId).then((res) => {
      const list = [...(res.languages.populars ?? []), ...(res.languages.all ?? []), ...(res.languages.languages ?? [])];
      const unique = Array.from(new Map(list.map((l) => [l.slug, l])).values());
      setLanguages(unique);
    }).catch(() => {});
  }, [accountId]);

  async function handleTranslate() {
    if (!text.trim()) return;
    setTranslating(true);
    try {
      const res = await api.ppeTranslateText(accountId, { text: text.trim(), sourceLang, targetLang });
      setOutput(res.translation.textTo ?? "");
      toast.success("Translated");
      void loadHistory();
    } catch (err) {
      toast.error("Translation failed", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setTranslating(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Translation Workspace</CardTitle>
        <CardDescription>Translate text instantly using PPE Translation.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={sourceLang} onValueChange={setSourceLang}>
            <SelectTrigger className="w-44"><SelectValue placeholder="Source" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">Auto-detect</SelectItem>
              {languages.map((l) => <SelectItem key={`s-${l.slug}`} value={l.slug}>{l.name}</SelectItem>)}
              {languages.length === 0 && (
                <>
                  <SelectItem value="en">English</SelectItem>
                  <SelectItem value="id">Indonesian</SelectItem>
                </>
              )}
            </SelectContent>
          </Select>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              if (sourceLang !== "auto") {
                const prev = sourceLang;
                setSourceLang(targetLang);
                setTargetLang(prev);
              }
            }}
            aria-label="Swap languages"
          >
            <ArrowLeftRight className="size-4" />
          </Button>
          <Select value={targetLang} onValueChange={setTargetLang}>
            <SelectTrigger className="w-44"><SelectValue placeholder="Target" /></SelectTrigger>
            <SelectContent>
              {languages.map((l) => <SelectItem key={`t-${l.slug}`} value={l.slug}>{l.name}</SelectItem>)}
              {languages.length === 0 && (
                <>
                  <SelectItem value="id">Indonesian</SelectItem>
                  <SelectItem value="en">English</SelectItem>
                </>
              )}
            </SelectContent>
          </Select>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <Textarea rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder="Enter text to translate…" />
          <div className="relative">
            <Textarea rows={7} readOnly value={output} placeholder="Translation appears here…" className="bg-muted/40" />
            {output && (
              <Button variant="outline" size="sm" className="absolute right-2 bottom-2" onClick={() => void copyText(output, "Translation")}>
                <Copy className="size-3.5" />
                Copy
              </Button>
            )}
          </div>
        </div>

        <div className="flex justify-end">
          <Button onClick={() => void handleTranslate()} disabled={translating || !text.trim()}>
            <Languages className="size-4" />
            {translating ? "Translating…" : "Translate"}
          </Button>
        </div>
        <div className="border-t border-border/60 pt-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">History</span>
            <button
              type="button"
              onClick={() => void loadHistory()}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <RefreshCw className="size-3" />
              Refresh
            </button>
          </div>
          {!history ? (
            <Skeleton className="h-16 w-full" />
          ) : history.length === 0 ? (
            <p className="py-2 text-xs text-muted-foreground">No translations yet.</p>
          ) : (
            <ul className="max-h-64 divide-y divide-border/50 overflow-y-auto">
              {history.map((item) => (
                <li key={item.id} className="group flex items-center gap-2 py-2 text-sm">
                  <button
                    type="button"
                    onClick={() => {
                      setText(item.textFrom ?? "");
                      setOutput(item.textTo ?? "");
                      if (item.languageFrom) setSourceLang(item.languageFrom);
                    }}
                    className="min-w-0 flex-1 text-left"
                    title="Open in editor"
                  >
                    <div className="truncate font-medium">{item.title || item.textFrom || "Untitled"}</div>
                    <div className="truncate text-[11px] text-muted-foreground">
                      {item.languageFromName ?? "Auto"} → {item.languageToName ?? "–"}
                      {item.createdAt ? ` · ${fmtDate(item.createdAt)}` : ""}
                    </div>
                  </button>
                  {item.id && (
                    <button
                      type="button"
                      onClick={() => {
                        void api
                          .ppeTranslateDelete(accountId, item.id!)
                          .then(() => setHistory((prev) => prev?.filter((x) => x.id !== item.id) ?? null))
                          .catch((err: Error) => toast.error("Delete failed", err.message));
                      }}
                      aria-label="Delete translation"
                      className="hidden size-7 shrink-0 place-content-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive group-hover:grid"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

// ---------- Grammar Checker ----------
function GrammarPanel({ accountId }: { accountId: string }) {
  const [text, setText] = useState("");
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<PpeGrammarResultDto | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => () => { if (timerRef.current) window.clearInterval(timerRef.current); }, []);

  async function handleCheck() {
    if (!text.trim()) return;
    setChecking(true);
    setResult(null);
    if (timerRef.current) window.clearInterval(timerRef.current);
    try {
      const { jobId } = await api.ppeGrammarCheck(accountId, text.trim());
      if (!jobId) throw new Error("No jobId returned");
      let attempts = 0;
      timerRef.current = window.setInterval(async () => {
        attempts += 1;
        try {
          const st = await api.ppeGrammarStatus(accountId, jobId);
          if (st.result && (st.result.status === "done" || st.result.status === "completed" || st.result.suggestions || st.result.scores)) {
            if (timerRef.current) window.clearInterval(timerRef.current);
            setResult(st.result);
            setChecking(false);
            toast.success("Grammar check finished");
          } else if (attempts >= 40) {
            if (timerRef.current) window.clearInterval(timerRef.current);
            setChecking(false);
            toast.error("Timed out waiting for grammar result");
          }
        } catch {
          if (attempts >= 25 && timerRef.current) {
            window.clearInterval(timerRef.current);
            setChecking(false);
          }
        }
      }, 1500);
    } catch (err) {
      setChecking(false);
      toast.error("Grammar check failed", err instanceof Error ? err.message : "Unknown error");
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Grammar Checker</CardTitle>
        <CardDescription>Check grammar, fluency, clarity, and engagement.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste text to check grammar…" />
        <div className="flex justify-end">
          <Button onClick={() => void handleCheck()} disabled={checking || !text.trim()}>
            <SpellCheck className="size-4" />
            {checking ? "Checking…" : "Check Grammar"}
          </Button>
        </div>

        {result && (
          <div className="flex flex-col gap-3 rounded-lg border p-4">
            {(result.correctedText ?? result.corrected_text) && (
              <div className="rounded-lg bg-success/40 p-3 text-sm text-success-foreground">
                <div className="mb-1 text-xs font-medium opacity-80">Corrected text</div>
                <p className="whitespace-pre-wrap">{result.correctedText ?? result.corrected_text}</p>
              </div>
            )}
            {result.scores && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {Object.entries(result.scores).map(([k, v]) => (
                  <div key={k} className="rounded-md bg-muted/50 p-2.5 text-center">
                    <div className="text-xs capitalize text-muted-foreground">{k}</div>
                    <div className="text-lg font-semibold tabular-nums">{v ?? 0}</div>
                  </div>
                ))}
              </div>
            )}
            {(result.suggestions ?? []).length === 0 ? (
              <div className="flex items-center gap-2 text-sm text-emerald-600 dark:text-emerald-400">
                <Check className="size-4" />
                No grammar issues found!
              </div>
            ) : (
              <ul className="divide-y text-sm">
                {(result.suggestions ?? []).map((s) => (
                  <li key={s.id} className="py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {s.category && <Badge variant="outline">{s.category}</Badge>}
                      {s.original && <span className="line-through text-destructive">{s.original}</span>}
                      {s.replacement && <span className="font-medium text-emerald-600 dark:text-emerald-400">→ {s.replacement}</span>}
                    </div>
                    {s.explanation && <p className="mt-1 text-xs text-muted-foreground">{s.explanation}</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ---------- Paraphraser ----------
function ParaphrasePanel({ accountId }: { accountId: string }) {
  const [text, setText] = useState("");
  const [mode, setMode] = useState("standar");
  const [language, setLanguage] = useState("id");
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState("");
  const timerRef = useRef<number | null>(null);

  useEffect(() => () => { if (timerRef.current) window.clearInterval(timerRef.current); }, []);

  async function handleRun() {
    if (!text.trim()) return;
    setRunning(true);
    setOutput("");
    if (timerRef.current) window.clearInterval(timerRef.current);
    try {
      const res = await api.ppeParaphrase(accountId, { text: text.trim(), mode, language });
      if (res.cached && res.result?.text) {
        setOutput(res.result.text);
        setRunning(false);
        toast.success("Paraphrased");
        return;
      }
      if (!res.jobId) throw new Error("No jobId returned");
      let attempts = 0;
      timerRef.current = window.setInterval(async () => {
        attempts += 1;
        try {
          const st = await api.ppeParaphraseStatus(accountId, res.jobId!);
          const r: PpeParaphraseResultDto | null = st.result;
          const match = r?.results?.find((x) => x.mode === mode) ?? r?.results?.[0] ?? r?.result;
          if (match?.text) {
            if (timerRef.current) window.clearInterval(timerRef.current);
            setOutput(match.text);
            setRunning(false);
            toast.success("Paraphrased");
          } else if (attempts >= 25) {
            if (timerRef.current) window.clearInterval(timerRef.current);
            setRunning(false);
            toast.error("Timed out waiting for paraphrase");
          }
        } catch {
          if (attempts >= 25 && timerRef.current) {
            window.clearInterval(timerRef.current);
            setRunning(false);
          }
        }
      }, 1500);
    } catch (err) {
      setRunning(false);
      toast.error("Paraphrase failed", err instanceof Error ? err.message : "Unknown error");
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Paraphraser</CardTitle>
        <CardDescription>Rewrite text in different tones and languages.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-3">
          <Select value={mode} onValueChange={setMode}>
            <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="standar">Standar</SelectItem>
              <SelectItem value="akademik">Akademik</SelectItem>
              <SelectItem value="formal">Formal</SelectItem>
              <SelectItem value="kasual">Kasual</SelectItem>
              <SelectItem value="sederhana">Sederhana</SelectItem>
            </SelectContent>
          </Select>
          <Select value={language} onValueChange={setLanguage}>
            <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="id">Bahasa Indonesia</SelectItem>
              <SelectItem value="en">English</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <Textarea rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste text to paraphrase…" />
          <div className="relative">
            <Textarea rows={7} readOnly value={output} placeholder="Paraphrased text appears here…" className="bg-muted/40" />
            {output && (
              <Button variant="outline" size="sm" className="absolute right-2 bottom-2" onClick={() => void copyText(output, "Paraphrase")}>
                <Copy className="size-3.5" />
                Copy
              </Button>
            )}
          </div>
        </div>

        <div className="flex justify-end">
          <Button onClick={() => void handleRun()} disabled={running || !text.trim()}>
            <PenLine className="size-4" />
            {running ? "Paraphrasing…" : "Paraphrase"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

// ---------- AI Chat & Research Assistant (Claude-style UI) ----------
const CHAT_STARTERS = {
  chat: [
    "Ringkas artikel atau dokumen ini secara jelas",
    "Buatkan kerangka esai akademik tentang AI",
    "Perbaiki dan rapikan email profesional saya",
  ],
  research: [
    "Cari referensi jurnal terbaru tentang machine learning",
    "Bandingkan metodologi kualitatif vs kuantitatif",
    "Buat tinjauan pustaka singkat dengan sitasi APA",
  ],
};

function TypingDots() {
  return (
    <div className="flex items-start gap-3.5 py-2">
      <div className="grid size-7 shrink-0 place-content-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
        <Sparkles className="size-3.5 animate-pulse" />
      </div>
      <div className="flex items-center gap-2.5 pt-1.5">
        <span className="inline-flex items-center gap-1" aria-label="Assistant is typing">
          <span className="size-1.5 rounded-full bg-amber-500/80 animate-bounce [animation-delay:0ms]" />
          <span className="size-1.5 rounded-full bg-amber-500/80 animate-bounce [animation-delay:150ms]" />
          <span className="size-1.5 rounded-full bg-amber-500/80 animate-bounce [animation-delay:300ms]" />
        </span>
        <span className="text-xs text-muted-foreground animate-pulse">Typing…</span>
      </div>
    </div>
  );
}

/** Kartu klarifikasi: PPE mengirim pertanyaan pilihan sebagai envelope JSON. */
function AskUserCard({
  envelope,
  message,
  disabled,
  onAnswer,
}: {
  envelope: AskUserEnvelope;
  message: string;
  disabled: boolean;
  onAnswer: (text: string) => void;
}) {
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [custom, setCustom] = useState<Record<string, string>>({});
  const pick = (q: AskUserQuestion, label: string) =>
    setAnswers((prev) => {
      const current = prev[q.id] ?? [];
      const next = q.multiSelect
        ? current.includes(label)
          ? current.filter((x) => x !== label)
          : [...current, label]
        : [label];
      return { ...prev, [q.id]: next };
    });
  const ready = envelope.questions.some(
    (q) => (answers[q.id] ?? []).length > 0 || (custom[q.id] ?? "").trim().length > 0,
  );
  return (
    <div className="rounded-2xl border border-amber-500/30 bg-amber-500/[0.04] p-4">
      {message && <p className="mb-3 text-sm text-foreground">{message}</p>}
      <div className="flex flex-col gap-4">
        {envelope.questions.map((q) => {
          const chosen = answers[q.id] ?? [];
          return (
            <div key={q.id} className="flex flex-col gap-2">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-600 dark:text-amber-400">
                  {q.header || q.id}
                  {q.multiSelect ? " · pilih beberapa" : ""}
                </div>
                {q.question && <p className="text-sm text-foreground">{q.question}</p>}
              </div>
              <div className="flex flex-col gap-1.5">
                {(q.options ?? []).map((opt) => {
                  const active = chosen.includes(opt.label);
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      disabled={disabled}
                      onClick={() => pick(q, opt.label)}
                      aria-pressed={active}
                      className={cn(
                        "rounded-xl border px-3 py-2 text-left transition disabled:opacity-50",
                        active
                          ? "border-amber-500/60 bg-amber-500/10"
                          : "border-border bg-background hover:border-amber-500/40",
                      )}
                    >
                      <div className="text-xs font-medium text-foreground">{opt.label}</div>
                      {opt.description && (
                        <div className="text-[11px] leading-snug text-muted-foreground">{opt.description}</div>
                      )}
                    </button>
                  );
                })}
              </div>
              {q.allowCustom && (
                <Input
                  value={custom[q.id] ?? ""}
                  onChange={(e) => setCustom((prev) => ({ ...prev, [q.id]: e.target.value }))}
                  placeholder="Atau tulis jawaban sendiri…"
                  aria-label={`Custom answer for ${q.header || q.id}`}
                  disabled={disabled}
                  className="h-8 rounded-lg text-xs"
                />
              )}
            </div>
          );
        })}
        <Button
          type="button"
          size="sm"
          disabled={disabled || !ready}
          onClick={() => onAnswer(formatAskUserAnswer(envelope, answers, custom))}
          className="self-start rounded-full bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-40"
        >
          Send answer
        </Button>
      </div>
    </div>
  );
}

const ATTACH_MAX_BYTES = 6 * 1024 * 1024;
const ATTACH_MAX_FILES = 4;
const ATTACH_ACCEPT = "image/png,image/jpeg,image/webp,image/gif,application/pdf";
/** Research Assistant di portal hanya menerima PDF sebagai lampiran dokumen. */
const RESEARCH_ACCEPT = "application/pdf";
/** File yang dipegang composer: base64 untuk kirim + preview gambar. */
interface PendingFile {
  key: string;
  name: string;
  mimeType: string;
  size: number;
  base64: string;
  preview: string | null;
}
const readAsBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.readAsDataURL(file);
  });
/** Kumpulkan lampiran satu pesan dari tiga bentuk payload portal. */
function filesOf(m: PpeChatMessageDto) {
  const named = [...(m.files ?? []), ...(m.generatedFiles ?? [])];
  const urls = (m.fileUrls ?? []).map((f) => (typeof f === "string" ? { url: f } : f));
  const seen = new Set<string>();
  return [...named, ...urls].filter((f) => {
    const key = f.url ?? f.downloadUrl ?? f.name ?? f.filename;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
function ChatAttachment({ accountId, file }: { accountId: string; file: PpeChatFileDto }) {
  const [broken, setBroken] = useState(false);
  // File hasil AI menyimpan URL CDN di kolom `base64`; R2 presigned hanya cadangan.
  const cdnUrl = [file.base64, file.url].find((u) => u?.startsWith("https://cdn-ppe.premiumportal.id/"));
  const rawUrl = cdnUrl ?? file.url ?? file.downloadUrl;
  const name = file.name ?? file.filename ?? (rawUrl ? decodeURIComponent(rawUrl.split("/").pop()?.split("?")[0] ?? "attachment") : "attachment");
  const mime = file.mimeType ?? file.type ?? "";
  // Research Assistant hanya menyimpan nama file (tanpa URL), jadi tampilkan sebagai chip biasa.
  if (!rawUrl?.startsWith("https://")) {
    return (
      <span className="inline-flex max-w-full items-center gap-2 rounded-xl border bg-background px-2.5 py-1.5 text-xs text-muted-foreground">
        <FileText className="size-3.5 shrink-0" />
        <span className="truncate">{name}</span>
      </span>
    );
  }
  // CDN PPE menolak browser tanpa sesi portal, jadi lampiran CDN lewat backend.
  const src = cdnUrl ? api.ppeAttachmentUrl(accountId, cdnUrl, name) : rawUrl;
  const isImage = mime.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(name);
  if (isImage && !broken) {
    return (
      <a href={src} download={name} className="group relative block w-fit max-w-full overflow-hidden rounded-xl border" title={`Download ${name}`}>
        <img src={src} alt={name} onError={() => setBroken(true)} className="max-h-56 max-w-full object-contain" />
        <span className="absolute inset-x-0 bottom-0 flex items-center gap-1 bg-black/55 px-2 py-1 text-[11px] text-white opacity-0 transition group-hover:opacity-100">
          <Download className="size-3" />
          Download
        </span>
      </a>
    );
  }
  return (
    <a
      href={src}
      download={name}
      className="inline-flex max-w-full items-center gap-2 rounded-xl border bg-background px-2.5 py-1.5 text-xs text-muted-foreground transition hover:border-amber-500/50 hover:text-foreground"
    >
      <FileText className="size-3.5 shrink-0" />
      <span className="truncate">{name}</span>
      <Download className="size-3 shrink-0" />
    </a>
  );
}
function ChatWorkspacePanel({ accountId, kind }: { accountId: string; kind: "chat" | "research" }) {
  const [items, setItems] = useState<PpeChatHistoryItemDto[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<PpeChatMessageDto[]>([]);
  const [prompt, setPrompt] = useState("");
  const [sending, setSending] = useState(false);
  const [creating, setCreating] = useState(false);
  const [webSearch, setWebSearch] = useState(kind === "research");
  const [thinking, setThinking] = useState(false);
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [dragging, setDragging] = useState(false);
  const [search, setSearch] = useState("");
  const [pinned, setPinned] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const pinKey = `chat-pins:${kind}:${accountId}`;
  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(pinKey) ?? "[]");
      setPinned(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : []);
    } catch {
      setPinned([]);
    }
  }, [pinKey]);
  function togglePin(id: string) {
    setPinned((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      localStorage.setItem(pinKey, JSON.stringify(next));
      return next;
    });
  }
  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (items ?? [])
      .filter((it) => !q || (it.title ?? "").toLowerCase().includes(q))
      .sort((a, b) => {
        const pa = pinned.includes(a.resultId ?? a.id) ? 1 : 0;
        const pb = pinned.includes(b.resultId ?? b.id) ? 1 : 0;
        return pb - pa;
      });
  }, [items, search, pinned]);

  const loadList = useCallback(async () => {
    try {
      const res = kind === "chat" ? await api.ppeChatHistory(accountId) : await api.ppeCitationList(accountId);
      setItems(res.items);
    } catch (err) {
      toast.error("Failed to load sessions", err instanceof Error ? err.message : "Unknown error");
    }
  }, [accountId, kind]);

  useEffect(() => {
    setActiveId(null);
    setMessages([]);
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (messages.length === 0 && !sending) return;
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  async function openSession(id: string) {
    setActiveId(id);
    try {
      const res = kind === "chat" ? await api.ppeChatMessages(accountId, id) : await api.ppeCitationMessages(accountId, id);
      setMessages(res.messages);
    } catch {
      setMessages([]);
    }
  }

  async function handleNewSession() {
    if (creating) return;
    setCreating(true);
    try {
      const title = prompt.trim().slice(0, 40) || (kind === "chat" ? "New Chat" : "Research Session");
      const res = kind === "chat" ? await api.ppeChatCreate(accountId, title) : await api.ppeCitationCreate(accountId, title);
      const id = res.conversation?.id ?? res.conversation?.conversationId ?? res.conversation?.resultId;
      await loadList();
      if (id) {
        setActiveId(id);
        setMessages([]);
      }
      toast.success("Session created");
    } catch (err) {
      toast.error("Failed to create session", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setCreating(false);
    }
  }

  async function handleDeleteSession(id: string) {
    try {
      if (kind === "chat") await api.ppeChatDelete(accountId, id);
      else await api.ppeCitationDelete(accountId, id);
      setItems((prev) => prev?.filter((x) => (x.resultId ?? x.id) !== id && x.id !== id) ?? null);
      if (activeId === id) {
        setActiveId(null);
        setMessages([]);
      }
      toast.success("Session deleted");
    } catch (err) {
      toast.error("Failed to delete session", err instanceof Error ? err.message : "Unknown error");
    }
  }

  async function addFiles(list: FileList | File[]) {
    const incoming = Array.from(list);
    const room = ATTACH_MAX_FILES - pending.length;
    if (room <= 0) {
      toast.error("Too many attachments", `At most ${ATTACH_MAX_FILES} files per message.`);
      return;
    }
    const accept = kind === "research" ? RESEARCH_ACCEPT : ATTACH_ACCEPT;
    const accepted: PendingFile[] = [];
    for (const f of incoming.slice(0, room)) {
      if (!accept.split(",").includes(f.type)) {
        toast.error(
          "Unsupported file",
          kind === "research" ? `${f.name}: Research Assistant accepts PDF documents only.` : `${f.name}: attach a PNG/JPEG/WebP/GIF image or a PDF.`,
        );
        continue;
      }
      if (f.size > ATTACH_MAX_BYTES) {
        toast.error("File too large", `${f.name} is over ${ATTACH_MAX_BYTES / (1024 * 1024)} MB.`);
        continue;
      }
      try {
        const base64 = await readAsBase64(f);
        accepted.push({
          key: `${f.name}-${f.size}-${f.lastModified}-${Math.random().toString(36).slice(2, 7)}`,
          name: f.name,
          mimeType: f.type,
          size: f.size,
          base64,
          preview: f.type.startsWith("image/") ? URL.createObjectURL(f) : null,
        });
      } catch (err) {
        toast.error("Could not read file", err instanceof Error ? err.message : f.name);
      }
    }
    if (incoming.length > room) toast.error("Attachment limit", `Only ${ATTACH_MAX_FILES} files can be attached.`);
    setPending((prev) => [...prev, ...accepted]);
  }
  function removeFile(key: string) {
    setPending((prev) => {
      const gone = prev.find((f) => f.key === key);
      if (gone?.preview) URL.revokeObjectURL(gone.preview);
      return prev.filter((f) => f.key !== key);
    });
  }
  async function sendMessage(rawText?: string) {
    const content = (rawText ?? prompt).trim();
    if ((!content && pending.length === 0) || sending || creating) return;
    const attachments = pending;
    const baseLength = messages.length;
    setSending(true);
    setPending([]);
    try {
      let convId = activeId;
      if (!convId) {
        const res = kind === "chat"
          ? await api.ppeChatCreate(accountId, (content || attachments[0]?.name || "New Chat").slice(0, 40))
          : await api.ppeCitationCreate(accountId, (content || attachments[0]?.name || "Research Session").slice(0, 40));
        convId = res.conversation?.id ?? res.conversation?.conversationId ?? res.conversation?.resultId ?? null;
        if (!convId) throw new Error("Could not create conversation");
        setActiveId(convId);
        void loadList();
      }
      const files = attachments.map((f) => ({ name: f.name, mimeType: f.mimeType, base64: f.base64 }));
      setMessages((prev) => [
        ...prev,
        {
          role: "user",
          content,
          files: attachments.map((f) => ({ name: f.name, type: f.mimeType, size: f.size, url: f.preview ?? undefined })),
        },
        { role: "assistant", content: "" },
      ]);
      if (!rawText) setPrompt("");
      let streamed = "";
      const onDelta = (delta: string) => {
        streamed += delta;
        setMessages((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          if (last?.role === "assistant") next[next.length - 1] = { ...last, content: last.content + delta };
          return next;
        });
      };
      // Research memakai /v1/citation-chat, bukan /v1/chat (salah endpoint -> 502).
      // PPE AI Chat saat ini hanya menerima model "auto" (model eksplisit ditolak 500).
      const replyRes = kind === "chat"
        ? await api.ppeChatSendStream(accountId, convId, { content, webSearch, thinking, files }, onDelta)
        : await api.ppeCitationSendStream(accountId, convId, { content, webSearch, thinking, files }, onDelta);
      setMessages((prev) => {
        const next = [...prev];
        const last = next[next.length - 1];
        if (last?.role === "assistant") {
          next[next.length - 1] = {
            ...last,
            content: replyRes.reply || streamed || "_The model returned no text for this message. Try resending, or attach a different file._",
            generatedFiles: replyRes.files ?? [],
          };
        }
        return next;
      });
      void loadList();
    } catch (err) {
      setPending(attachments);
      // Buang bubble pesan yang gagal supaya retry tidak menduplikasi.
      setMessages((prev) => prev.slice(0, baseLength));
      toast.error("Send failed", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setSending(false);
    }
  }
  function exportTranscript() {
    if (messages.length === 0) return;
    const title = visibleItems.find((it) => (it.resultId ?? it.id) === activeId)?.title || (kind === "chat" ? "AI Chat" : "Research");
    const body = messages
      .map((m) => `## ${m.role === "user" ? "User" : "Assistant"}\n\n${m.content ?? ""}`)
      .join("\n\n---\n\n");
    const blob = new Blob([`# ${title}\n\n${body}\n`], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "conversation"}.md`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Transcript exported", `${messages.length} messages`);
  }
  const dragDepth = useRef(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const addFilesRef = useRef(addFiles);
  addFilesRef.current = addFiles;
  useEffect(() => {
    // Paste event hanya sampai ke elemen fokus, jadi dengarkan dokumen lalu batasi ke panel ini.
    const onPaste = (e: ClipboardEvent) => {
      const root = rootRef.current;
      if (!root || !(e.target instanceof Node) || !root.contains(e.target)) return;
      const files = Array.from(e.clipboardData?.items ?? [])
        .filter((item) => item.kind === "file")
        .map((item) => item.getAsFile())
        .filter((f): f is File => !!f);
      if (files.length === 0) return;
      e.preventDefault();
      void addFilesRef.current(files);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);
  return (
    <div
      ref={rootRef}
      className="relative grid min-h-0 flex-1 grid-cols-1 gap-4 grid-rows-[auto_minmax(0,1fr)] lg:grid-cols-[240px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]"
      onDragEnter={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        if (e.dataTransfer.files.length) void addFiles(e.dataTransfer.files);
      }}
    >
      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center rounded-2xl border-2 border-dashed border-amber-500/70 bg-background/80 backdrop-blur-[1px]">
          <div className="flex flex-col items-center gap-2 text-center">
            <div className="grid size-11 place-content-center rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <ImagePlus className="size-5" />
            </div>
            <p className="text-sm font-medium">Drop files to attach</p>
            <p className="text-xs text-muted-foreground">
              {kind === "research" ? "PDF only" : "Images or PDF, up to 4 files"}
            </p>
          </div>
        </div>
      )}
      {/* Layar kecil: riwayat jadi baris chip horizontal supaya chat tetap penuh. */}
      <aside className="flex min-h-0 shrink-0 flex-col rounded-2xl border bg-card/70 p-2.5 lg:h-full lg:p-3">
        <Button
          variant="outline"
          className="mb-2 h-8 w-full justify-start gap-2 rounded-xl border-dashed text-xs font-medium lg:mb-3 lg:h-auto lg:text-sm"
          onClick={() => void handleNewSession()}
        >
          <Plus className="size-4 text-amber-500" />
          New chat
        </Button>
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search chats…"
          aria-label="Search chats"
          className="mb-2 hidden h-8 rounded-lg text-xs lg:block"
        />
        <div className="mb-1.5 hidden px-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground lg:block">
          Recent
        </div>
        <div className="flex min-h-0 flex-1 overflow-x-auto overflow-y-hidden pr-1 lg:overflow-y-auto lg:overflow-x-hidden">
          {!items ? (
            <Skeleton className="h-24 w-full rounded-xl" />
          ) : visibleItems.length === 0 ? (
            <p className="px-2 py-4 text-xs text-muted-foreground">
              {items.length === 0 ? "No chats yet. Start below." : "No chats match your search."}
            </p>
          ) : (
            <ul className="flex gap-1.5 lg:flex-col lg:gap-0.5">
              {visibleItems.map((it) => {
                const targetId = it.resultId ?? it.id;
                const active = activeId === targetId;
                const isPinned = pinned.includes(targetId);
                return (
                  <li key={it.id} className="group flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void openSession(targetId)}
                      className={cn(
                        "max-w-48 flex-1 truncate rounded-lg px-2.5 py-2 text-left text-xs whitespace-nowrap transition-colors lg:max-w-none",
                        active ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                      )}
                    >
                      {it.title || "Untitled"}
                    </button>
                    <button
                      type="button"
                      onClick={() => togglePin(targetId)}
                      aria-label={isPinned ? "Unpin chat" : "Pin chat"}
                      aria-pressed={isPinned}
                      className={cn(
                        "size-6 shrink-0 place-content-center rounded-md text-muted-foreground hover:bg-amber-500/10 hover:text-amber-600",
                        isPinned ? "grid text-amber-600" : "hidden group-hover:grid",
                      )}
                    >
                      <Pin className={cn("size-3", isPinned && "fill-current")} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSession(targetId)}
                      aria-label="Delete session"
                      className="hidden size-6 shrink-0 place-content-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive group-hover:grid"
                    >
                      <Trash2 className="size-3" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>

      {/* Claude-style centered editorial chat canvas */}
      <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border bg-card shadow-xs">
        <div className="flex items-center justify-between gap-2 border-b border-border/60 px-4 py-2 sm:px-6">
          <span className="truncate text-xs text-muted-foreground">
            {kind === "chat" ? "AI Chat" : "Research"} · {messages.length} message{messages.length === 1 ? "" : "s"}
          </span>
          <button
            type="button"
            onClick={exportTranscript}
            disabled={messages.length === 0}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-40"
          >
            <Download className="size-3.5" />
            Export .md
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
          <div className="mx-auto flex max-w-3xl flex-col gap-5">
            {messages.length === 0 && !sending ? (
              <div className="mx-auto flex max-w-md flex-col items-center justify-center py-2 text-center sm:max-w-none sm:min-h-[200px] sm:py-6">
                <div className="mb-2 grid size-9 place-content-center rounded-2xl bg-amber-500/12 text-amber-600 sm:mb-4 sm:size-12 dark:text-amber-400">
                  <Sparkles className="size-4 sm:size-6" />
                </div>
                <h3 className="text-base font-semibold tracking-tight sm:text-xl">
                  {kind === "chat" ? "How can I help you today?" : "What are you researching today?"}
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  {kind === "chat" ? "AI Chat Assistant • Powered by PPE" : "Research Assistant • Journal, Paper & Citations"}
                </p>
                <div className="mt-3 grid w-full grid-cols-2 gap-1.5 sm:mt-6 sm:flex sm:flex-wrap sm:justify-center sm:gap-2">
                  {CHAT_STARTERS[kind].map((starter) => (
                    <button
                      key={starter}
                      type="button"
                      onClick={() => void sendMessage(starter)}
                      title={starter}
                      className="min-w-0 truncate rounded-full border bg-background px-3 py-1.5 text-[11px] text-muted-foreground transition hover:border-amber-500/50 hover:text-foreground sm:px-3.5 sm:text-xs"
                    >
                      {starter}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {messages.map((m, idx) => {
                  const attachments = filesOf(m);
                  const ask = m.role === "assistant" ? parseAskUser(m.content ?? "") : null;
                  return m.role === "user" ? (
                    <div key={m.id ?? idx} className="group flex justify-end">
                      <div className="flex max-w-[82%] flex-col items-end gap-2">
                        {attachments.length > 0 && (
                          <div className="flex flex-wrap justify-end gap-2">
                            {attachments.map((f, i) => (
                              <ChatAttachment key={`${f.url ?? f.name}-${i}`} accountId={accountId} file={f} />
                            ))}
                          </div>
                        )}
                        {m.content && (
                          <div className="rounded-2xl bg-muted/90 px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-foreground">
                            {m.content}
                          </div>
                        )}
                        {m.content && (
                          <button
                            type="button"
                            onClick={() => void copyText(m.content ?? "", "Message")}
                            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground opacity-0 transition hover:bg-muted hover:text-foreground group-hover:opacity-100"
                          >
                            <Copy className="size-3" />
                            Copy
                          </button>
                        )}
                      </div>
                    </div>
                  ) : sending && idx === messages.length - 1 && !(m.content ?? "").trim() ? (
                    <TypingDots key={m.id ?? idx} />
                  ) : sending && idx === messages.length - 1 && looksLikeAskUser(m.content ?? "") ? (
                    <TypingDots key={m.id ?? idx} />
                  ) : (
                    <div key={m.id ?? idx} className="group flex items-start gap-3.5">
                      <div className="mt-0.5 grid size-7 shrink-0 place-content-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
                        <Sparkles className="size-3.5" />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1.5">
                        {ask && (
                          <AskUserCard
                            envelope={ask.envelope}
                            message={ask.message}
                            disabled={sending}
                            onAnswer={(text) => void sendMessage(text)}
                          />
                        )}
                        {!ask && (
                          <Suspense fallback={<div className="h-6 w-32 animate-pulse rounded bg-muted" aria-label="Rendering response" />}>
                            <Markdown content={m.content ?? ""} />
                          </Suspense>
                        )}
                        {attachments.length > 0 && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {attachments.map((f, i) => (
                              <ChatAttachment key={`${f.url ?? f.name}-${i}`} accountId={accountId} file={f} />
                            ))}
                          </div>
                        )}
                        {m.content && (
                          <button
                            type="button"
                            onClick={() => void copyText(m.content, "Response")}
                            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground opacity-0 transition hover:bg-muted hover:text-foreground group-hover:opacity-100"
                          >
                            <Copy className="size-3" />
                            Copy
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                {sending && messages[messages.length - 1]?.role !== "assistant" && <TypingDots />}
              </>
            )}
            <div ref={scrollEndRef} />
          </div>
        </div>

        {/* Claude-style floating rounded composer */}
        <div className="px-4 pb-4 pt-2 sm:px-8">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="mx-auto max-w-3xl rounded-2xl border bg-background p-3 shadow-xs transition focus-within:border-amber-500/50 focus-within:ring-2 focus-within:ring-amber-500/15"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept={kind === "research" ? RESEARCH_ACCEPT : ATTACH_ACCEPT}
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files?.length) void addFiles(e.target.files);
                e.target.value = "";
              }}
            />
            {pending.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-2">
                {pending.map((f) => (
                  <div key={f.key} className="relative flex items-center gap-2 rounded-xl border bg-muted/40 py-1 pl-1 pr-2">
                    {f.preview ? (
                      <img src={f.preview} alt="" className="size-9 rounded-lg object-cover" />
                    ) : (
                      <span className="grid size-9 place-content-center rounded-lg bg-background text-muted-foreground">
                        <FileText className="size-4" />
                      </span>
                    )}
                    <div className="min-w-0 max-w-36">
                      <div className="truncate text-xs font-medium">{f.name}</div>
                      <div className="text-[10px] tabular-nums text-muted-foreground">
                        {f.size < 1024 ? `${f.size} B` : `${(f.size / 1024).toFixed(0)} KB`}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeFile(f.key)}
                      aria-label={`Remove ${f.name}`}
                      className="grid size-5 shrink-0 place-content-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <textarea
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
              placeholder={kind === "chat" ? "Reply to AI Chat…" : "Ask a research question or search citations…"}
              disabled={sending}
              className="w-full resize-none bg-transparent text-sm outline-none placeholder:text-muted-foreground disabled:opacity-60"
            />
            <div className="mt-2 flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={sending}
                  title={kind === "research" ? "Attach a PDF document" : "Attach an image or PDF"}
                  className="inline-flex items-center gap-1.5 rounded-full border border-transparent bg-muted/60 px-2.5 py-1 text-xs text-muted-foreground transition hover:text-foreground disabled:opacity-50"
                >
                  {kind === "research" ? <FileText className="size-3" /> : <ImagePlus className="size-3" />}
                  Attach
                </button>
                <button
                  type="button"
                  onClick={() => setWebSearch((v) => !v)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition",
                    webSearch
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                      : "border-transparent bg-muted/60 text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Globe className="size-3" />
                  Web Search
                </button>
                <button
                  type="button"
                  onClick={() => setThinking((v) => !v)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition",
                    thinking
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                      : "border-transparent bg-muted/60 text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Lightbulb className="size-3" />
                  Thinking
                </button>
              </div>
              <Button
                type="submit"
                size="icon"
                disabled={sending || creating || (!prompt.trim() && pending.length === 0)}
                className="size-8 rounded-full bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-40"
                aria-label="Send message"
              >
                <ArrowUp className="size-4" />
              </Button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

// ---------- Presentation Maker ----------
function PresentationPanel({ accountId }: { accountId: string }) {
  const [projects, setProjects] = useState<PpePresentationProjectDto[] | null>(null);
  const [limits, setLimits] = useState<PpePresentationLimitsDto | null>(null);
  const [title, setTitle] = useState("");
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const [pRes, lRes] = await Promise.all([api.ppePresentationList(accountId), api.ppePresentationLimits(accountId)]);
      setProjects(pRes.items);
      setLimits(lRes.limits);
    } catch (err) {
      toast.error("Failed to load presentations", err instanceof Error ? err.message : "Unknown error");
    }
  }, [accountId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      await api.ppePresentationCreate(accountId, title.trim() || "Untitled Presentation");
      setTitle("");
      toast.success("Presentation created");
      await load();
    } catch (err) {
      toast.error("Create failed", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(id: string) {
    try {
      await api.ppePresentationDelete(accountId, id);
      setProjects((prev) => prev?.filter((p) => p.id !== id) ?? null);
      toast.success("Presentation deleted");
    } catch (err) {
      toast.error("Delete failed", err instanceof Error ? err.message : "Unknown error");
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {limits && (
        <Card>
          <CardContent className="flex flex-wrap gap-6 pt-6 text-sm">
            <div>
              <div className="text-xs text-muted-foreground">Projects Quota</div>
              <div className="font-semibold tabular-nums">
                {limits.projects?.unlimited ? "Unlimited" : `${limits.projects?.usage ?? 0} / ${limits.projects?.limit ?? 0}`}
              </div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Slides per Deck</div>
              <div className="font-semibold tabular-nums">
                {limits.slidesPerDeck?.unlimited ? "Unlimited" : limits.slidesPerDeck?.limit ?? "–"}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">New Presentation</CardTitle>
          <CardDescription>Create a presentation project on PPE Presentation Maker.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="flex gap-2">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Presentation title…" />
            <Button type="submit" disabled={creating}>
              <Plus className="size-4" />
              {creating ? "Creating…" : "Create"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Presentations</CardTitle>
        </CardHeader>
        <CardContent>
          {!projects ? (
            <Skeleton className="h-24 w-full" />
          ) : projects.length === 0 ? (
            <EmptyState title="No presentations yet" hint="Create a presentation above or open Presentation Maker on PPE." />
          ) : (
            <ul className="divide-y">
              {projects.map((p) => (
                <li key={p.id} className="flex items-center justify-between py-2.5 text-sm">
                  <span className="font-medium truncate">{p.title || "Untitled Presentation"}</span>
                  <div className="flex items-center gap-2">
                    <a
                      href={`https://ppe.premiumportal.id/dashboard/presentation/editor/${p.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-brand hover:underline"
                    >
                      Open <ExternalLink className="size-3" />
                    </a>
                    <Button variant="ghost" size="sm" onClick={() => void handleDelete(p.id)}>
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// ---------- Main Page ----------
export function ToolsPage({
  accountId,
  onSelectAccount,
  onNavigate,
}: {
  accountId: string | null;
  onSelectAccount: (id: string) => void;
  onNavigate: (to: string) => void;
}) {
  const isAdmin = useIsAdmin();
  const [accounts, setAccounts] = useState<AccountDto[] | null>(null);
  const [query, setQuery] = useState("");
  const [activeTool, setActiveTool] = useState<ToolId | null>(null);

  useEffect(() => {
    void api.accounts().then((list) => {
      setAccounts(list);
      if (!accountId && list.length > 0) {
        onSelectAccount((list.find((a) => a.enabled && a.status === "valid") ?? list[0]!).id);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredTools = useMemo(() => {
    const visible = isAdmin ? TOOLS : TOOLS.filter((t) => !t.adminOnly);
    const q = query.trim().toLowerCase();
    if (!q) return visible;
    return visible.filter((t) => t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q));
  }, [query, isAdmin]);

  // Role "user" tidak merender tool admin, dan tidak boleh terjebak di panel yang sudah terbuka.
  const currentTool = TOOLS.find((t) => t.id === activeTool && (isAdmin || !t.adminOnly)) ?? null;

  // Chat access full height so only the message list scrolls, not the page.
  const fullHeight = activeTool === "chat" || activeTool === "research";

  return (
    <div className={cn("flex flex-col", fullHeight ? "h-full min-h-0" : "min-h-full")}>
      <PageHeader
        title="AI Tools"
        subtitle={isAdmin ? "Semua tool PPE langsung dari dashboard, plus Coding Portal keys." : "Tool PPE yang tersedia untuk akun kamu."}
      />

      <main
        className={cn(
          "mx-auto flex min-h-0 w-full flex-1 flex-col gap-5 px-4 py-6 sm:px-6",
          activeTool === "chat" || activeTool === "research" ? "max-w-7xl py-4 sm:py-6" : "max-w-5xl sm:py-8",
        )}
      >
        {!accounts ? (
          <Skeleton className="h-9 w-72" />
        ) : accounts.length === 0 ? (
          <EmptyState title="No accounts yet" hint="An admin needs to add an account before PPE tools can be used." />
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            {accounts.length > 1 && (
              <div className="flex flex-col gap-1.5">
                <span className="text-sm text-muted-foreground">Using account</span>
                <AccountPicker accounts={accounts} value={accountId} onChange={onSelectAccount} />
              </div>
            )}
            {!activeTool && (
              <SearchField value={query} onChange={setQuery} placeholder="Cari tools…" className="w-full sm:w-64 sm:ml-auto" />
            )}
          </div>
        )}

        {currentTool && accountId ? (
          <div className="flex min-h-0 flex-1 flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => setActiveTool(null)}>
                  <ArrowLeft className="size-4" />
                  All Tools
                </Button>
                <h2 className="text-lg font-semibold tracking-tight">{currentTool.name}</h2>
                {currentTool.isNew && <Badge variant="secondary">New</Badge>}
              </div>
              <a
                href={currentTool.ppeUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-brand hover:underline"
              >
                Open on PPE <ExternalLink className="size-3.5" />
              </a>
            </div>

            {activeTool === "coding" && <CodingPortalPanel accountId={accountId} />}
            {activeTool === "translate" && <TranslationPanel accountId={accountId} />}
            {activeTool === "grammar" && <GrammarPanel accountId={accountId} />}
            {activeTool === "paraphrase" && <ParaphrasePanel accountId={accountId} />}
            {activeTool === "chat" && <ChatWorkspacePanel accountId={accountId} kind="chat" />}
            {activeTool === "research" && <ChatWorkspacePanel accountId={accountId} kind="research" />}
            {activeTool === "presentation" && <PresentationPanel accountId={accountId} />}
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filteredTools.map((tool) => {
              const Icon = tool.icon;
              return (
                <button
                  key={tool.id}
                  type="button"
                  disabled={!accountId}
                  onClick={() => {
                    if (tool.id === "similarity") {
                      onNavigate(accountId ? `/apps/${encodeURIComponent(accountId)}` : "/apps");
                    } else {
                      setActiveTool(tool.id);
                    }
                  }}
                  className="group flex items-start gap-3.5 rounded-xl border bg-card p-4 text-left transition hover:border-brand/50 hover:bg-muted/40 disabled:opacity-50"
                >
                  <div className="grid size-10 shrink-0 place-content-center rounded-lg bg-brand/12 text-brand">
                    <Icon className="size-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-semibold text-sm">
                      <span className="truncate">{tool.name}</span>
                      {tool.isNew && (
                        <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                          New
                        </Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">{tool.description}</p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}

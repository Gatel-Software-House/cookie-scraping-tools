import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Monitor, X } from "lucide-react";
import { api, type AccessLogDto, type AccessLogPageDto } from "@/lib/api";
import { Pagination, pageCountOf } from "@/components/Pagination";
import { EmptyState, groupByDay, SearchField, SegmentedFilter, useDebounced } from "@/components/filters";
import { cn, plural } from "@/lib/utils";

const EVENT_LABEL: Record<AccessLogDto["event"], string> = {
  login: "Sign-in",
  logout: "Sign-out",
  "settings-change": "Security setting changed",
  "force-logout": "Forced sign-out",
  "cookie-get": "Get cookie",
  "cookie-download": "Download cookie",
  "session-download": "Download session cookie",
  "creds-get": "Get credentials",
  "creds-view": "View credentials",
  "account-change": "Account changed",
  backup: "Cookie backup",
  "turnitin-check": "Turnitin check",
  "cdn-upload": "CDN upload",
  "cdn-delete": "CDN delete",
  "downloader-request": "Downloader request",
  "ppe-tool": "PPE AI tool",
};

const EVENTS: Record<"auth" | "cookie", AccessLogDto["event"][]> = {
  auth: ["login", "logout", "settings-change", "force-logout", "account-change", "backup"],
  cookie: ["cookie-get", "cookie-download", "session-download", "creds-get", "creds-view", "turnitin-check", "cdn-upload", "cdn-delete", "downloader-request", "ppe-tool"],
};

const clock = (ts: number) => new Date(ts * 1000).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const fullTime = (ts: number) => new Date(ts * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" });

/** Ringkasan "Chrome on Windows"; user-agent lengkap tetap ada di tooltip. */
function device(ua: string | null) {
  if (!ua) return "Unknown device";
  const find = (list: [RegExp, string][]) => list.find(([re]) => re.test(ua))?.[1];
  const browser = find([
    [/Edg\//, "Edge"],
    [/OPR\//, "Opera"],
    [/Firefox\//, "Firefox"],
    [/Chrome\/|CriOS\//, "Chrome"],
    [/Safari\//, "Safari"],
  ]);
  const os = find([
    [/Windows/, "Windows"],
    [/Android/, "Android"],
    [/iPhone|iPad/, "iOS"],
    [/Mac OS X/, "macOS"],
    [/Linux/, "Linux"],
  ]);
  return browser ? (os ? `${browser} on ${os}` : browser) : ua.slice(0, 40);
}

type Result = "all" | "ok" | "failed";

export function AccessLog({ type, ip, onIpChange }: { type: "auth" | "cookie"; ip: string; onIpChange: (ip: string) => void }) {
  const [data, setData] = useState<AccessLogPageDto | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [event, setEvent] = useState("all");
  const [result, setResult] = useState<Result>("all");
  const [text, setText] = useState("");
  const q = useDebounced(text);
  const ipQ = useDebounced(ip);

  useEffect(() => setPage(1), [ipQ, q, event, result]);

  useEffect(() => {
    let stale = false; // abaikan respons filter lama yang datang terlambat
    const load = () =>
      api
        .accessLogs(type, page, { ip: ipQ.trim(), q, event: event === "all" ? "" : event, result: result === "all" ? "" : result })
        .then((r) => {
          if (stale) return;
          setData(r);
          setError(null);
          if (page > pageCountOf(r.total)) setPage(pageCountOf(r.total));
        })
        .catch((e: Error) => !stale && setError(e.message));
    void load();
    const t = setInterval(() => void load(), 10_000);
    return () => {
      stale = true;
      clearInterval(t);
    };
  }, [type, page, ipQ, q, event, result]);

  const rows = data?.rows;
  const allCount = data ? Object.values(data.counts).reduce((a, b) => a + b, 0) : undefined;
  const filtering = !!(ip || text || event !== "all" || result !== "all");

  function reset() {
    onIpChange("");
    setText("");
    setEvent("all");
    setResult("all");
  }

  return (
    <Card>
      <CardHeader className="grid-cols-[minmax(0,1fr)] gap-3">
        <CardDescription>
          {type === "auth"
            ? "Who signed in to the dashboard, including attempts with a wrong password."
            : "Which cookies and app credentials were fetched, viewed, or downloaded."}{" "}
          Click an IP address to see only its activity.
        </CardDescription>

        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_11rem_10rem]">
          <SearchField value={text} onChange={setText} placeholder={type === "auth" ? "Search username or message" : "Search user, account, app or item"} />
          <div className="relative">
            <SearchField value={ip} onChange={onIpChange} placeholder="IP address" label="Filter by IP" shortcut={false} />
          </div>
          <Select value={event} onValueChange={setEvent}>
            <SelectTrigger aria-label="Event type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All events{allCount !== undefined ? ` (${allCount})` : ""}</SelectItem>
              {EVENTS[type].map((e) => (
                <SelectItem key={e} value={e}>
                  {EVENT_LABEL[e]} ({data?.counts[e] ?? 0})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedFilter<Result>
            label="Result"
            size="sm"
            value={result}
            onChange={setResult}
            options={[
              { value: "all", label: "All results" },
              { value: "ok", label: "Succeeded" },
              { value: "failed", label: "Failed", count: data?.failed, tone: "alert" },
            ]}
          />
          {filtering && (
            <button type="button" onClick={reset} className="flex items-center gap-1 text-xs font-medium text-brand hover:underline">
              <X className="size-3.5" /> Clear filters
            </button>
          )}
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-3">
        {error && <p className="text-sm text-destructive">{error}</p>}
        {!rows ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            title={filtering ? "No entries match these filters" : "No history yet"}
            hint={filtering ? "Try a shorter search, another event type, or clear the filters." : "Entries appear here as soon as someone uses the dashboard."}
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
            {groupByDay(rows, (r) => r.at).map((g) => (
              <section key={g.label}>
                <h3 className="mb-1 py-1 text-xs font-semibold text-muted-foreground">{g.label}</h3>
                <ul className="flex flex-col divide-y divide-border/60">
                  {g.rows.map((r) => (
                    <li key={r.id} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 py-2.5 sm:grid-cols-[4.5rem_minmax(0,1fr)_auto]">
                      <span className="pt-0.5 text-xs tabular-nums text-muted-foreground" title={fullTime(r.at)}>
                        {clock(r.at)}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                          <span className={cn("inline-flex items-center gap-1.5 font-medium", r.ok ? "text-foreground" : "text-destructive")}>
                            <span className={cn("size-1.5 rounded-full", r.ok ? "bg-brand" : "bg-destructive")} aria-hidden />
                            {EVENT_LABEL[r.event] ?? r.event}
                            {!r.ok && " failed"}
                          </span>
                          {r.username && <span className="text-muted-foreground">by {r.username}</span>}
                        </div>
                        {type === "cookie" && (
                          <p className="mt-0.5 truncate text-sm text-foreground">
                            {[r.app_name, r.item_name ?? r.item_id].filter(Boolean).join(", ") || (r.event === "session-download" ? "Account session" : "")}
                            <span className="text-muted-foreground">
                              {[r.app_name, r.item_name, r.item_id].some(Boolean) || r.event === "session-download" ? " on " : "Account "}
                              {r.account_label ?? r.account_id ?? "unknown"}
                              {r.cookie_count !== null && `, ${plural(r.cookie_count, "cookie")}`}
                            </span>
                          </p>
                        )}
                        {r.message && (
                          <p className={cn("mt-0.5 break-words text-xs", r.ok ? "text-muted-foreground" : "text-destructive")}>{r.message}</p>
                        )}
                        <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground sm:hidden" title={r.user_agent ?? ""}>
                          <Monitor className="size-3" /> {device(r.user_agent)}
                        </p>
                      </div>
                      <div className="col-start-2 flex items-center gap-2 sm:col-start-3 sm:flex-col sm:items-end sm:gap-0.5">
                        <button
                          type="button"
                          onClick={() => onIpChange(r.ip)}
                          title={`Show only ${r.ip}`}
                          className={cn(
                            "rounded px-1.5 py-0.5 text-xs font-medium tabular-nums outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                            ip === r.ip ? "bg-accent text-accent-foreground" : "text-brand",
                          )}
                        >
                          {r.ip}
                        </button>
                        <span className="hidden text-[11px] text-muted-foreground sm:block" title={r.user_agent ?? ""}>
                          {device(r.user_agent)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
        {data && <Pagination page={page} total={data.total} onChange={setPage} />}
      </CardContent>
    </Card>
  );
}

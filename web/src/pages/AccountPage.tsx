import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ArrowLeft, Check, Copy, Download, RefreshCw } from "lucide-react";
import { api, copyCookiesJson, type AccountDto } from "@/lib/api";
import { StatusBadge } from "@/components/StatusBadge";
import { AppsExplorer } from "@/components/AppsExplorer";
import { PageHeader } from "@/components/PageHeader";
import { fullDate, timeAgo, untilText } from "@/components/dashboard/time";
import { useIsAdmin } from "@/lib/me";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";

export function AccountPage({ accountId, onBack }: { accountId: string; onBack: () => void }) {
  const isAdmin = useIsAdmin();
  const [account, setAccount] = useState<AccountDto | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [copying, setCopying] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    try {
      setAccount(await api.account(accountId));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 15_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId]);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await api.refreshAccount(accountId);
      toast.success("Account refreshed", account?.label ?? accountId);
      await load();
    } catch (e) {
      toast.error("Refresh failed", (e as Error).message);
    } finally {
      setRefreshing(false);
    }
  }

  async function handleCopy() {
    if (!account) return;
    setCopying(true);
    try {
      const ok = await copyCookiesJson(api.cookiesUrl(account.id), account.label);
      if (ok) {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      }
    } finally {
      setCopying(false);
    }
  }

  const canExport = !!account && account.enabled && (account.status === "valid" || account.status === "expired");
  const left = account?.expiresAt ? account.expiresAt - Math.floor(Date.now() / 1000) : null;

  return (
    <div className="min-h-full">
      <PageHeader
        leading={
          <Button variant="ghost" size="icon-sm" onClick={onBack} aria-label="Back to dashboard">
            <ArrowLeft className="size-4" />
          </Button>
        }
        title={<span className="truncate">{account?.label ?? "Account"}</span>}
        subtitle={account?.email}
        actions={
          isAdmin && (
            <>
              <Button
                variant="secondary"
                disabled={!canExport || copying}
                onClick={() => void handleCopy()}
                aria-label="Copy session cookie JSON"
                title="Copy this account's own session as Cookie-Editor JSON"
              >
                {copied ? <Check className="size-4 text-brand" /> : <Copy className="size-4" />}
                <span className="hidden sm:inline">{copied ? "Copied" : "Copy JSON"}</span>
              </Button>
              <Button
                size="icon"
                variant="ghost"
                disabled={!canExport}
                onClick={() => {
                  if (!account) return;
                  window.open(api.cookiesUrl(account.id), "_blank");
                  toast.success("Download started", `Session cookie.json for ${account.label}`);
                }}
                aria-label="Download session cookie.json"
                title="Download this account's own session as cookie.json"
              >
                <Download className="size-4" />
              </Button>
              <Button variant="outline" disabled={refreshing || !account?.enabled} onClick={() => void handleRefresh()} aria-label="Sign in again" title="Sign in again now">
                <RefreshCw className={cn("size-4", refreshing && "animate-spin")} />
                <span className="hidden sm:inline">{refreshing ? "Signing in…" : "Refresh"}</span>
              </Button>
            </>
          )
        }
      />

      <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6 sm:px-6 sm:py-8">
        {!account ? (
          <Skeleton className="h-20 w-full rounded-2xl" />
        ) : (
          <section aria-label="Account status" className="kpi-strip">
            <div className="kpi-cell">
              <span className="text-[13px] font-medium text-muted-foreground">Status</span>
              <span className="flex flex-wrap items-center gap-1.5">
                {account.enabled ? <StatusBadge status={account.status} /> : <Badge variant="outline">Disabled</Badge>}
                {account.isPrimary && <Badge variant="soft">Primary</Badge>}
              </span>
            </div>
            <div className="kpi-cell">
              <span className="text-[13px] font-medium text-muted-foreground">Session</span>
              <span
                className={cn(
                  "text-lg font-semibold tabular-nums",
                  left !== null && left <= 3600 && "text-destructive",
                  left !== null && left > 3600 && left < 6 * 3600 && "text-[var(--runway-soon-ink)]",
                )}
                title={account.expiresAt ? `Ends ${fullDate(account.expiresAt)}` : undefined}
              >
                {untilText(account.expiresAt)}
              </span>
            </div>
            <div className="kpi-cell">
              <span className="text-[13px] font-medium text-muted-foreground">Last checked</span>
              <span className="text-lg font-semibold" title={account.lastCheckedAt ? fullDate(account.lastCheckedAt) : undefined}>
                {timeAgo(account.lastCheckedAt)}
              </span>
            </div>
            <div className="kpi-cell">
              <span className="text-[13px] font-medium text-muted-foreground">Apps</span>
              <span className="text-lg font-semibold tabular-nums">{account.appCount}</span>
            </div>
          </section>
        )}

        {account?.lastError && (
          <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-2.5 text-sm text-destructive">
            Last sign-in failed: {account.lastError}
          </p>
        )}

        <AppsExplorer accountId={accountId} />

        {error && <p className="text-sm text-destructive">{error}</p>}
      </main>
    </div>
  );
}

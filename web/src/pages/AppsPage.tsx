import { useCallback, useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { AppsExplorer } from "@/components/AppsExplorer";
import { AppIcon } from "@/components/AppIcon";
import { AccountPicker, EmptyState, SearchField } from "@/components/filters";
import { api, type AccountDto, type AppSearchHitDto, type CatalogSource } from "@/lib/api";
import { PageHeader } from "@/components/PageHeader";

/** Halaman khusus untuk menjelajah katalog app + ambil cookie, lintas akun. */
export function AppsPage({ accountId, onSelectAccount }: { accountId: string | null; onSelectAccount: (id: string) => void }) {
  const [accounts, setAccounts] = useState<AccountDto[] | null>(null);
  const [globalQuery, setGlobalQuery] = useState("");
  const [onlyFetched, setOnlyFetched] = useState(false);
  const [hits, setHits] = useState<AppSearchHitDto[] | null>(null);
  const [jumpTarget, setJumpTarget] = useState<{ appId: string; source: CatalogSource } | null>(null);

  useEffect(() => {
    void api.accounts().then((list) => {
      setAccounts(list);
      // Mulai dari akun aktif pertama, bukan sekadar akun pertama, supaya katalognya terisi.
      if (!accountId && list.length > 0) onSelectAccount((list.find((a) => a.enabled && a.status === "valid") ?? list[0]!).id);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const searchingAll = globalQuery.trim().length > 0 || onlyFetched;
  useEffect(() => {
    if (!searchingAll) {
      setHits(null);
      return;
    }
    let cancelled = false;
    const t = window.setTimeout(() => {
      void api.searchApps(globalQuery, onlyFetched).then((res) => {
        if (!cancelled) setHits(res);
      });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [globalQuery, onlyFetched, searchingAll]);

  const clearJump = useCallback(() => setJumpTarget(null), []);
  const selected = accounts?.find((a) => a.id === accountId) ?? null;

  return (
    <div className="min-h-full">
      <PageHeader title="Apps" subtitle="Fetch cookies or login details for any app, from any account." />

      <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6 sm:px-6 sm:py-8">
        {!accounts ? (
          <Skeleton className="h-9 w-72" />
        ) : accounts.length === 0 ? (
          <EmptyState title="No accounts yet" hint="An admin needs to add an account on the Dashboard before apps appear here." />
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            {accounts.length > 1 && (
              <div className="flex flex-col gap-1.5">
                <span className="text-sm text-muted-foreground">Apps from</span>
                <AccountPicker accounts={accounts} value={accountId} onChange={onSelectAccount} />
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3 sm:ml-auto">
              <SearchField
                value={globalQuery}
                onChange={setGlobalQuery}
                placeholder="Search across all accounts…"
                className="w-full sm:w-64"
              />
              <div className="flex items-center gap-2">
                <Switch id="apps-ready-only" checked={onlyFetched} onCheckedChange={setOnlyFetched} />
                <Label htmlFor="apps-ready-only" className="cursor-pointer text-sm text-muted-foreground">
                  Ready only
                </Label>
              </div>
            </div>
          </div>
        )}

        {searchingAll ? (
          <Card>
            <CardContent className="flex flex-col gap-3 pt-6">
              {hits === null ? (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-16 w-full" />
                </div>
              ) : hits.length === 0 ? (
                <EmptyState
                  title="No matching apps across active accounts"
                  action={
                    <button
                      type="button"
                      onClick={() => {
                        setGlobalQuery("");
                        setOnlyFetched(false);
                      }}
                      className="text-sm font-medium text-brand hover:underline"
                    >
                      Clear search
                    </button>
                  }
                />
              ) : (
                <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {hits.map((hit) => {
                    const ready = hit.fetchedCookieCount > 0 ? `${hit.fetchedCookieCount}/${hit.itemCount} cookies ready` : hit.fetchedCredsCount > 0 ? `${hit.fetchedCredsCount}/${hit.itemCount} creds ready` : `${hit.itemCount} items`;
                    return (
                      <li key={`${hit.accountId}:${hit.appId}`}>
                        <button
                          type="button"
                          onClick={() => {
                            setJumpTarget({ appId: hit.appId, source: hit.hiddenInLive ? "backup" : "live" });
                            onSelectAccount(hit.accountId);
                            setGlobalQuery("");
                            setOnlyFetched(false);
                          }}
                          className="flex h-full w-full items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5 text-left outline-none transition-colors hover:border-brand/50 hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <AppIcon url={hit.url} logo={hit.logo} name={hit.name} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 truncate text-sm font-medium">
                              <span className="truncate">{hit.name}</span>
                              {hit.hiddenInLive && (
                                <Badge variant="outline" className="shrink-0 px-1.5 py-0 text-[10px]">
                                  Hidden
                                </Badge>
                              )}
                            </div>
                            <div className="truncate text-xs text-muted-foreground">
                              <span className="text-foreground/80">{hit.accountLabel}</span> · {ready}
                            </div>
                          </div>
                          <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        ) : (
          <>
            {selected && !selected.enabled && (
              <p className="rounded-xl border border-border bg-secondary/60 px-4 py-2.5 text-sm text-muted-foreground">
                {selected.label} is disabled, so its app list may be out of date.
              </p>
            )}

            {selected && <AppsExplorer accountId={selected.id} initialAppId={jumpTarget?.appId} initialAppSource={jumpTarget?.source} onInitialAppConsumed={clearJump} />}
          </>
        )}
      </main>
    </div>
  );
}

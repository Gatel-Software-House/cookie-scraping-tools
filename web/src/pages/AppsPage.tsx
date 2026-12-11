import { useEffect, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { AppsExplorer } from "@/components/AppsExplorer";
import { AccountPicker, EmptyState } from "@/components/filters";
import { api, type AccountDto } from "@/lib/api";
import { PageHeader } from "@/components/PageHeader";

/** Halaman khusus untuk menjelajah katalog app + ambil cookie, lintas akun. */
export function AppsPage({ accountId, onSelectAccount }: { accountId: string | null; onSelectAccount: (id: string) => void }) {
  const [accounts, setAccounts] = useState<AccountDto[] | null>(null);

  useEffect(() => {
    void api.accounts().then((list) => {
      setAccounts(list);
      // Mulai dari akun aktif pertama, bukan sekadar akun pertama, supaya katalognya terisi.
      if (!accountId && list.length > 0) onSelectAccount((list.find((a) => a.enabled && a.status === "valid") ?? list[0]!).id);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
          accounts.length > 1 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-sm text-muted-foreground">Apps from</span>
              <AccountPicker accounts={accounts} value={accountId} onChange={onSelectAccount} />
            </div>
          )
        )}

        {selected && !selected.enabled && (
          <p className="rounded-xl border border-border bg-secondary/60 px-4 py-2.5 text-sm text-muted-foreground">
            {selected.label} is disabled, so its app list may be out of date.
          </p>
        )}

        {selected && <AppsExplorer accountId={selected.id} />}
      </main>
    </div>
  );
}

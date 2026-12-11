import { useMemo } from "react";
import type { AccountDto } from "@/lib/api";
import { cn } from "@/lib/utils";
import { fmtDuration, fullDate, nowSec } from "./time";

/** Jendela waktu yang "enak dibaca"; dipilih yang pertama >= sisa sesi terlama. */
const WINDOWS = [3600, 3 * 3600, 6 * 3600, 12 * 3600, 86400, 2 * 86400, 3 * 86400, 7 * 86400, 14 * 86400, 30 * 86400, 90 * 86400];

type Row =
  | { kind: "live"; a: AccountDto; left: number }
  | { kind: "dead"; a: AccountDto; text: string; tone: "destructive" | "warning" | "muted" };

function urgency(left: number) {
  if (left < 3600) return "critical";
  if (left < 6 * 3600) return "soon";
  return "ok";
}

/**
 * Timeline "kapan cookie tiap akun habis": satu baris per akun, bar dari
 * sekarang sampai expiresAt, diurutkan dari yang paling cepat habis. Akun yang
 * tidak punya sesi hidup (error / expired / disabled) dikumpulkan di bawah
 * dengan keterangan, bukan bar.
 */
export function SessionRunway({ accounts, onOpenAccount }: { accounts: AccountDto[]; onOpenAccount: (id: string) => void }) {
  const now = nowSec();

  const { rows, windowSec, ticks } = useMemo(() => {
    const rows: Row[] = accounts.map((a): Row => {
      if (!a.enabled) return { kind: "dead", a, text: "Disabled", tone: "muted" };
      if (a.status === "error") return { kind: "dead", a, text: a.lastError || "Sign-in failed", tone: "destructive" };
      if (a.expiresAt && a.expiresAt > now && a.status !== "expired") return { kind: "live", a, left: a.expiresAt - now };
      if (a.expiresAt && a.expiresAt <= now) return { kind: "dead", a, text: `Expired ${fmtDuration(now - a.expiresAt)} ago`, tone: "warning" };
      if (a.status === "refreshing") return { kind: "dead", a, text: "Signing in…", tone: "muted" };
      if (a.status === "valid") return { kind: "dead", a, text: "Signed in; the portal didn't report when this session ends", tone: "muted" };
      return { kind: "dead", a, text: "No session yet", tone: "muted" };
    });
    const order = { destructive: 0, warning: 1, muted: 2 } as const;
    rows.sort((x, y) => {
      if (x.kind === "live" && y.kind === "live") return x.left - y.left;
      if (x.kind === "live") return -1;
      if (y.kind === "live") return 1;
      return order[x.tone] - order[y.tone];
    });
    const longest = Math.max(0, ...rows.map((r) => (r.kind === "live" ? r.left : 0)));
    const windowSec = WINDOWS.find((w) => w >= longest * 1.04) ?? longest * 1.1;
    // Label skala cukup satu satuan ("+23d", "+6h") supaya tidak ramai.
    const ticks = [0.25, 0.5, 0.75, 1].map((f) => ({ f, label: `+${fmtDuration(Math.round(windowSec * f)).split(" ")[0]}` }));
    return { rows, windowSec, ticks };
  }, [accounts, now]);

  const liveCount = rows.filter((r) => r.kind === "live").length;

  return (
    <div className="runway">
      {/* Skala waktu: hanya tampil kalau ada sesi hidup yang perlu diukur. */}
      {liveCount > 0 && (
        <div className="runway-row runway-scale" aria-hidden>
          <span />
          <div className="relative h-5 text-[11px] text-muted-foreground">
            <span className="absolute left-0 top-0 font-medium text-brand">Now</span>
            {ticks.map((t) => (
              <span key={t.f} className="absolute top-0 -translate-x-full tabular-nums" style={{ left: `${t.f * 100}%` }}>
                {t.label}
              </span>
            ))}
          </div>
          <span />
        </div>
      )}

      <ul className="flex flex-col">
        {rows.map((r, i) => {
          const a = r.a;
          const live = r.kind === "live";
          const u = live ? urgency(r.left) : null;
          return (
            <li key={a.id}>
              <button
                type="button"
                onClick={() => onOpenAccount(a.id)}
                className={cn(
                  "runway-row group w-full rounded-lg py-2 text-left outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring",
                  !live && i > 0 && rows[i - 1].kind === "live" && "mt-2 border-t border-dashed border-border pt-3",
                )}
                title={live ? `Session ends ${fullDate(a.expiresAt!)}` : undefined}
              >
                <span className="min-w-0 px-1">
                  <span className="flex items-center gap-1.5 truncate text-sm font-medium text-foreground">
                    {a.label}
                    {a.isPrimary && <span className="rounded bg-soft px-1 text-[10px] font-semibold text-soft-foreground">Primary</span>}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">{a.email}</span>
                </span>

                <span className="runway-track relative block h-7">
                  {live ? (
                    <>
                      {ticks.map((t) => (
                        <span key={t.f} aria-hidden className="absolute inset-y-0 border-l border-dashed border-border" style={{ left: `${t.f * 100}%` }} />
                      ))}
                      <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 rounded-full bg-brand" />
                      <span
                        className="runway-bar absolute left-0 top-1/2 h-3 -translate-y-1/2 rounded-r-full"
                        data-urgency={u}
                        style={{ width: `max(6px, ${(r.left / windowSec) * 100}%)`, animationDelay: `${Math.min(i, 8) * 40}ms` }}
                      />
                    </>
                  ) : (
                    <span
                      className={cn(
                        "absolute inset-y-0 left-0 right-0 flex items-center truncate rounded-md border border-dashed px-2.5 text-xs",
                        r.tone === "destructive" && "border-destructive/40 bg-destructive/5 text-destructive",
                        r.tone === "warning" && "border-warning-foreground/30 bg-warning/30 text-warning-foreground",
                        r.tone === "muted" && "border-border text-muted-foreground",
                      )}
                      title={r.text}
                    >
                      <span className="truncate">{r.text}</span>
                    </span>
                  )}
                </span>

                <span
                  className={cn(
                    "runway-left text-right text-sm font-semibold tabular-nums",
                    u === "critical" && "text-destructive",
                    u === "soon" && "text-[var(--runway-soon-ink)]",
                    u === "ok" && "text-foreground",
                    !live && "font-normal text-muted-foreground",
                  )}
                >
                  {live ? fmtDuration(r.left) : "—"}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

import { useMemo, useState } from "react";
import type { RunDto } from "@/lib/api";
import { cn, plural } from "@/lib/utils";
import { nowSec } from "./time";

type Range = "24h" | "7d";

const RANGES: Record<Range, { count: number; size: number; phrase: string }> = {
  "24h": { count: 24, size: 3600, phrase: "in the last 24 hours" },
  "7d": { count: 7, size: 86400, phrase: "in the last 7 days" },
};

const clock = (ts: number) => new Date(ts * 1000).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
const day = (ts: number) => new Date(ts * 1000).toLocaleDateString(undefined, { weekday: "short", day: "numeric" });

function bucketize(runs: RunDto[], range: Range) {
  const { count, size } = RANGES[range];
  let end: number;
  if (range === "24h") {
    end = Math.ceil((nowSec() + 1) / 3600) * 3600; // akhir jam berjalan
  } else {
    const d = new Date();
    d.setHours(24, 0, 0, 0); // tengah malam berikutnya (waktu lokal)
    end = Math.floor(d.getTime() / 1000);
  }
  const start = end - count * size;
  const buckets = Array.from({ length: count }, (_, i) => ({ from: start + i * size, ok: 0, fail: 0 }));
  for (const r of runs) {
    if (r.at < start || r.at >= end) continue;
    const b = buckets[Math.floor((r.at - start) / size)];
    if (r.ok) b.ok++;
    else b.fail++;
  }
  return buckets;
}

/**
 * Aktivitas worker: satu kolom per jam (24h) atau per hari (7d), bagian bawah =
 * berhasil, atas = gagal. Tidak pakai tooltip melayang -- baris keterangan di
 * atas grafik mengikuti kolom yang di-hover / difokus, lalu kembali ke total.
 */
export function ActivityChart({ runs }: { runs: RunDto[] }) {
  // Kalau 24 jam terakhir kosong tapi minggu ini ada aktivitas, mulai dari 7 hari.
  const [range, setRange] = useState<Range>(() =>
    bucketize(runs, "24h").some((b) => b.ok + b.fail) || !bucketize(runs, "7d").some((b) => b.ok + b.fail) ? "24h" : "7d",
  );
  const [active, setActive] = useState<number | null>(null);

  const { buckets, max, totalOk, totalFail } = useMemo(() => {
    const buckets = bucketize(runs, range);
    const peak = Math.max(1, ...buckets.map((b) => b.ok + b.fail));
    // Batas atas sumbu dibulatkan supaya garis bantu jatuh di angka bulat.
    const step = peak <= 4 ? 2 : peak <= 10 ? 2 : peak <= 25 ? 5 : peak <= 50 ? 10 : Math.ceil(peak / 50) * 10;
    return {
      buckets,
      max: Math.ceil(peak / step) * step,
      totalOk: buckets.reduce((n, b) => n + b.ok, 0),
      totalFail: buckets.reduce((n, b) => n + b.fail, 0),
    };
  }, [runs, range]);

  const { size, phrase } = RANGES[range];
  const sel = active !== null ? buckets[active] : null;
  const span = (b: { from: number }) => (range === "24h" ? `${clock(b.from)}–${clock(b.from + size)}` : day(b.from));
  const tickEvery = range === "24h" ? 6 : 1;
  const empty = totalOk + totalFail === 0;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-h-5 text-sm text-muted-foreground" aria-live="polite">
          {sel ? (
            <>
              <span className="font-medium text-foreground">{span(sel)}</span>{" "}
              {sel.ok + sel.fail === 0 ? (
                "no runs"
              ) : (
                <>
                  {plural(sel.ok, "successful run")}
                  {sel.fail > 0 && <span className="text-destructive">, {sel.fail} failed</span>}
                </>
              )}
            </>
          ) : (
            <>
              <span className="font-medium tabular-nums text-foreground">{plural(totalOk + totalFail, "run")}</span> {phrase}
              {totalFail > 0 ? <span className="text-destructive">, {totalFail} failed</span> : totalOk > 0 && ", none failed"}
            </>
          )}
        </p>
        <div role="group" aria-label="Time range" className="flex gap-0.5 rounded-md bg-secondary p-0.5">
          {(Object.keys(RANGES) as Range[]).map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={range === r}
              onClick={() => {
                setRange(r);
                setActive(null);
              }}
              className={cn(
                "rounded px-2 py-0.5 text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                range === r && "bg-card text-foreground shadow-panel",
              )}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      <div className="relative">
        {/* Garis bantu horizontal di 0, setengah, dan puncak sumbu. */}
        <div aria-hidden className="pointer-events-none absolute inset-0 bottom-5 flex flex-col justify-between">
          {[max, max / 2, 0].map((v) => (
            <div key={v} className="flex items-center gap-2">
              <span className="w-5 shrink-0 text-right text-[10px] tabular-nums text-muted-foreground">{v}</span>
              <span className={cn("h-px flex-1", v === 0 ? "bg-border" : "bg-border/50")} />
            </div>
          ))}
        </div>

        {empty && (
          <p className="absolute inset-x-7 top-1/2 -translate-y-[calc(50%+10px)] text-center text-sm text-muted-foreground">
            No worker runs {phrase}.
            {range === "24h" && runs.length > 0 && (
              <>
                {" "}
                <button type="button" className="font-medium text-brand hover:underline" onClick={() => setRange("7d")}>
                  Show 7 days
                </button>
              </>
            )}
          </p>
        )}

        <div className={cn("relative ml-7 flex h-40 items-end pb-5", range === "24h" ? "gap-[3px]" : "gap-2")} onMouseLeave={() => setActive(null)}>
          {buckets.map((b, i) => {
            const total = b.ok + b.fail;
            const isActive = active === i;
            const last = i === buckets.length - 1;
            return (
              <button
                key={b.from}
                type="button"
                tabIndex={empty ? -1 : 0}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                aria-label={`${span(b)}: ${b.ok} successful, ${b.fail} failed`}
                className={cn(
                  "relative flex h-full flex-1 flex-col justify-end rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isActive && "bg-accent/70",
                )}
              >
                {total > 0 && (
                  <span className="flex w-full flex-col overflow-hidden rounded-t-[3px]" style={{ height: `${(total / max) * 100}%` }}>
                    {b.fail > 0 && <span className="w-full bg-destructive" style={{ flexGrow: b.fail }} />}
                    {b.ok > 0 && <span className={cn("w-full bg-brand", active !== null && !isActive && "opacity-45")} style={{ flexGrow: b.ok }} />}
                  </span>
                )}
                {(i % tickEvery === 0 || last) && (
                  <span
                    className={cn(
                      "absolute -bottom-5 whitespace-nowrap text-[10px] tabular-nums text-muted-foreground",
                      range === "24h" ? (last ? "right-0" : "left-0") : "inset-x-0 text-center",
                    )}
                  >
                    {range === "24h" ? (last ? "Now" : clock(b.from)) : last ? "Today" : day(b.from)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex items-center gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px] bg-brand" /> Successful
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px] bg-destructive" /> Failed
        </span>
      </div>
    </div>
  );
}

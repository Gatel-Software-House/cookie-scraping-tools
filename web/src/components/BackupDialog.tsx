import { useEffect, useState } from "react";
import { Archive, CircleCheck, CircleX, Download, MinusCircle, RefreshCw, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api, type BackupJobDto, type BackupStatusDto } from "@/lib/api";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

/** Unduh bundel JSON semua cookie app yang tersimpan. */
function downloadBundle() {
  const a = document.createElement("a");
  a.href = api.backupUrl();
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/**
 * Job backup berjalan di server: memindai katalog app tiap akun, mengambil
 * cookie item yang belum punya snapshot satu per satu dengan jeda, dan berhenti
 * di batas harian per app. Dialog ini memantau progres dan menyediakan unduhan.
 */
export function BackupDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [status, setStatus] = useState<BackupStatusDto | null>(null);
  const [job, setJob] = useState<BackupJobDto | null>(null);
  const [delay, setDelay] = useState("30");
  const [dailyCap, setDailyCap] = useState("10");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(() => Math.floor(Date.now() / 1000));

  const running = job?.status === "running";
  const preview = status?.preview;

  // Muat default sekali tiap dialog dibuka.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setError(null);
    api.backupStatus().then(
      (s) => {
        if (!alive) return;
        setStatus(s);
        setJob(s.job);
        setDelay(String(s.defaultDelaySec));
        setDailyCap(String(s.defaultDailyCap));
      },
      (e: Error) => alive && setError(e.message),
    );
    return () => {
      alive = false;
    };
  }, [open]);

  // Polling status + preview (preview ikut nilai input selama job belum jalan).
  useEffect(() => {
    if (!open) return;
    let alive = true;
    const load = () => {
      const d = Number(delay);
      const c = Number(dailyCap);
      api.backupStatus(Number.isFinite(d) ? Math.round(d) : undefined, Number.isFinite(c) ? Math.round(c) : undefined).then(
        (s) => {
          if (!alive) return;
          setStatus(s);
          setJob(s.job);
          setError(null);
        },
        (e: Error) => alive && setError(e.message),
      );
    };
    load();
    const t = setInterval(load, 2000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [open, delay, dailyCap]);

  // Detik berjalan untuk hitungan mundur jeda.
  useEffect(() => {
    if (!open || !running) return;
    const t = setInterval(() => setTick(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, [open, running]);

  async function start() {
    const d = Number(delay);
    const c = Number(dailyCap);
    if (!Number.isFinite(d) || !Number.isFinite(c)) {
      toast.error("Invalid settings", "Enter the delay and daily cap in numbers.");
      return;
    }
    setBusy(true);
    try {
      const res = await api.startBackup(Math.round(d), Math.round(c));
      setJob(res.job);
      toast.success(
        "App cookie backup started",
        `${plural(res.job.totalItems, "item")} scanned, ${res.job.delaySec}s delay, cap ${res.job.dailyCap}/app/24h.`,
      );
      const s = await api.backupStatus();
      setStatus(s);
      setJob(s.job);
    } catch (e) {
      toast.error("Could not start backup", (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    setBusy(true);
    try {
      await api.cancelBackup();
      toast.success("Backup cancelled", "The item currently being fetched will finish first.");
      const s = await api.backupStatus();
      setStatus(s);
      setJob(s.job);
    } catch (e) {
      toast.error("Could not cancel", (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const min = status?.minDelaySec ?? 5;
  const max = status?.maxDelaySec ?? 900;
  const minCap = status?.minDailyCap ?? 1;
  const maxCap = status?.maxDailyCap ?? 100;
  const secondsLeft = job?.nextRunAt ? Math.max(0, job.nextRunAt - tick) : null;
  const percent = job && job.totalItems ? Math.round((job.completed / job.totalItems) * 100) : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Archive className="size-4 text-muted-foreground" /> Backup app cookies
          </DialogTitle>
          <DialogDescription>
            Scans every enabled account&apos;s app catalog (Netflix, Canva, ChatGPT, …). Items that already have saved cookies are
            reused; missing ones are fetched <strong>one at a time</strong> with a delay, and each app is capped per 24 hours so
            the provider&apos;s daily limit is never exceeded. Everything is then saved as one JSON bundle.
          </DialogDescription>
        </DialogHeader>

        {error && <p className="text-sm text-destructive">{error}</p>}

        {!running && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="backup-delay">Delay between requests (seconds)</Label>
                <Input
                  id="backup-delay"
                  type="number"
                  min={min}
                  max={max}
                  step={1}
                  className="w-40"
                  value={delay}
                  onChange={(e) => setDelay(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="backup-cap">Daily cap per app</Label>
                <Input
                  id="backup-cap"
                  type="number"
                  min={minCap}
                  max={maxCap}
                  step={1}
                  className="w-40"
                  value={dailyCap}
                  onChange={(e) => setDailyCap(e.target.value)}
                />
              </div>
              <Button disabled={busy || !delay || !dailyCap} onClick={() => void start()}>
                {job?.status === "done" || job?.status === "cancelled" || job?.status === "failed" ? (
                  <>
                    <RefreshCw className="size-4" /> Run again
                  </>
                ) : (
                  <>
                    <Archive className="size-4" /> Start backup
                  </>
                )}
              </Button>
            </div>

            {preview && (
              <div className="rounded-xl border border-border/70 bg-muted/40 p-3.5 text-sm">
                <div className="font-medium">
                  {plural(preview.items, "item")} across {plural(preview.apps, "app")} / {plural(preview.accounts, "account")}
                </div>
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span>{plural(preview.ready, "item")} already saved</span>
                  <span>{preview.fetchable} to fetch now</span>
                  {preview.capped > 0 && <span>{preview.capped} blocked by the 24h limit</span>}
                  {preview.fetchable > 0 && <span>est. ~{preview.estimatedMinutes} min</span>}
                </div>
                {preview.fetchable === 0 && preview.ready > 0 && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Everything that can be fetched is already saved. You can download the bundle now.
                  </p>
                )}
                {preview.fetchable === 0 && preview.ready === 0 && preview.capped > 0 && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    All items are blocked by the 24h limit. Wait for the window to pass, or raise the daily cap.
                  </p>
                )}
              </div>
            )}

            <p className="text-xs text-muted-foreground">
              Delay allowed {min}-{max}s, cap {minCap}-{maxCap} per app per 24h. Manual &quot;Get&quot; clicks also count toward
              the cap. Failed attempts are counted too — the provider counts them.
            </p>
          </div>
        )}

        {job && (
          <div className="flex flex-col gap-3 rounded-xl border border-border/70 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="min-w-0 font-medium">
                {job.status === "running"
                  ? job.currentItemName
                    ? `${job.currentAccountLabel ?? job.currentAccountId}: ${job.currentAppName ? `${job.currentAppName} · ` : ""}${job.currentItemName}`
                    : "Preparing…"
                  : job.status === "done"
                    ? "Backup finished"
                    : job.status === "cancelled"
                      ? "Backup cancelled"
                      : "Backup failed"}
              </span>
              <Badge variant={job.status === "done" ? "success" : job.status === "failed" ? "destructive" : "secondary"}>
                {job.completed}/{job.totalItems} items
              </Badge>
            </div>
            <Progress value={percent} />
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="text-foreground">{job.fetched} fetched</span>
              <span>{job.existing} already saved</span>
              <span>{job.capped} capped</span>
              <span className={job.failed ? "text-destructive" : ""}>{job.failed} failed</span>
              {job.status === "running" && secondsLeft !== null && secondsLeft > 0 && <span>next in {secondsLeft}s</span>}
              {job.finishedAt && <span>finished {new Date(job.finishedAt * 1000).toLocaleTimeString("en-GB")}</span>}
            </div>
            {job.error && <p className="text-xs text-destructive">{job.error}</p>}

            {job.results.length > 0 && (
              <ul className="flex max-h-52 flex-col gap-1 overflow-y-auto pr-1 text-sm">
                {job.results.map((r) => (
                  <li key={`${r.accountId}-${r.appId}-${r.itemId}`} className="flex items-center gap-2">
                    {r.outcome === "fetched" ? (
                      <CircleCheck className="size-4 shrink-0 text-success-foreground" />
                    ) : r.outcome === "capped" ? (
                      <MinusCircle className="size-4 shrink-0 text-muted-foreground" />
                    ) : (
                      <CircleX className="size-4 shrink-0 text-destructive" />
                    )}
                    <span className="min-w-0 flex-1 truncate">
                      {r.appName} · {r.itemName}
                      <span className="text-muted-foreground"> — {r.accountLabel}</span>
                    </span>
                    <span
                      className={cn(
                        "shrink-0 text-xs",
                        r.outcome === "error"
                          ? "text-destructive"
                          : r.outcome === "capped"
                            ? "text-muted-foreground"
                            : "text-muted-foreground",
                      )}
                    >
                      {r.outcome === "fetched"
                        ? plural(r.cookieCount ?? 0, "cookie")
                        : r.outcome === "capped"
                          ? "daily cap"
                          : (r.error ?? "failed")}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {running && (
              <Button variant="outline" size="sm" className="self-start" disabled={busy} onClick={() => void cancel()}>
                <XCircle className="size-3.5" /> Cancel after current item
              </Button>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button variant="secondary" onClick={downloadBundle} disabled={running}>
            <Download className="size-4" /> Download bundle
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

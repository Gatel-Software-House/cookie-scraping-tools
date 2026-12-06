import { useEffect, useState } from "react";
import { Archive, CircleCheck, CircleX, Download, RefreshCw, XCircle } from "lucide-react";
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

/** Unduh satu bundel JSON berisi cookie terbaru semua akun aktif. */
function downloadBundle() {
  const a = document.createElement("a");
  a.href = api.backupUrl();
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * Job backup berjalan di server: login akun satu per satu dengan jeda agar
 * tidak memicu ban. Dialog ini hanya memantau progres dan menyediakan unduhan.
 */
export function BackupDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [status, setStatus] = useState<BackupStatusDto | null>(null);
  const [job, setJob] = useState<BackupJobDto | null>(null);
  const [delay, setDelay] = useState("30");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(() => Math.floor(Date.now() / 1000));

  const running = job?.status === "running";

  useEffect(() => {
    if (!open) return;
    let alive = true;
    api.backupStatus().then(
      (s) => {
        if (!alive) return;
        setStatus(s);
        setJob(s.job);
        setDelay(String(s.defaultDelaySec));
        setError(null);
      },
      (e: Error) => alive && setError(e.message),
    );
    return () => {
      alive = false;
    };
  }, [open]);

  // Polling progres job selama dialog terbuka.
  useEffect(() => {
    if (!open) return;
    const load = () =>
      api.backupStatus().then(
        (s) => {
          setStatus(s);
          setJob(s.job);
        },
        (e: Error) => setError(e.message),
      );
    const t = setInterval(() => void load(), 2000);
    return () => clearInterval(t);
  }, [open]);

  // Detik berjalan untuk hitungan mundur jeda.
  useEffect(() => {
    if (!open || !running) return;
    const t = setInterval(() => setTick(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, [open, running]);

  async function start() {
    const n = Number(delay);
    if (!Number.isFinite(n)) {
      toast.error("Invalid delay", "Enter the delay in seconds.");
      return;
    }
    setBusy(true);
    try {
      const res = await api.startBackup(Math.round(n));
      setJob(res.job);
      toast.success("Backup started", `${res.job.total} account(s), ${res.job.delaySec}s between each.`);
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
      toast.success("Backup cancelled", "The account currently signing in will finish first.");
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
  const secondsLeft = job?.nextRunAt ? Math.max(0, job.nextRunAt - tick) : null;
  const percent = job && job.total ? Math.round((job.completed / job.total) * 100) : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Archive className="size-4 text-muted-foreground" /> Backup all cookies
          </DialogTitle>
          <DialogDescription>
            Signs in to every enabled account <strong>one at a time</strong>, waits the configured delay between accounts, then
            saves all cookies into one JSON bundle. The delay keeps the login pattern natural and avoids triggering a ban.
          </DialogDescription>
        </DialogHeader>

        {error && <p className="text-sm text-destructive">{error}</p>}

        {!running && (
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="backup-delay">Delay between accounts (seconds)</Label>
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
            <Button disabled={busy || !delay} onClick={() => void start()}>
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
            <p className="basis-full text-xs text-muted-foreground">
              Allowed {min}-{max} seconds. Each account is fully signed in and its latest cookie snapshot is saved.
            </p>
          </div>
        )}

        {job && (
          <div className="flex flex-col gap-3 rounded-xl border border-border/70 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-medium">
                {job.status === "running"
                  ? job.currentId
                    ? `Signing in: ${job.currentLabel ?? job.currentId}`
                    : "Waiting…"
                  : job.status === "done"
                    ? "Backup finished"
                    : job.status === "cancelled"
                      ? "Backup cancelled"
                      : "Backup failed"}
              </span>
              <Badge variant={job.status === "done" ? "success" : job.status === "failed" ? "destructive" : "secondary"}>
                {job.completed}/{job.total} accounts
              </Badge>
            </div>
            <Progress value={percent} />
            <div className="text-xs text-muted-foreground">
              {job.status === "running" && secondsLeft !== null && secondsLeft > 0
                ? `Next account in ${secondsLeft}s`
                : job.finishedAt
                  ? `Finished ${new Date(job.finishedAt * 1000).toLocaleTimeString("en-GB")}`
                  : "Starting…"}
              {job.error && ` · ${job.error}`}
            </div>

            {job.results.length > 0 && (
              <ul className="flex max-h-44 flex-col gap-1 overflow-y-auto pr-1 text-sm">
                {job.results.map((r) => (
                  <li key={r.id} className="flex items-center gap-2">
                    {r.ok ? (
                      <CircleCheck className="size-4 shrink-0 text-success-foreground" />
                    ) : (
                      <CircleX className="size-4 shrink-0 text-destructive" />
                    )}
                    <span className="min-w-0 flex-1 truncate">{r.label}</span>
                    <span className={cn("shrink-0 text-xs", r.ok ? "text-muted-foreground" : "text-destructive")}>
                      {r.ok ? `${r.cookieCount ?? 0} cookies` : r.error ?? "failed"}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {running && (
              <Button variant="outline" size="sm" className="self-start" disabled={busy} onClick={() => void cancel()}>
                <XCircle className="size-3.5" /> Cancel after current account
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

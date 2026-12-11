import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api, type BulkAccountResultDto } from "@/lib/api";
import { toast } from "@/lib/toast";

export function BulkAccountDialog({
  open,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void | Promise<void>;
}) {
  const [lines, setLines] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BulkAccountResultDto | null>(null);

  useEffect(() => {
    if (!open) return;
    setLines("");
    setEnabled(true);
    setBusy(false);
    setResult(null);
  }, [open]);

  const preview = useMemo(() => {
    let valid = 0;
    let invalid = 0;
    for (const raw of lines.split(/\r?\n/)) {
      if (!raw.trim()) continue;
      const sep = raw.indexOf("|");
      const user = sep > 0 ? raw.slice(0, sep).trim() : "";
      const pass = sep > 0 ? raw.slice(sep + 1) : "";
      if (sep > 0 && user.length > 0 && !/\s/.test(user) && pass.length > 0) valid++;
      else invalid++;
    }
    return { valid, invalid, total: valid + invalid };
  }, [lines]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    try {
      const res = await api.bulkCreateAccounts({ lines, active: enabled });
      if (res.created.length > 0) {
        toast.success(
          "Bulk import finished",
          `${res.created.length} added${res.skipped.length ? `, ${res.skipped.length} skipped` : ""}${res.errors.length ? `, ${res.errors.length} failed` : ""}.`,
        );
        await onSaved();
      } else if (res.skipped.length > 0 && res.errors.length === 0) {
        toast.error("No new accounts added", `All ${res.skipped.length} account(s) already exist.`);
      }
      if (res.skipped.length === 0 && res.errors.length === 0) {
        onOpenChange(false);
      } else {
        setResult(res);
      }
    } catch (err) {
      toast.error("Bulk import failed", (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Bulk add accounts</DialogTitle>
          <DialogDescription>
            Paste one account per line using <code className="font-mono text-xs text-foreground">username|password</code>.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="bulk-accounts-lines">Accounts (username|password)</Label>
              {preview.total > 0 && (
                <span className="text-xs tabular-nums text-muted-foreground">
                  {preview.valid} ready{preview.invalid > 0 ? ` · ${preview.invalid} invalid` : ""}
                </span>
              )}
            </div>
            <Textarea
              id="bulk-accounts-lines"
              autoFocus
              rows={7}
              value={lines}
              onChange={(e) => {
                setLines(e.target.value);
                if (result) setResult(null);
              }}
              placeholder={"user1@example.com|password123\nuser2@example.com|password456"}
              className="max-h-60 font-mono text-xs"
            />
          </div>

          <label className="flex items-center justify-between gap-3 rounded-xl border border-border/70 px-3 py-2.5">
            <span className="flex flex-col">
              <span className="text-sm font-medium">Enable added accounts</span>
              <span className="text-xs text-muted-foreground">Enabled accounts are checked automatically by the worker.</span>
            </span>
            <Switch checked={enabled} onCheckedChange={setEnabled} />
          </label>

          {result && (
            <div className="flex max-h-40 flex-col gap-1.5 overflow-y-auto rounded-xl border border-border bg-surface/60 p-3 text-xs">
              <div className="font-medium text-foreground">
                Added {result.created.length}, skipped {result.skipped.length}, failed {result.errors.length}
              </div>
              {result.errors.map((err) => (
                <div key={`err-${err.line}-${err.username}`} className="text-destructive">
                  Line {err.line}
                  {err.username ? ` (${err.username})` : ""}: {err.reason}
                </div>
              ))}
              {result.skipped.map((s) => (
                <div key={`skip-${s.line}-${s.username}`} className="text-muted-foreground">
                  Line {s.line} ({s.username}): {s.reason}
                </div>
              ))}
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {result ? "Close" : "Cancel"}
            </Button>
            <Button type="submit" disabled={busy || preview.total === 0}>
              {busy ? "Importing…" : `Import${preview.valid > 0 ? ` (${preview.valid})` : ""}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

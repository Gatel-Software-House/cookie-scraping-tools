import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api, type AccountDto } from "@/lib/api";
import { toast } from "@/lib/toast";

/**
 * Form tambah/ubah akun login otomatis. Akun "env" tidak bisa diubah di sini
 * (kredensialnya dari .env) -- hanya akun buatan dashboard ("ui") yang bisa
 * diedit/dihapus.
 */
export function AccountFormDialog({
  open,
  onOpenChange,
  account,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null = tambah akun baru; AccountDto = ubah akun buatan dashboard. */
  account: AccountDto | null;
  onSaved: () => void | Promise<void>;
}) {
  const editing = !!account;
  const [label, setLabel] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLabel(account?.label ?? "");
    setEmail(account?.email ?? "");
    setPassword("");
    setEnabled(account?.enabled ?? true);
    setConfirmDelete(false);
    setBusy(false);
  }, [open, account]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (account) {
        await api.updateAccount(account.id, {
          label: label.trim() || email.trim(),
          email: email.trim(),
          ...(password ? { password } : {}),
          active: enabled,
        });
        toast.success("Account updated", label.trim() || email.trim());
      } else {
        if (!password) {
          toast.error("Password required", "Enter the password for this account.");
          setBusy(false);
          return;
        }
        await api.createAccount({ label: label.trim() || undefined, email: email.trim(), password, active: enabled });
        toast.success("Account added", `${label.trim() || email.trim()} is ready; the worker will sign in automatically.`);
      }
      await onSaved();
      onOpenChange(false);
    } catch (err) {
      toast.error(account ? "Could not update account" : "Could not add account", (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!account) return;
    setBusy(true);
    try {
      await api.deleteAccount(account.id);
      toast.success("Account deleted", account.label);
      await onSaved();
      onOpenChange(false);
    } catch (err) {
      toast.error("Could not delete account", (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit account" : "Add login account"}</DialogTitle>
          <DialogDescription>
            {editing
              ? "Changes are saved immediately. A new email or password forces the next sign-in."
              : "The worker signs in with these credentials automatically. The password is stored encrypted."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void submit(e)} className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="acc-label">Label (optional)</Label>
            <Input
              id="acc-label"
              autoFocus
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Premium account 3"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="acc-email">Email / Username</Label>
            <Input
              id="acc-email"
              type="text"
              autoComplete="off"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com or username"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="acc-password">{editing ? "New password (optional)" : "Password"}</Label>
            <Input
              id="acc-password"
              type="password"
              autoComplete="new-password"
              required={!editing}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={editing ? "Leave blank to keep the current password" : ""}
            />
          </div>
          <label className="flex items-center justify-between gap-3 rounded-xl border border-border/70 px-3 py-2.5">
            <span className="flex min-w-0 flex-col">
              <span className="text-sm font-medium">Enabled</span>
              <span className="text-xs text-muted-foreground">Disabled accounts are skipped by the worker and by backup.</span>
            </span>
            <Switch checked={enabled} onCheckedChange={setEnabled} />
          </label>
          <DialogFooter>
            {editing && account?.source === "ui" && (
              <div className="sm:mr-auto">
                {confirmDelete ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => void remove()}>
                      Confirm delete
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <Button type="button" size="sm" variant="ghost" className="text-destructive" onClick={() => setConfirmDelete(true)}>
                    <Trash2 className="size-3.5" /> Delete
                  </Button>
                )}
              </div>
            )}
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !email.trim() || (!editing && !password)}>
              {busy ? "Saving…" : editing ? "Save changes" : "Add account"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

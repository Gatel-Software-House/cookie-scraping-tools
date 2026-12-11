import { useEffect, useMemo, useState } from "react";
import { CalendarClock, Clock, KeyRound, LogOut, MoreHorizontal, ShieldCheck, Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState, ResultCount, SearchField, SegmentedFilter } from "@/components/filters";
import { api, type SessionSettingsDto, type UserDto } from "@/lib/api";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";

const DAY = 86400;
const nowSec = () => Math.floor(Date.now() / 1000);
const formatDate = (ts: number) => new Date(ts * 1000).toLocaleDateString(undefined, { dateStyle: "medium" });
const fullTime = (ts: number) => new Date(ts * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const minutesOf = (sec: number) => Math.round(sec / 60);

function ago(ts: number | null) {
  if (!ts) return "Never signed in";
  const s = nowSec() - ts;
  if (s < 60) return "Just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < DAY) return `${Math.floor(s / 3600)}h ago`;
  if (s < 30 * DAY) return `${Math.floor(s / DAY)}d ago`;
  return formatDate(ts);
}

/** input type="date" (YYYY-MM-DD, waktu lokal) -> akhir hari itu (unix seconds). */
const endOfDayToUnix = (dateStr: string): number => Math.floor(new Date(`${dateStr}T23:59:59`).getTime() / 1000);
/** unix seconds -> input type="date" value, di zona waktu lokal (bukan UTC) supaya tidak geser hari. */
function unixToDateInput(sec: number): string {
  const d = new Date(sec * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

type Filter = "all" | "active" | "expiring" | "expired";
type Sort = "recent" | "name" | "expiry" | "newest";

/** Akun aktif yang habis dalam 7 hari ke depan. */
const expiringSoon = (u: UserDto) => u.active && u.expiresAt != null && u.expiresAt - nowSec() < 7 * DAY;

function validity(u: UserDto): { text: string; tone: "ok" | "soon" | "expired" | "none" } {
  if (!u.active) return { text: u.expiresAt ? `Expired ${formatDate(u.expiresAt)}` : "Inactive", tone: "expired" };
  if (u.expiresAt == null) return { text: "No expiry", tone: "none" };
  const days = Math.ceil((u.expiresAt - nowSec()) / DAY);
  return { text: days <= 1 ? "Expires today" : `${days} days left`, tone: days <= 7 ? "soon" : "ok" };
}

/** Sesi login & masa berlaku default -- lihat /api/settings/session di server. */
function SessionSecurityCard({ onSaved }: { onSaved: (s: SessionSettingsDto) => void }) {
  const [settings, setSettings] = useState<SessionSettingsDto | null>(null);
  const [minutes, setMinutes] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    api.sessionSettings().then(
      (s) => {
        setSettings(s);
        setMinutes(String(minutesOf(s.ttlSec)));
        onSaved(s);
      },
      (e: Error) => setLoadError(e.message),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const { ttlSec } = await api.setSessionTtl(Math.round(Number(minutes) * 60));
      const next = settings ? { ...settings, ttlSec } : null;
      setSettings(next);
      if (next) onSaved(next);
      setMinutes(String(minutesOf(ttlSec)));
      toast.success("Session lifetime saved", `New sign-ins expire after ${minutesOf(ttlSec)} minutes. Current sessions keep their old expiry.`);
    } catch (e) {
      toast.error("Could not save", (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (loadError) return <p className="text-sm text-destructive">{loadError}</p>;
  if (!settings) return <Skeleton className="h-32 w-full rounded-2xl" />;
  const minMinutes = Math.max(1, Math.ceil(settings.minSec / 60));
  const maxMinutes = Math.floor(settings.maxSec / 60);
  const dirty = minutes !== String(minutesOf(settings.ttlSec));

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="size-4 text-brand" /> Default session lifetime
        </CardTitle>
        <CardDescription>
          How long a sign-in lasts before the dashboard asks for the password again. Signing in somewhere else ends the previous session right away.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={(e) => void save(e)} className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="session-ttl">Minutes</Label>
            <Input id="session-ttl" type="number" min={minMinutes} max={maxMinutes} step={1} className="w-32" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
          </div>
          <div className="flex gap-1">
            {[30, 60, 240, 720].filter((m) => m >= minMinutes && m <= maxMinutes).map((m) => (
              <Button key={m} type="button" size="sm" variant={Number(minutes) === m ? "secondary" : "ghost"} onClick={() => setMinutes(String(m))}>
                {m < 60 ? `${m}m` : `${m / 60}h`}
              </Button>
            ))}
          </div>
          <Button type="submit" disabled={busy || !minutes || !dirty}>
            {busy ? "Saving…" : "Save"}
          </Button>
          <p className="basis-full text-xs text-muted-foreground">
            Between {minMinutes} and {maxMinutes} minutes. Applies to new sign-ins only; a user with their own lifetime keeps it.
          </p>
        </form>
      </CardContent>
    </Card>
  );
}

function AddUserDialog({ open, onOpenChange, onAdded }: { open: boolean; onOpenChange: (o: boolean) => void; onAdded: () => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setUsername("");
    setPassword("");
    setExpiresOn("");
  }, [open]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const expiresAt = expiresOn ? endOfDayToUnix(expiresOn) : null;
      await api.createUser(username, password, expiresAt);
      toast.success("User added", `${username.trim().toLowerCase()}${expiresAt ? `, valid through ${formatDate(expiresAt)}` : ""}`);
      onOpenChange(false);
      onAdded();
    } catch (err) {
      toast.error("Could not add user", (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const preset = (days: number) => setExpiresOn(unixToDateInput(nowSec() + days * DAY));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add user</DialogTitle>
          <DialogDescription>Users can browse apps and fetch or download cookies. They cannot change accounts or settings.</DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="new-username">Username</Label>
            <Input id="new-username" autoFocus autoComplete="off" value={username} onChange={(e) => setUsername(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="new-password">Password</Label>
            <Input id="new-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            <span className={cn("text-xs", password && password.length < 8 ? "text-destructive" : "text-muted-foreground")}>At least 8 characters.</span>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="new-expires">Valid through (optional)</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Input id="new-expires" type="date" className="w-44" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />
              {[7, 30, 90].map((d) => (
                <Button key={d} type="button" size="sm" variant="ghost" onClick={() => preset(d)}>
                  {d} days
                </Button>
              ))}
            </div>
            <span className="text-xs text-muted-foreground">Leave empty for an account that never expires.</span>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !username.trim() || password.length < 8}>
              {busy ? "Adding…" : "Add user"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Editor = { id: number; kind: "password" | "validity" | "session" | "delete" } | null;

export function UsersPage() {
  const [users, setUsers] = useState<UserDto[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [editor, setEditor] = useState<Editor>(null);
  const [value, setValue] = useState(""); // isi form editor yang sedang terbuka
  const [defaultTtlSec, setDefaultTtlSec] = useState<number | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("recent");
  const [search, setSearch] = useState("");

  const load = () => api.users().then(setUsers, (e: Error) => setLoadError(e.message));
  useEffect(() => {
    void load();
  }, []);

  /** true kalau berhasil. */
  async function run(action: () => Promise<unknown>, success: string, detail?: string) {
    setBusy(true);
    try {
      await action();
      toast.success(success, detail);
      await load();
      return true;
    } catch (e) {
      toast.error("Action failed", (e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  function open(u: UserDto, kind: NonNullable<Editor>["kind"]) {
    setEditor({ id: u.id, kind });
    setValue(
      kind === "validity" ? (u.expiresAt != null ? unixToDateInput(u.expiresAt) : "") : kind === "session" ? (u.sessionTtlSec != null ? String(minutesOf(u.sessionTtlSec)) : "") : "",
    );
  }

  async function extend(u: UserDto, days: number) {
    // Perpanjang dari tanggal habis yang masih berlaku, atau dari hari ini kalau sudah lewat.
    const from = u.expiresAt != null && u.expiresAt > nowSec() ? u.expiresAt : nowSec();
    const expiresAt = endOfDayToUnix(unixToDateInput(from + days * DAY));
    if (await run(() => api.setUserExpiry(u.id, expiresAt), "Validity extended", `${u.username} is valid through ${formatDate(expiresAt)}.`)) setEditor(null);
  }

  const counts = useMemo(() => {
    const list = users ?? [];
    return {
      all: list.length,
      active: list.filter((u) => u.active).length,
      expiring: list.filter(expiringSoon).length,
      expired: list.filter((u) => !u.active).length,
    };
  }, [users]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (users ?? []).filter(
      (u) =>
        (filter === "all" || (filter === "active" && u.active) || (filter === "expiring" && expiringSoon(u)) || (filter === "expired" && !u.active)) &&
        (!q || u.username.toLowerCase().includes(q)),
    );
    const by: Record<Sort, (a: UserDto, b: UserDto) => number> = {
      recent: (a, b) => (b.lastLoginAt ?? 0) - (a.lastLoginAt ?? 0),
      name: (a, b) => a.username.localeCompare(b.username),
      expiry: (a, b) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity),
      newest: (a, b) => b.createdAt - a.createdAt,
    };
    return list.sort(by[sort]);
  }, [users, filter, search, sort]);

  const filtering = filter !== "all" || !!search;

  return (
    <div className="min-h-full">
      <PageHeader
        title="Users"
        subtitle="People who can sign in to this dashboard."
        actions={
          <Button onClick={() => setAddOpen(true)}>
            <UserPlus className="size-4" />
            <span className="hidden sm:inline">Add user</span>
          </Button>
        }
      />

      <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6 sm:gap-6 sm:px-6 sm:py-8">
        {loadError && <p className="text-sm text-destructive">{loadError}</p>}

        <Card>
          <CardHeader className="grid-cols-[minmax(0,1fr)] gap-3">
            <div>
              <CardTitle>Dashboard users</CardTitle>
              <CardDescription>The admin account comes from ADMIN_USERNAME and ADMIN_PASSWORD in .env and is not listed here.</CardDescription>
            </div>
            <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
              <SegmentedFilter<Filter>
                label="Filter users"
                value={filter}
                onChange={setFilter}
                options={[
                  { value: "all", label: "All", count: counts.all },
                  { value: "active", label: "Active", count: counts.active },
                  { value: "expiring", label: "Expiring in 7 days", count: counts.expiring, tone: "alert" },
                  { value: "expired", label: "Expired", count: counts.expired },
                ]}
              />
              <div className="flex gap-2">
                <SearchField value={search} onChange={setSearch} placeholder="Search username" className="flex-1 lg:w-56" />
                <Select value={sort} onValueChange={(v) => setSort(v as Sort)}>
                  <SelectTrigger className="w-44" aria-label="Sort users">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="recent">Last signed in</SelectItem>
                    <SelectItem value="expiry">Expires soonest</SelectItem>
                    <SelectItem value="name">Name A–Z</SelectItem>
                    <SelectItem value="newest">Newest first</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {!users ? (
              <div className="flex flex-col gap-2">
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
              </div>
            ) : users.length === 0 ? (
              <EmptyState
                title="No users yet"
                hint="Add a user to let someone browse apps and download cookies without admin rights."
                action={
                  <Button onClick={() => setAddOpen(true)}>
                    <UserPlus className="size-4" /> Add user
                  </Button>
                }
              />
            ) : visible.length === 0 ? (
              <EmptyState
                title="No users match these filters"
                action={
                  filtering && (
                    <button type="button" onClick={() => { setFilter("all"); setSearch(""); }} className="text-sm font-medium text-brand hover:underline">
                      Clear filters
                    </button>
                  )
                }
              />
            ) : (
              <>
                <ResultCount shown={visible.length} total={users.length} noun="users" onReset={() => { setFilter("all"); setSearch(""); }} />
                <ul className="flex flex-col divide-y divide-border/60">
                  {visible.map((u) => {
                    const v = validity(u);
                    const ed = editor?.id === u.id ? editor.kind : null;
                    return (
                      <li key={u.id} className="py-3">
                        <div className="grid grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 md:grid-cols-[2.25rem_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
                          <span
                            aria-hidden
                            className={cn(
                              "grid size-9 place-content-center rounded-full text-xs font-semibold uppercase",
                              u.active ? "bg-accent text-brand" : "bg-secondary text-muted-foreground",
                            )}
                          >
                            {u.username.slice(0, 2)}
                          </span>
                          <div className="min-w-0">
                            <div className={cn("truncate text-sm font-semibold", !u.active && "text-muted-foreground")}>{u.username}</div>
                            <div className="text-xs text-muted-foreground" title={u.lastLoginAt ? fullTime(u.lastLoginAt) : undefined}>
                              {ago(u.lastLoginAt)}
                            </div>
                          </div>
                          <div className="col-start-2 row-start-2 flex flex-wrap gap-x-3 text-xs md:col-start-auto md:row-start-auto md:block">
                            <span
                              className={cn(
                                "font-medium",
                                v.tone === "expired" && "text-destructive",
                                v.tone === "soon" && "text-[var(--runway-soon-ink)]",
                                v.tone === "ok" && "text-foreground",
                                v.tone === "none" && "text-muted-foreground",
                              )}
                              title={u.expiresAt ? `Valid through ${formatDate(u.expiresAt)}` : undefined}
                            >
                              {v.text}
                            </span>
                            <span className="text-muted-foreground md:hidden">
                              Session {u.sessionTtlSec != null ? `${minutesOf(u.sessionTtlSec)} min` : "default"}
                            </span>
                          </div>
                          <div className="hidden text-xs text-muted-foreground md:block">
                            {u.sessionTtlSec != null ? (
                              <span className="text-foreground">{minutesOf(u.sessionTtlSec)} min session</span>
                            ) : (
                              <>Default session{defaultTtlSec != null && ` (${minutesOf(defaultTtlSec)} min)`}</>
                            )}
                          </div>
                          <div className="col-start-3 row-span-2 row-start-1 flex items-center gap-1 md:col-start-auto md:row-span-1 md:row-start-auto">
                            <Button size="sm" variant="outline" className="hidden sm:inline-flex" onClick={() => (ed === "validity" ? setEditor(null) : open(u, "validity"))}>
                              <CalendarClock className="size-3.5" /> {u.active ? "Extend" : "Renew"}
                            </Button>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button size="icon-sm" variant="ghost" aria-label={`More actions for ${u.username}`}>
                                  <MoreHorizontal className="size-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-52">
                                <DropdownMenuItem className="sm:hidden" onSelect={() => open(u, "validity")}>
                                  <CalendarClock /> Change validity
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => open(u, "password")}>
                                  <KeyRound /> Change password
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => open(u, "session")}>
                                  <Clock /> Session lifetime
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  disabled={busy}
                                  onSelect={() => void run(() => api.signOutUser(u.id), "Signed out everywhere", `${u.username} has to sign in again.`)}
                                >
                                  <LogOut /> Sign out everywhere
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem variant="destructive" onSelect={() => open(u, "delete")}>
                                  <Trash2 /> Delete user
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </div>

                        {ed && (
                          <div className="mt-3 rounded-xl border border-border bg-surface/60 p-3 md:ml-12">
                            {ed === "password" && (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  void run(() => api.setUserPassword(u.id, value), "Password changed", u.username).then((ok) => ok && setEditor(null));
                                }}
                                className="flex flex-wrap items-center gap-2"
                              >
                                <Input
                                  type="password"
                                  autoFocus
                                  autoComplete="new-password"
                                  placeholder={`New password for ${u.username}`}
                                  className="max-w-xs"
                                  value={value}
                                  onChange={(e) => setValue(e.target.value)}
                                />
                                <Button type="submit" size="sm" disabled={busy || value.length < 8}>
                                  Save password
                                </Button>
                                <Button type="button" size="sm" variant="ghost" onClick={() => setEditor(null)}>
                                  Cancel
                                </Button>
                                <span className="basis-full text-xs text-muted-foreground">At least 8 characters. Their current sessions stay signed in.</span>
                              </form>
                            )}
                            {ed === "validity" && (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  const at = endOfDayToUnix(value);
                                  void run(() => api.setUserExpiry(u.id, at), "Validity saved", `${u.username} is valid through ${formatDate(at)}.`).then(
                                    (ok) => ok && setEditor(null),
                                  );
                                }}
                                className="flex flex-wrap items-center gap-2"
                              >
                                <span className="text-sm text-muted-foreground">Add</span>
                                {[7, 30, 90].map((d) => (
                                  <Button key={d} type="button" size="sm" variant="secondary" disabled={busy} onClick={() => void extend(u, d)}>
                                    +{d} days
                                  </Button>
                                ))}
                                <span className="text-sm text-muted-foreground">or pick a date</span>
                                <Input type="date" className="w-44" value={value} onChange={(e) => setValue(e.target.value)} />
                                <Button type="submit" size="sm" disabled={busy || !value}>
                                  Save date
                                </Button>
                                {u.expiresAt != null && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    disabled={busy}
                                    onClick={() => void run(() => api.setUserExpiry(u.id, null), "Expiry removed", `${u.username} no longer expires.`).then((ok) => ok && setEditor(null))}
                                  >
                                    Never expire
                                  </Button>
                                )}
                                <Button type="button" size="sm" variant="ghost" onClick={() => setEditor(null)}>
                                  Cancel
                                </Button>
                              </form>
                            )}
                            {ed === "session" && (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  void run(() => api.setUserSessionTtl(u.id, Math.round(Number(value) * 60)), "Session lifetime saved", `${u.username}: ${value} minutes.`).then(
                                    (ok) => ok && setEditor(null),
                                  );
                                }}
                                className="flex flex-wrap items-center gap-2"
                              >
                                <Input type="number" autoFocus min={1} step={1} className="w-28" placeholder="Minutes" value={value} onChange={(e) => setValue(e.target.value)} />
                                <span className="text-sm text-muted-foreground">minutes per sign-in</span>
                                <Button type="submit" size="sm" disabled={busy || !value}>
                                  Save
                                </Button>
                                {u.sessionTtlSec != null && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    disabled={busy}
                                    onClick={() => void run(() => api.setUserSessionTtl(u.id, null), "Using the default lifetime", u.username).then((ok) => ok && setEditor(null))}
                                  >
                                    Use default
                                  </Button>
                                )}
                                <Button type="button" size="sm" variant="ghost" onClick={() => setEditor(null)}>
                                  Cancel
                                </Button>
                              </form>
                            )}
                            {ed === "delete" && (
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="text-sm">
                                  Delete <strong>{u.username}</strong>? They are signed out and can't sign in again. This can't be undone.
                                </p>
                                <Button
                                  size="sm"
                                  variant="destructive"
                                  disabled={busy}
                                  onClick={() => void run(() => api.deleteUser(u.id), "User deleted", u.username).then(() => setEditor(null))}
                                >
                                  Delete user
                                </Button>
                                <Button size="sm" variant="ghost" onClick={() => setEditor(null)}>
                                  Cancel
                                </Button>
                              </div>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </CardContent>
        </Card>

        <SessionSecurityCard onSaved={(s) => setDefaultTtlSec(s.ttlSec)} />
      </main>

      <AddUserDialog open={addOpen} onOpenChange={setAddOpen} onAdded={() => void load()} />
    </div>
  );
}

import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  BookOpen,
  HardDrive,
  KeyRound,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Moon,
  RefreshCw,
  ScrollText,
  Search,
  Sparkles,
  Sun,
  Users,
  X,
} from "lucide-react";
import {
  Sidebar,
  SidebarHeader,
  SidebarSection,
  SidebarItem,
  SidebarFooter,
} from "@/components/ui/sidebar";
import { Logo } from "@/components/Logo";
import { ShellContext } from "@/components/PageHeader";
import { api, type AccountDto } from "@/lib/api";
import { MeContext } from "@/lib/me";
import { useTheme } from "@/lib/theme";
import { toast } from "@/lib/toast";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

const NAV = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, match: (p: string) => p === "/dashboard" || p === "/" || p.startsWith("/accounts/") },
  { to: "/accounts", label: "Accounts", icon: KeyRound, match: (p: string) => p === "/accounts", adminOnly: true },
  { to: "/apps", label: "Apps", icon: LayoutGrid, match: (p: string) => p.startsWith("/apps") },
  { to: "/tools", label: "AI Tools", icon: Sparkles, match: (p: string) => p.startsWith("/tools") },
  { to: "/cdn", label: "CDN storage", icon: HardDrive, match: (p: string) => p.startsWith("/cdn") },
  { to: "/logs", label: "Logs", icon: ScrollText, match: (p: string) => p === "/logs", adminOnly: true },
  { to: "/users", label: "Users", icon: Users, match: (p: string) => p === "/users", adminOnly: true },
  { to: "/tutorial", label: "Tutorial", icon: BookOpen, match: (p: string) => p === "/tutorial" },
];

interface PaletteItem {
  id: string;
  label: string;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  run: () => void;
}
function CommandPalette({
  open,
  onOpenChange,
  navigate,
  onLogout,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  navigate: (to: string) => void;
  onLogout: () => void;
}) {
  const me = useContext(MeContext);
  const { resolved, setPref } = useTheme();
  const [query, setQuery] = useState("");
  const [accounts, setAccounts] = useState<AccountDto[] | null>(null);
  const [active, setActive] = useState(0);
  useEffect(() => {
    if (!open || me.role !== "admin") return;
    if (accounts) return;
    void api.accounts().then(setAccounts).catch(() => setAccounts([]));
  }, [open, me.role, accounts]);
  useEffect(() => {
    if (open) setQuery("");
  }, [open]);
  const close = useCallback(() => onOpenChange(false), [onOpenChange]);
  const items = useMemo<PaletteItem[]>(() => {
    const pages = NAV.filter((item) => !item.adminOnly || me.role === "admin").map<PaletteItem>((item) => ({
      id: `page:${item.to}`,
      label: item.label,
      hint: "Page",
      icon: item.icon,
      run: () => {
        navigate(item.to);
        close();
      },
    }));
    const actions: PaletteItem[] = [
      ...(me.role === "admin"
        ? [
            {
              id: "action:refresh",
              label: "Refresh all accounts",
              hint: "Action",
              icon: RefreshCw,
              run: () => {
                close();
                void api
                  .refreshAll()
                  .then(({ results }) => {
                    const failed = results.filter((r) => !r.ok).length;
                    if (failed) toast.error("Refresh finished with errors", `${failed} of ${results.length} failed.`);
                    else toast.success("All accounts refreshed", `${results.length} accounts`);
                  })
                  .catch((e: Error) => toast.error("Could not refresh accounts", e.message));
              },
            },
          ]
        : []),
      {
        id: "action:theme",
        label: resolved === "dark" ? "Switch to light theme" : "Switch to dark theme",
        hint: "Action",
        icon: resolved === "dark" ? Sun : Moon,
        run: () => {
          setPref(resolved === "dark" ? "light" : "dark");
          close();
        },
      },
      {
        id: "action:logout",
        label: "Sign out",
        hint: "Action",
        icon: LogOut,
        run: () => {
          close();
          onLogout();
        },
      },
    ];
    const accountItems: PaletteItem[] =
      me.role === "admin" && accounts
        ? accounts.map((a) => ({
            id: `account:${a.id}`,
            label: a.label,
            hint: a.email,
            icon: KeyRound,
            run: () => {
              navigate("/accounts");
              close();
            },
          }))
        : [];
    const all = [...pages, ...actions, ...accountItems];
    const q = query.trim().toLowerCase();
    return q ? all.filter((it) => `${it.label} ${it.hint ?? ""}`.toLowerCase().includes(q)) : all;
  }, [me.role, accounts, navigate, close, query, resolved, setPref, onLogout]);
  useEffect(() => {
    setActive(0);
  }, [query, open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg gap-0 overflow-hidden p-0" showCloseButton={false}>
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <div className="flex items-center gap-2 border-b border-border/70 px-3 py-2.5">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <Input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((i) => (items.length ? (i + 1) % items.length : 0));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                items[active]?.run();
              }
            }}
            placeholder="Search pages, accounts, actions…"
            aria-label="Command palette search"
            className="h-7 border-0 bg-transparent px-0 text-sm shadow-none focus-visible:ring-0"
          />
          <kbd className="rounded border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">Esc</kbd>
        </div>
        <ul className="max-h-80 overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <li className="px-3 py-6 text-center text-sm text-muted-foreground">No matches.</li>
          ) : (
            items.map((item, idx) => (
              <li key={item.id}>
                <button
                  type="button"
                  onMouseEnter={() => setActive(idx)}
                  onClick={item.run}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition ${
                    idx === active ? "bg-muted text-foreground" : "text-muted-foreground"
                  }`}
                >
                  <item.icon className="size-4 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.hint && <span className="max-w-40 truncate text-[11px] text-muted-foreground">{item.hint}</span>}
                  <ArrowUpRight className="size-3.5 shrink-0 opacity-50" />
                </button>
              </li>
            ))
          )}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
function SidebarContent({ path, navigate }: { path: string; navigate: (to: string) => void }) {
  const me = useContext(MeContext);
  return (
    <Sidebar className="h-full w-full rounded-none p-3 ring-0 border-r border-sidebar-border">
      <SidebarHeader>
        <a
          href="/"
          className="flex min-w-0 items-center gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sidebar-ring"
          aria-label="Cookie Scraping Tools landing page"
        >
          <Logo className="size-9 shrink-0" />
          <div className="min-w-0 leading-tight">
            <div className="text-sm font-semibold tracking-tight">Cookie Scraping</div>
            <div className="text-xs text-sidebar-foreground/60">Tools</div>
          </div>
        </a>
      </SidebarHeader>

      <SidebarSection aria-label="Pages">
        {NAV.filter((item) => !item.adminOnly || me.role === "admin").map((item) => (
          <SidebarItem
            key={item.to}
            icon={<item.icon />}
            active={item.match(path)}
            onClick={() => navigate(item.to)}
            className="data-[active=true]:[&_svg]:text-sidebar-ring"
          >
            {item.label}
          </SidebarItem>
        ))}
      </SidebarSection>

      <SidebarFooter className="border-t border-sidebar-border px-3 pt-3">
        <div className="truncate text-sm font-semibold">{me.username}</div>
        <div className="text-xs text-sidebar-foreground/60">{me.role === "admin" ? "Administrator" : "User"}</div>
      </SidebarFooter>
    </Sidebar>
  );
}

export function AppShell({
  path,
  navigate,
  onLogout,
  children,
}: {
  path: string;
  navigate: (to: string) => void;
  onLogout: () => void;
  children: React.ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Drawer mobile: tutup dengan Escape, dan tutup sendiri kalau layar dilebarkan
  // melewati breakpoint lg (sidebar tetap tampil, drawer jadi tak berguna).
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMobileOpen(false);
    const wide = window.matchMedia("(min-width: 1024px)");
    const onWide = () => wide.matches && setMobileOpen(false);
    window.addEventListener("keydown", onKey);
    wide.addEventListener("change", onWide);
    return () => {
      window.removeEventListener("keydown", onKey);
      wide.removeEventListener("change", onWide);
    };
  }, [mobileOpen]);

  async function handleLogout() {
    setMobileOpen(false);
    try {
      await api.logout();
      toast.success("Signed out");
    } finally {
      onLogout();
    }
  }

  return (
    <div className="app-backdrop absolute inset-0 flex overflow-hidden">
      {/* Sidebar -- tetap tampil di layar besar */}
      <div className="hidden shrink-0 lg:flex lg:w-60">
        <SidebarContent path={path} navigate={navigate} />
      </div>

      {/* Drawer -- overlay di layar kecil/medium */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 animate-[fade-in_150ms_ease-out] bg-black/45 backdrop-blur-[2px]" onClick={() => setMobileOpen(false)} />
          <div className="relative z-10 h-full w-[min(17rem,85vw)] animate-[drawer-in_200ms_ease-out] shadow-raised">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close menu"
              className="absolute right-2 top-3.5 z-10 grid size-8 place-content-center rounded-lg text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground"
            >
              <X className="size-4" />
            </button>
            <SidebarContent
              path={path}
              navigate={(to) => {
                setMobileOpen(false);
                navigate(to);
              }}
            />
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto">
        <ShellContext.Provider value={{ openMenu: () => setMobileOpen(true), logout: () => void handleLogout() }}>
          <div key={path.split("/")[1] || "home"} className="page-enter flex min-h-0 flex-1 flex-col">
            {children}
          </div>
        </ShellContext.Provider>
      </div>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} navigate={navigate} onLogout={() => void handleLogout()} />
    </div>
  );
}

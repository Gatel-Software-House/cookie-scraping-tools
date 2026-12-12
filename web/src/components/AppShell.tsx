import { useContext, useEffect, useState } from "react";
import { LayoutDashboard, LayoutGrid, ScrollText, BookOpen, Users, HardDrive, KeyRound, Sparkles, X } from "lucide-react";
import {
  Sidebar,
  SidebarHeader,
  SidebarSection,
  SidebarItem,
  SidebarFooter,
} from "@/components/ui/sidebar";
import { Logo } from "@/components/Logo";
import { ShellContext } from "@/components/PageHeader";
import { api } from "@/lib/api";
import { MeContext } from "@/lib/me";
import { toast } from "@/lib/toast";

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
    <div className="app-backdrop flex h-dvh overflow-hidden">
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

      <div className="min-w-0 flex-1 overflow-y-auto">
        <ShellContext.Provider value={{ openMenu: () => setMobileOpen(true), logout: () => void handleLogout() }}>
          <div key={path.split("/")[1] || "home"} className="page-enter h-full min-h-full">
            {children}
          </div>
        </ShellContext.Provider>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from "react";
import { Login } from "@/pages/Login";
import { Dashboard } from "@/pages/Dashboard";
import { AccountPage } from "@/pages/AccountPage";
import { AccountsPage } from "@/pages/AccountsPage";
import { AppsPage } from "@/pages/AppsPage";
import { CdnPage } from "@/pages/CdnPage";
import { ToolsPage } from "@/pages/ToolsPage";
import { LogsPage } from "@/pages/LogsPage";
import { TutorialPage } from "@/pages/TutorialPage";
import { AppShell } from "@/components/AppShell";
import { TutorialPromptDialog } from "@/components/TutorialPromptDialog";
import { UsersPage } from "@/pages/UsersPage";
import { api, type MeDto } from "@/lib/api";
import { MeContext } from "@/lib/me";
import { ThemeContext, useThemeState } from "@/lib/theme";
import { toast } from "@/lib/toast";

function parseAccountId(pathname: string): string | null {
  const m = /^\/accounts\/([^/]+)\/?$/.exec(pathname);
  return m ? decodeURIComponent(m[1]!) : null;
}

function parseAppsAccountId(pathname: string): string | null {
  const m = /^\/apps\/([^/]+)\/?$/.exec(pathname);
  return m ? decodeURIComponent(m[1]!) : null;
}

function parseCdnAccountId(pathname: string): string | null {
  const m = /^\/cdn\/([^/]+)\/?$/.exec(pathname);
  return m ? decodeURIComponent(m[1]!) : null;
}

function parseToolsAccountId(pathname: string): string | null {
  const m = /^\/tools\/([^/]+)\/?$/.exec(pathname);
  return m ? decodeURIComponent(m[1]!) : null;
}

export function App() {
  const theme = useThemeState();
  const [me, setMe] = useState<MeDto | null | undefined>(undefined); // undefined = masih dicek
  const [path, setPath] = useState(() => window.location.pathname);
  const [accountReturnTo, setAccountReturnTo] = useState("/dashboard");
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  // Hanya sesi yang tadinya aktif yang bisa "berakhir". Pengunjung baru juga
  // mendapat 401 dari /api/me, tapi dia tidak boleh melihat pesan sesi habis.
  const signedIn = useRef(false);
  useEffect(() => {
    signedIn.current = !!me;
  }, [me]);

  const endSession = useCallback(() => {
    if (!signedIn.current) return;
    signedIn.current = false;
    setSessionNotice("Your session has expired. Please sign in again.");
    setMe(null);
    window.history.replaceState({}, "", "/login");
    setPath("/login");
  }, []);

  useEffect(() => {
    api.me().then(setMe, () => setMe(null));
    window.addEventListener("unauthorized", endSession);
    return () => window.removeEventListener("unauthorized", endSession);
  }, [endSession]);

  // Auto-logout tepat saat sesi berakhir, tanpa menunggu pengguna mengklik apa pun
  // dulu (lihat SESSION_TTL_SEC/"/api/settings/session" di server).
  useEffect(() => {
    if (!me?.expiresAt) return;
    const msLeft = me.expiresAt * 1000 - Date.now();
    const t = window.setTimeout(endSession, Math.max(0, msLeft));
    return () => window.clearTimeout(t);
  }, [me?.expiresAt, endSession]);

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  function navigate(to: string) {
    window.history.pushState({}, "", to);
    setPath(to);
  }

  function handleLogout() {
    setSessionNotice(null);
    setMe(null);
    navigate("/login");
  }

  // Halaman login ada di /login, dashboard di /dashboard (landing page publik di "/").
  // Samakan URL dengan yang tampil: belum login -> /login, sudah login di /login atau "/" -> /dashboard.
  useEffect(() => {
    if (me === undefined) return;
    const want = me ? (path === "/login" || path === "/" ? "/dashboard" : null) : path === "/login" ? null : "/login";
    if (want) {
      window.history.replaceState({}, "", want);
      setPath(want);
    }
  }, [me, path]);

  if (me === undefined) return null;
  if (!me) {
    return (
      <ThemeContext.Provider value={theme}>
        <Login
          notice={sessionNotice}
          onSuccess={(who) => {
            setSessionNotice(null);
            navigate("/dashboard");
            setMe(who);
            toast.success("Signed in", `Welcome, ${who.username}.`);
          }}
        />
      </ThemeContext.Provider>
    );
  }
  const isAdmin = me.role === "admin";

  const accountId = parseAccountId(path);
  let page: React.ReactNode;
  if (accountId) {
    page = <AccountPage accountId={accountId} onBack={() => navigate(accountReturnTo)} />;
  } else if (path === "/accounts" && isAdmin) {
    page = (
      <AccountsPage
        onOpenAccount={(id) => {
          setAccountReturnTo("/accounts");
          navigate(`/accounts/${encodeURIComponent(id)}`);
        }}
      />
    );
  } else if (path === "/apps" || path.startsWith("/apps/")) {
    const appsAccountId = parseAppsAccountId(path);
    page = <AppsPage accountId={appsAccountId} onSelectAccount={(id) => navigate(`/apps/${encodeURIComponent(id)}`)} />;
  } else if (path === "/cdn" || path.startsWith("/cdn/")) {
    const cdnAccountId = parseCdnAccountId(path);
    page = <CdnPage accountId={cdnAccountId} onSelectAccount={(id) => navigate(`/cdn/${encodeURIComponent(id)}`)} />;
  } else if (path === "/tools" || path.startsWith("/tools/")) {
    const toolsAccountId = parseToolsAccountId(path);
    page = <ToolsPage accountId={toolsAccountId} onSelectAccount={(id) => navigate(`/tools/${encodeURIComponent(id)}`)} onNavigate={navigate} />;
  } else if (path === "/logs" && isAdmin) {
    page = <LogsPage />;
  } else if (path === "/users" && isAdmin) {
    page = <UsersPage />;
  } else if (path === "/tutorial") {
    page = <TutorialPage />;
  } else {
    page = (
      <Dashboard
        onOpenAccount={(id) => {
          setAccountReturnTo("/dashboard");
          navigate(`/accounts/${encodeURIComponent(id)}`);
        }}
        onOpenLogs={() => navigate("/logs")}
        onOpenAccounts={() => navigate("/accounts")}
      />
    );
  }

  return (
    <ThemeContext.Provider value={theme}>
      <MeContext.Provider value={me}>
        <AppShell path={path} navigate={navigate} onLogout={handleLogout}>
          <TutorialPromptDialog username={me.username} path={path} />
          {page}
        </AppShell>
      </MeContext.Provider>
    </ThemeContext.Provider>
  );
}

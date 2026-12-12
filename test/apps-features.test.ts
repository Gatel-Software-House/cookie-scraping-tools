import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tempDir = mkdtempSync(join(tmpdir(), "cv-apps-test-"));
const dbPath = join(tempDir, "test.db");
const port = 3297;
const baseUrl = `http://127.0.0.1:${port}`;
const adminPassword = "test-admin-password-123";
const secretKey = "0123456789abcdef0123456789abcdef";

process.env.DB_PATH = dbPath;
process.env.SECRET_KEY = secretKey;
process.env.ADMIN_PASSWORD = adminPassword;

let serverProc: ChildProcess;
let adminCookie = "";
let userCookie = "";
let activeAccId = "";
let inactiveAccId = "";

function waitListening(proc: ChildProcess): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  let out = "";
  const onData = (chunk: Buffer) => {
    out += chunk.toString("utf8");
    if (out.includes("listening on")) {
      proc.stdout?.off("data", onData);
      resolve();
    }
  };
  proc.stdout?.on("data", onData);
  proc.once("exit", (code) => reject(new Error(`Server exited early (${code})`)));
  return promise;
}

describe("Apps search and per-app export", () => {
  before(async () => {
    serverProc = spawn("node", ["dist/server/server.js"], {
      env: {
        ...process.env,
        PORT: String(port),
        HOST: "127.0.0.1",
        DB_PATH: dbPath,
        SECRET_KEY: secretKey,
        ADMIN_PASSWORD: adminPassword,
        LOG_LEVEL: "info",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    await waitListening(serverProc);

    const loginRes = await fetch(`${baseUrl}/api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "pro", password: adminPassword }),
    });
    assert.equal(loginRes.status, 200);
    adminCookie = loginRes.headers.get("set-cookie")?.split(";")[0] ?? "";

    const userCreate = await fetch(`${baseUrl}/api/users`, {
      method: "POST",
      headers: { Cookie: adminCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ username: "app_viewer", password: "viewer-password-123" }),
    });
    assert.equal(userCreate.status, 201);

    const userLogin = await fetch(`${baseUrl}/api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "app_viewer", password: "viewer-password-123" }),
    });
    assert.equal(userLogin.status, 200);
    userCookie = userLogin.headers.get("set-cookie")?.split(";")[0] ?? "";

    const acc1Res = await fetch(`${baseUrl}/api/accounts`, {
      method: "POST",
      headers: { Cookie: adminCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ label: "Active One", email: "active1@example.com", password: "pw", active: true }),
    });
    assert.equal(acc1Res.status, 201);
    const acc1Body: { id: string } = await acc1Res.json();
    activeAccId = acc1Body.id;

    const acc2Res = await fetch(`${baseUrl}/api/accounts`, {
      method: "POST",
      headers: { Cookie: adminCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ label: "Disabled One", email: "disabled@example.com", password: "pw", active: false }),
    });
    assert.equal(acc2Res.status, 201);
    const acc2Body: { id: string } = await acc2Res.json();
    inactiveAccId = acc2Body.id;

    // Dynamic import runs after env overrides (static imports hoist before DB_PATH is set).
    const accounts = await import("../src/server/accounts.js");
    accounts.syncPortalApps(activeAccId, [
      {
        appId: "app-netflix",
        name: "Netflix",
        category: "streaming",
        targetType: "cookies",
        items: [
          { itemId: "nf-1", itemName: "Slot 1", url: "https://netflix.com" },
          { itemId: "nf-2", itemName: "Slot 2", url: "https://netflix.com" },
        ],
      },
      {
        appId: "app-quill",
        name: "QuillBot",
        category: "writing",
        targetType: "autofill",
        items: [
          { itemId: "qb-1", itemName: "QB 1", url: "https://quillbot.com" },
          { itemId: "qb-2", itemName: "QB 2", url: "https://quillbot.com" },
        ],
      },
      {
        appId: "app-100pct",
        name: "100%_Special",
        category: "tools",
        targetType: "cookies",
        items: [{ itemId: "sp-1", itemName: "Special 1", url: "https://example.com" }],
      },
    ]);
    accounts.syncPortalApps(inactiveAccId, [
      {
        appId: "app-netflix",
        name: "Netflix",
        category: "streaming",
        targetType: "cookies",
        items: [{ itemId: "nf-off", itemName: "Off", url: "https://netflix.com" }],
      },
    ]);

    accounts.saveItemCookies(activeAccId, "nf-1", [
      {
        domain: ".netflix.com",
        hostOnly: false,
        httpOnly: true,
        name: "sid",
        path: "/",
        sameSite: "lax",
        secure: true,
        session: true,
        storeId: "0",
        value: "secret-cookie",
      },
    ]);
    accounts.markItemFetch(activeAccId, "nf-1", { cookieCount: 1, error: null });

    accounts.saveItemCreds(activeAccId, "qb-1", {
      url: "https://quillbot.com",
      username: "=cmd|' /C calc'!A0",
      password: 'p"w,1',
    });
    accounts.markItemCredsFetch(activeAccId, "qb-1", { error: null });
  });

  after(async () => {
    if (serverProc && !serverProc.killed) {
      const { promise, resolve } = Promise.withResolvers<void>();
      serverProc.once("exit", () => resolve());
      serverProc.kill("SIGTERM");
      await promise;
    }
    // Close test-process DB handle before removing tempDir on Windows.
    (await import("../src/server/db.js")).db.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("searches apps across active accounts only and filters ready slots", async () => {
    const unauth = await fetch(`${baseUrl}/api/apps/search?q=net`);
    assert.equal(unauth.status, 401);

    const res = await fetch(`${baseUrl}/api/apps/search?q=net`, { headers: { Cookie: userCookie } });
    assert.equal(res.status, 200);
    const hits = (await res.json()) as { accountId: string; appId: string; fetchedCookieCount: number }[];
    assert.equal(hits.length, 1);
    assert.equal(hits[0]!.accountId, activeAccId);
    assert.equal(hits[0]!.fetchedCookieCount, 1);

    const readyRes = await fetch(`${baseUrl}/api/apps/search?onlyFetched=1`, { headers: { Cookie: userCookie } });
    assert.equal(readyRes.status, 200);
    const readyHits = (await readyRes.json()) as { appId: string }[];
    assert.deepEqual(
      readyHits.map((h) => h.appId).sort(),
      ["app-netflix", "app-quill"],
    );

    const escRes = await fetch(`${baseUrl}/api/apps/search?q=${encodeURIComponent("100%_")}`, {
      headers: { Cookie: userCookie },
    });
    assert.equal(escRes.status, 200);
    const escHits = (await escRes.json()) as { appId: string }[];
    assert.deepEqual(
      escHits.map((h) => h.appId),
      ["app-100pct"],
    );
  });

  it("exports stored cookies for one app and returns 404 when none fetched", async () => {
    const emptyRes = await fetch(`${baseUrl}/api/accounts/${activeAccId}/apps/app-100pct/cookies.json`, {
      headers: { Cookie: userCookie },
    });
    assert.equal(emptyRes.status, 404);

    const okRes = await fetch(`${baseUrl}/api/accounts/${activeAccId}/apps/app-netflix/cookies.json`, {
      headers: { Cookie: userCookie },
    });
    assert.equal(okRes.status, 200);
    assert.match(okRes.headers.get("content-disposition") ?? "", /netflix-cookies\.json/);
    const bundle = (await okRes.json()) as { itemCount: number; cookieCount: number; items: { itemId: string }[] };
    assert.equal(bundle.itemCount, 1);
    assert.equal(bundle.cookieCount, 1);
    assert.equal(bundle.items[0]!.itemId, "nf-1");
  });

  it("exports stored credentials as JSON and CSV with formula-injection neutralization", async () => {
    const emptyRes = await fetch(`${baseUrl}/api/accounts/${activeAccId}/apps/app-netflix/creds-export`, {
      headers: { Cookie: userCookie },
    });
    assert.equal(emptyRes.status, 404);

    const jsonRes = await fetch(`${baseUrl}/api/accounts/${activeAccId}/apps/app-quill/creds-export?format=json`, {
      headers: { Cookie: userCookie },
    });
    assert.equal(jsonRes.status, 200);
    const jsonBody = (await jsonRes.json()) as { count: number; items: { itemId: string; username: string }[] };
    assert.equal(jsonBody.count, 1);
    assert.equal(jsonBody.items[0]!.itemId, "qb-1");

    const csvRes = await fetch(`${baseUrl}/api/accounts/${activeAccId}/apps/app-quill/creds-export?format=csv`, {
      headers: { Cookie: userCookie },
    });
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers.get("content-type") ?? "", /text\/csv/);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes('"\'=cmd|\' /C calc\'!A0"'));
    assert.ok(csvText.includes('"p""w,1"'));
  });

  it("clones catalog before hiding apps/items on re-sync and serves them in backup source for all users", async () => {
    // Dynamic import shares env overrides with the earlier setup.
    const accounts = await import("../src/server/accounts.js");
    // Re-sync drops app-100pct completely and hides nf-2 inside app-netflix.
    accounts.syncPortalApps(activeAccId, [
      {
        appId: "app-netflix",
        name: "Netflix",
        category: "streaming",
        targetType: "cookies",
        items: [{ itemId: "nf-1", itemName: "Slot 1", url: "https://netflix.com" }],
      },
      {
        appId: "app-quill",
        name: "QuillBot",
        category: "writing",
        targetType: "autofill",
        items: [
          { itemId: "qb-1", itemName: "QB 1", url: "https://quillbot.com" },
          { itemId: "qb-2", itemName: "QB 2", url: "https://quillbot.com" },
        ],
      },
    ]);

    const liveApps = (await (
      await fetch(`${baseUrl}/api/accounts/${activeAccId}/apps`, { headers: { Cookie: userCookie } })
    ).json()) as { appId: string }[];
    assert.deepEqual(
      liveApps.map((a) => a.appId).sort(),
      ["app-netflix", "app-quill"],
    );

    const backupApps = (await (
      await fetch(`${baseUrl}/api/accounts/${activeAccId}/apps?source=backup`, { headers: { Cookie: userCookie } })
    ).json()) as { appId: string; hiddenInLive: boolean; itemCount: number }[];
    const hiddenApp = backupApps.find((a) => a.appId === "app-100pct");
    assert.ok(hiddenApp);
    assert.equal(hiddenApp.hiddenInLive, true);
    assert.equal(hiddenApp.itemCount, 1);

    const backupItems = (await (
      await fetch(`${baseUrl}/api/accounts/${activeAccId}/apps/app-netflix/items?source=backup`, { headers: { Cookie: userCookie } })
    ).json()) as { itemId: string; hiddenInLive: boolean }[];
    assert.equal(backupItems.length, 2);
    assert.equal(backupItems.find((i) => i.itemId === "nf-1")?.hiddenInLive, false);
    assert.equal(backupItems.find((i) => i.itemId === "nf-2")?.hiddenInLive, true);

    // Hidden slot can still store & export cookies via backup source and global bundle.
    accounts.saveItemCookies(activeAccId, "nf-2", [
      {
        domain: ".netflix.com",
        hostOnly: false,
        httpOnly: true,
        name: "sid2",
        path: "/",
        sameSite: "lax",
        secure: true,
        session: true,
        storeId: "0",
        value: "hidden-slot-cookie",
      },
    ]);
    accounts.markItemFetch(activeAccId, "nf-2", { cookieCount: 1, error: null });

    const exportBackup = (await (
      await fetch(`${baseUrl}/api/accounts/${activeAccId}/apps/app-netflix/cookies.json?source=backup`, {
        headers: { Cookie: userCookie },
      })
    ).json()) as { itemCount: number; items: { itemId: string }[] };
    assert.equal(exportBackup.itemCount, 2);
    assert.deepEqual(
      exportBackup.items.map((i) => i.itemId).sort(),
      ["nf-1", "nf-2"],
    );

    const searchHidden = (await (
      await fetch(`${baseUrl}/api/apps/search?q=100%25`, { headers: { Cookie: userCookie } })
    ).json()) as { appId: string; hiddenInLive: boolean }[];
    assert.equal(searchHidden.length, 1);
    assert.equal(searchHidden[0]!.hiddenInLive, true);

    const bundle = (await (
      await fetch(`${baseUrl}/api/backup/apps.json`, { headers: { Cookie: adminCookie } })
    ).json()) as { itemCount: number };
    assert.equal(bundle.itemCount, 2);
  });

  it("defaults fetch-all worker delay to 30s, allows admin update, and runs server-side fetch-job", async () => {
    const settingsRes = await fetch(`${baseUrl}/api/settings/worker`, { headers: { Cookie: adminCookie } });
    assert.equal(settingsRes.status, 200);
    const settings = (await settingsRes.json()) as { fetchDelaySec: number; minFetchDelaySec: number; maxFetchDelaySec: number };
    assert.equal(settings.fetchDelaySec, 30);
    assert.equal(settings.minFetchDelaySec, 0);

    const badDelay = await fetch(`${baseUrl}/api/settings/worker`, {
      method: "PUT",
      headers: { Cookie: adminCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ fetchDelaySec: -1 }),
    });
    assert.equal(badDelay.status, 400);

    const updateDelay = await fetch(`${baseUrl}/api/settings/worker`, {
      method: "PUT",
      headers: { Cookie: adminCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ fetchDelaySec: 5 }),
    });
    assert.equal(updateDelay.status, 200);

    const jobStatus0 = (await (
      await fetch(`${baseUrl}/api/accounts/${activeAccId}/fetch-job`, { headers: { Cookie: userCookie } })
    ).json()) as { delaySec: number; minDelaySec: number; job: unknown };
    assert.equal(jobStatus0.delaySec, 5);
    assert.equal(jobStatus0.minDelaySec, 0);

    // Start a server-side fetch job for QuillBot (qb-2 is unfetched; qb-1 already saved).
    const startRes = await fetch(`${baseUrl}/api/accounts/${activeAccId}/fetch-job/start`, {
      method: "POST",
      headers: { Cookie: userCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ appId: "app-quill", source: "live", kind: "creds" }),
    });
    assert.equal(startRes.status, 200);
    const started = (await startRes.json()) as { ok: true; job: { id: string; delaySec: number; status: string; totalItems: number } };
    assert.equal(started.ok, true);
    assert.equal(started.job.delaySec, 5);
    assert.equal(started.job.totalItems, 2);

    // Cancel or let it finish quickly; either way job endpoint returns clean status.
    await fetch(`${baseUrl}/api/accounts/${activeAccId}/fetch-job/cancel`, {
      method: "POST",
      headers: { Cookie: userCookie, "Content-Type": "application/json" },
      body: "{}",
    });
    const afterJob = (await (
      await fetch(`${baseUrl}/api/accounts/${activeAccId}/fetch-job`, { headers: { Cookie: userCookie } })
    ).json()) as { job: { id: string; status: string } | null };
    assert.ok(afterJob.job);
    assert.equal(afterJob.job.id, started.job.id);

    // Wait for the background job to reach a terminal state after cancel. A job
    // inside a provider call only observes the cancel flag after that call
    // returns, so this can take a few seconds.
    for (let i = 0; i < 200; i++) {
      const s = (await (
        await fetch(`${baseUrl}/api/accounts/${activeAccId}/fetch-job`, { headers: { Cookie: userCookie } })
      ).json()) as { job: { status: string } | null };
      if (!s.job || s.job.status !== "running") break;
      await new Promise((r) => setTimeout(r, 150));
    }

    // app-netflix has nf-1 already saved and nf-2 hidden in live: refresh=false rejects, refresh=true starts.
    const alreadySaved = await fetch(`${baseUrl}/api/accounts/${activeAccId}/fetch-job/start`, {
      method: "POST",
      headers: { Cookie: userCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ appId: "app-netflix", source: "live", kind: "cookies", refresh: false }),
    });
    assert.equal(alreadySaved.status, 400);

    const refreshRes = await fetch(`${baseUrl}/api/accounts/${activeAccId}/fetch-job/start`, {
      method: "POST",
      headers: { Cookie: userCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ appId: "app-netflix", source: "live", kind: "cookies", refresh: true, delaySec: 2 }),
    });
    assert.equal(refreshRes.status, 200);
    const refreshBody = (await refreshRes.json()) as { ok: true; job: { refresh: boolean; totalItems: number; delaySec: number } };
    assert.equal(refreshBody.ok, true);
    assert.equal(refreshBody.job.refresh, true);
    assert.equal(refreshBody.job.totalItems, 1);
    assert.equal(refreshBody.job.delaySec, 2);

    await fetch(`${baseUrl}/api/accounts/${activeAccId}/fetch-job/cancel`, {
      method: "POST",
      headers: { Cookie: userCookie, "Content-Type": "application/json" },
      body: "{}",
    });
  });
});

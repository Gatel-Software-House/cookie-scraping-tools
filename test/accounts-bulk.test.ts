import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tempDir = mkdtempSync(join(tmpdir(), "cv-bulk-test-"));
const dbPath = join(tempDir, "test.db");
const port = 3298;
const baseUrl = `http://127.0.0.1:${port}`;
const adminPassword = "test-admin-password-123";
const secretKey = "0123456789abcdef0123456789abcdef";

let serverProc: ChildProcess;
let adminCookie = "";
let userCookie = "";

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

describe("Bulk account import", () => {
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
      body: JSON.stringify({ username: "viewer", password: "viewer-password-123" }),
    });
    assert.equal(userCreate.status, 201);

    const userLogin = await fetch(`${baseUrl}/api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "viewer", password: "viewer-password-123" }),
    });
    assert.equal(userLogin.status, 200);
    userCookie = userLogin.headers.get("set-cookie")?.split(";")[0] ?? "";
  });

  after(async () => {
    if (serverProc && serverProc.exitCode === null) {
      const { promise, resolve } = Promise.withResolvers<void>();
      serverProc.once("exit", () => resolve());
      serverProc.kill();
      await promise;
    }
    rmSync(tempDir, { recursive: true, force: true, maxRetries: 5 });
  });

  it("rejects non-admin bulk import", async () => {
    const res = await fetch(`${baseUrl}/api/accounts/bulk`, {
      method: "POST",
      headers: { Cookie: userCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ lines: "u1@example.com|secret" }),
    });
    assert.equal(res.status, 403);
  });

  it("imports username|password lines including pipes in passwords and reports duplicates/errors without leaking passwords", async () => {
    const lines = [
      "",
      "alpha@example.com|pass123",
      "plain_user|p@ss|with|pipes",
      "ALPHA@example.com|duplicate-in-batch",
      "missing_separator_secret_pw",
      "bad user|pw",
      "empty_pw|",
      "   ",
    ].join("\r\n");

    const res = await fetch(`${baseUrl}/api/accounts/bulk`, {
      method: "POST",
      headers: { Cookie: adminCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ lines, active: true }),
    });
    assert.equal(res.status, 201);
    const body = (await res.json()) as {
      created: { id: string; email: string; enabled: boolean }[];
      skipped: { line: number; username: string; reason: string }[];
      errors: { line: number; username: string; reason: string }[];
    };

    assert.equal(body.created.length, 2);
    assert.deepEqual(
      body.created.map((a) => a.email),
      ["alpha@example.com", "plain_user"],
    );
    assert.equal(body.skipped.length, 1);
    assert.equal(body.skipped[0]!.line, 4);
    assert.equal(body.errors.length, 3);
    assert.deepEqual(
      body.errors.map((e) => e.line),
      [5, 6, 7],
    );
    const serialized = JSON.stringify(body);
    assert.ok(!serialized.includes("pass123"));
    assert.ok(!serialized.includes("with|pipes"));
    assert.ok(!serialized.includes("missing_separator_secret_pw"));

    const dupRes = await fetch(`${baseUrl}/api/accounts/bulk`, {
      method: "POST",
      headers: { Cookie: adminCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ lines: "alpha@example.com|newpass" }),
    });
    assert.equal(dupRes.status, 200);
    const dupBody = (await dupRes.json()) as { created: unknown[]; skipped: { reason: string }[]; errors: unknown[] };
    assert.equal(dupBody.created.length, 0);
    assert.equal(dupBody.skipped.length, 1);
    assert.equal(dupBody.errors.length, 0);
  });

  it("returns 400 when all lines are empty or invalid", async () => {
    const emptyRes = await fetch(`${baseUrl}/api/accounts/bulk`, {
      method: "POST",
      headers: { Cookie: adminCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ lines: "  \n\r\n" }),
    });
    assert.equal(emptyRes.status, 400);

    const badRes = await fetch(`${baseUrl}/api/accounts/bulk`, {
      method: "POST",
      headers: { Cookie: adminCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ lines: "nopipe" }),
    });
    assert.equal(badRes.status, 400);
  });
});

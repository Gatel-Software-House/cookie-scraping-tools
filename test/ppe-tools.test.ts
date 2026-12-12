import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tempDir = mkdtempSync(join(tmpdir(), "cv-ppe-test-"));
const dbPath = join(tempDir, "test.db");
const port = 3305;
const baseUrl = `http://127.0.0.1:${port}`;
const adminPassword = "test-admin-password-123";
const secretKey = "0123456789abcdef0123456789abcdef";

let serverProc: ChildProcess;
let adminCookie = "";
let userCookie = "";
let accountId = "";

function waitListening(proc: ChildProcess): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  let out = "";
  let err = "";
  const onData = (chunk: Buffer) => {
    out += chunk.toString("utf8");
    if (out.includes("listening on")) {
      proc.stdout?.off("data", onData);
      resolve();
    }
  };
  proc.stdout?.on("data", onData);
  proc.stderr?.on("data", (c: Buffer) => { err += c.toString("utf8"); });
  proc.once("exit", (code) => reject(new Error(`Server exited early (${code}): ${out}\n${err}`)));
  return promise;
}

describe("PPE Tools Workspace (User & Admin access)", () => {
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

    const adminUser = process.env.ADMIN_USERNAME || "pro";
    const loginAdmin = await fetch(`${baseUrl}/api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: adminUser, password: adminPassword }),
    });
    assert.equal(loginAdmin.status, 200);
    adminCookie = (loginAdmin.headers.get("set-cookie") ?? "").split(";")[0] ?? "";

    // Create a regular non-admin user
    const createUserRes = await fetch(`${baseUrl}/api/users`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: adminCookie },
      body: JSON.stringify({ username: "ppeuser", password: "user-pass-12345" }),
    });
    assert.equal(createUserRes.status, 201);

    const loginUser = await fetch(`${baseUrl}/api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "ppeuser", password: "user-pass-12345" }),
    });
    assert.equal(loginUser.status, 200);
    userCookie = (loginUser.headers.get("set-cookie") ?? "").split(";")[0] ?? "";

    const createAccRes = await fetch(`${baseUrl}/api/accounts`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: adminCookie },
      body: JSON.stringify({ label: "PPE Test Acc", email: "ppe@example.com", password: "secret" }),
    });
    assert.equal(createAccRes.status, 201);
    const accBody = (await createAccRes.json()) as { id: string };
    accountId = accBody.id;
  });

  after(async () => {
    serverProc?.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 200));
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("rejects unauthenticated PPE tool requests with 401", async () => {
    const res = await fetch(`${baseUrl}/api/accounts/${accountId}/ppe/gateway/keys`);
    assert.equal(res.status, 401);
  });

  it("allows both user and admin to reach PPE tool endpoints and validates inputs", async () => {
    for (const cookie of [userCookie, adminCookie]) {
      const badKeyLabel = await fetch(`${baseUrl}/api/accounts/${accountId}/ppe/gateway/keys`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ label: "   " }),
      });
      assert.equal(badKeyLabel.status, 400);

      const badTranslate = await fetch(`${baseUrl}/api/accounts/${accountId}/ppe/translate/text`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ text: "" }),
      });
      assert.equal(badTranslate.status, 400);

      const badGrammar = await fetch(`${baseUrl}/api/accounts/${accountId}/ppe/grammar/check`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ text: "" }),
      });
      assert.equal(badGrammar.status, 400);

      const badParaphrase = await fetch(`${baseUrl}/api/accounts/${accountId}/ppe/paraphrase`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ text: "" }),
      });
      assert.equal(badParaphrase.status, 400);

      const badId = await fetch(`${baseUrl}/api/accounts/${accountId}/ppe/gateway/keys/bad$id`, {
        method: "DELETE",
        headers: { Cookie: cookie },
      });
      assert.equal(badId.status, 400);
    }
  });

  it("returns 404 for unknown account on PPE routes", async () => {
    const res = await fetch(`${baseUrl}/api/accounts/nonexistent-acc/ppe/presentation/projects`, {
      headers: { Cookie: userCookie },
    });
    assert.equal(res.status, 404);
  });

  it("verifies Python PPE tool dispatch table and SSE parser", () => {
    const py = spawnSync(
      "python",
      [
        "-c",
        `
import sys
sys.path.insert(0, "scripts")
import portal_client as pc
for m in [
    "ppe-gateway-keys", "ppe-gateway-create-key", "ppe-gateway-delete-key",
    "ppe-translate-languages", "ppe-translate-history",
    "ppe-grammar-status", "ppe-paraphrase-status",
    "ppe-chat-history", "ppe-chat-create", "ppe-chat-messages",
    "ppe-citation-list", "ppe-citation-create",
    "ppe-presentation-list", "ppe-presentation-limits", "ppe-presentation-create",
]:
    assert m in pc._PPE_ACTION_DISPATCH, f"missing {m}"

sse = 'data: {"content": "Hello "}\\n\\ndata: {"content": "world"}\\n\\ndata: [DONE]\\n'
assert pc._parse_chat_sse(sse) == "Hello world"
print("OK")
        `.trim(),
      ],
      { encoding: "utf8" },
    );
    assert.equal(py.status, 0, py.stderr);
    assert.match(py.stdout, /OK/);
  });
});

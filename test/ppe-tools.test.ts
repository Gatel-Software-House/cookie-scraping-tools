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

  it("allows both user and admin to reach non-gateway PPE tools and validates inputs", async () => {
    for (const cookie of [userCookie, adminCookie]) {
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
    }
  });
  it("keeps every Coding Portal (AI Gateway) route admin-only", async () => {
    const routes: [string, string][] = [
      ["GET", "/api/accounts/${id}/ppe/gateway/keys"],
      ["POST", "/api/accounts/${id}/ppe/gateway/keys"],
      ["DELETE", "/api/accounts/${id}/ppe/gateway/keys/keyid"],
      ["GET", "/api/accounts/${id}/ppe/gateway/summary"],
      ["GET", "/api/accounts/${id}/ppe/gateway/logs"],
    ];
    for (const [method, route] of routes) {
      const path = route.replace("${id}", accountId);
      const asUser = await fetch(`${baseUrl}${path}`, {
        method,
        headers: { "Content-Type": "application/json", Cookie: userCookie },
        body: method === "GET" || method === "DELETE" ? undefined : JSON.stringify({ label: "x" }),
      });
      assert.equal(asUser.status, 403, `${method} ${path} must reject role user`);
      const asAdmin = await fetch(`${baseUrl}${path}`, {
        method,
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: method === "GET" || method === "DELETE" ? undefined : JSON.stringify({ label: "   " }),
      });
      // Admin lolos gerbang akses (400/409 dari handler), bukan 401/403.
      assert.ok(asAdmin.status !== 401 && asAdmin.status !== 403, `${method} ${path} must reach the handler for admin (got ${asAdmin.status})`);
    }
  });

  it("returns 404 for unknown account on PPE routes", async () => {
    const res = await fetch(`${baseUrl}/api/accounts/nonexistent-acc/ppe/presentation/projects`, {
      headers: { Cookie: userCookie },
    });
    assert.equal(res.status, 404);
  });
  it("validates Research Assistant messages and attachments before calling the portal", async () => {
    const url = `${baseUrl}/api/accounts/${accountId}/ppe/citation/conversations/conv-1/messages`;
    const empty = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: userCookie },
      body: JSON.stringify({ content: "  " }),
    });
    assert.equal(empty.status, 400, "empty message must be rejected");

    // Lampiran besar ditolak sebelum Python dipanggil (batas 6 MB per pesan).
    const tooBig = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: userCookie },
      body: JSON.stringify({
        content: "x",
        files: [{ name: "big.png", mimeType: "image/png", base64: Buffer.alloc(6 * 1024 * 1024 + 1).toString("base64") }],
      }),
    });
    assert.equal(tooBig.status, 400, "oversized attachments must be rejected");

    const badConv = await fetch(`${baseUrl}/api/accounts/${accountId}/ppe/citation/conversations/bad$id/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: userCookie },
      body: JSON.stringify({ content: "hi" }),
    });
    assert.equal(badConv.status, 400, "unsafe conversation id must be rejected");

    const streamUrl = `${baseUrl}/api/accounts/${accountId}/ppe/citation/conversations/conv-1/messages/stream`;
    const streamEmpty = await fetch(streamUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: userCookie },
      body: JSON.stringify({ content: "   " }),
    });
    assert.equal(streamEmpty.status, 400, "stream route must validate messages");
    const streamAnon = await fetch(streamUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: "hi" }),
    });
    assert.equal(streamAnon.status, 401, "stream route must require a session");
  });
  it("proxies only PPE CDN attachments", async () => {
    const foreign = await fetch(`${baseUrl}/api/accounts/${accountId}/ppe/attachment?url=${encodeURIComponent("https://evil.example.com/a.png")}`, {
      headers: { Cookie: userCookie },
    });
    assert.equal(foreign.status, 400);
    const unsafe = await fetch(`${baseUrl}/api/accounts/${accountId}/ppe/attachment?url=${encodeURIComponent("https://cdn-ppe.premiumportal.id.evil.com/a.png")}`, {
      headers: { Cookie: userCookie },
    });
    assert.equal(unsafe.status, 400, "host must match exactly, not by prefix");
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
# Research Assistant membalas lewat Next.js flight stream: baris 0:"chunk".
flight = '0:"Hello "\\n\\n2:{"tool":"x"}\\n\\n0:"world"\\n'
assert pc._parse_agent_stream(flight)[0] == "Hello world", pc._parse_agent_stream(flight)
assert pc._parse_agent_stream(sse)[0] == "Hello world"
assert pc._agent_line('data: {"delta":"Hi"}')[0] == "Hi"
assert pc._agent_line('0:"chunk"')[0] == "chunk"
files = pc._agent_line('data: {"type":"ai-chat-file","filename":"a.txt","base64":"https://cdn-ppe.premiumportal.id/a.txt","downloadUrl":"https://r2.example/a.txt"}')[1]
assert files and files[0]["filename"] == "a.txt" and files[0]["base64"].startswith("https://cdn-ppe"), files
raw_tool = pc._agent_line('data: {"type":"tool-output-available","output":{"type":"generated_file","filename":"b.txt","base64":"ZHVhCg=="}}')[1]
assert raw_tool == [], "raw base64 tool output must not be treated as a URL"
assert hasattr(pc, "run_ppe_chat_send")
print("OK")
        `.trim(),
      ],
      { encoding: "utf8" },
    );
    assert.equal(py.status, 0, py.stderr);
    assert.match(py.stdout, /OK/);
  });
});

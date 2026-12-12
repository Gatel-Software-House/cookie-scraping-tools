import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tempDir = mkdtempSync(join(tmpdir(), "cv-test-"));
const dbPath = join(tempDir, "test.db");
const port = 3299;
const baseUrl = `http://127.0.0.1:${port}`;
const adminPassword = "test-admin-password-123";
const secretKey = "0123456789abcdef0123456789abcdef";

let serverProc: ChildProcess;
let adminCookie = "";
let createdAccountId = "";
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

describe("Turnitin / Similarity Checker integration", () => {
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
    assert.ok(adminCookie.startsWith("cv_session="));

    const accRes = await fetch(`${baseUrl}/api/accounts`, {
      method: "POST",
      headers: { Cookie: adminCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ label: "Test Account", email: "test@example.com", password: "secret-password", active: false }),
    });
    assert.equal(accRes.status, 201);
    const acc = (await accRes.json()) as { id: string };
    createdAccountId = acc.id;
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
  it("rejects unauthenticated Turnitin requests with 401", async () => {
    const [r1, r2] = await Promise.all([
      fetch(`${baseUrl}/api/accounts/${createdAccountId}/turnitin/status`),
      fetch(`${baseUrl}/api/turnitin/cdn-history`),
    ]);
    assert.equal(r1.status, 401);
    assert.equal(r2.status, 401);
  });

  it("blocks non-admin users from Turnitin CDN history and foreign check progress", async () => {
    const createU = await fetch(`${baseUrl}/api/users`, {
      method: "POST",
      headers: { Cookie: adminCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ username: "viewer1", password: "viewer-password-123" }),
    });
    assert.equal(createU.status, 201);

    const uLogin = await fetch(`${baseUrl}/api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "viewer1", password: "viewer-password-123" }),
    });
    assert.equal(uLogin.status, 200);
    const userCookie = uLogin.headers.get("set-cookie")?.split(";")[0] ?? "";

    const cdnRes = await fetch(`${baseUrl}/api/turnitin/cdn-history`, { headers: { Cookie: userCookie } });
    assert.equal(cdnRes.status, 403);

    const progRes = await fetch(`${baseUrl}/api/accounts/${createdAccountId}/turnitin/progress/foreign-check-id`, {
      headers: { Cookie: userCookie },
    });
    assert.equal(progRes.status, 403);

    const adminCdnRes = await fetch(`${baseUrl}/api/turnitin/cdn-history`, { headers: { Cookie: adminCookie } });
    assert.equal(adminCdnRes.status, 200);
    const adminCdn = (await adminCdnRes.json()) as { accounts: unknown[]; items: unknown[]; localUploads: unknown[] };
    assert.ok(Array.isArray(adminCdn.accounts));
    assert.ok(Array.isArray(adminCdn.items));
    assert.ok(Array.isArray(adminCdn.localUploads));
  });

  it("returns 404 for unknown account across Turnitin routes", async () => {
    const [r1, r2, r3] = await Promise.all([
      fetch(`${baseUrl}/api/accounts/no-such-account/turnitin/status`, { headers: { Cookie: adminCookie } }),
      fetch(`${baseUrl}/api/accounts/no-such-account/turnitin/progress/abc123`, { headers: { Cookie: adminCookie } }),
      fetch(`${baseUrl}/api/accounts/no-such-account/turnitin/check?fileName=doc.pdf`, {
        method: "POST",
        headers: { Cookie: adminCookie, "Content-Type": "application/octet-stream" },
        body: Buffer.from("%PDF-1.4\n"),
      }),
    ]);
    assert.equal(r1.status, 404);
    assert.equal(r2.status, 404);
    assert.equal(r3.status, 404);
  });

  it("validates checkId, file extension, size, and magic bytes", async () => {
    const badId = await fetch(`${baseUrl}/api/accounts/${createdAccountId}/turnitin/progress/bad!id`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(badId.status, 400);

    const badExt = await fetch(`${baseUrl}/api/accounts/${createdAccountId}/turnitin/check?fileName=evil.exe`, {
      method: "POST",
      headers: { Cookie: adminCookie, "Content-Type": "application/octet-stream" },
      body: Buffer.from("MZ"),
    });
    assert.equal(badExt.status, 400);

    // .doc ditolak untuk engine ppe, tapi diterima untuk validasi format saat engine=turnitinsai
    const docOnPpe = await fetch(`${baseUrl}/api/accounts/${createdAccountId}/turnitin/check?fileName=paper.doc&engine=ppe`, {
      method: "POST",
      headers: { Cookie: adminCookie, "Content-Type": "application/octet-stream" },
      body: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0x00]),
    });
    assert.equal(docOnPpe.status, 400);

    const docOnTurnitinsai = await fetch(
      `${baseUrl}/api/accounts/${createdAccountId}/turnitin/check?fileName=paper.doc&engine=turnitinsai`,
      {
        method: "POST",
        headers: { Cookie: adminCookie, "Content-Type": "application/octet-stream" },
        body: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0x00]),
      },
    );
    // Lolos validasi file lalu berhenti di cek sesi akun (belum login -> 409)
    assert.equal(docOnTurnitinsai.status, 409);

    const emptyFile = await fetch(`${baseUrl}/api/accounts/${createdAccountId}/turnitin/check?fileName=empty.pdf`, {
      method: "POST",
      headers: { Cookie: adminCookie, "Content-Type": "application/octet-stream" },
      body: Buffer.alloc(0),
    });
    assert.equal(emptyFile.status, 400);

    const badMagicPdf = await fetch(`${baseUrl}/api/accounts/${createdAccountId}/turnitin/check?fileName=fake.pdf`, {
      method: "POST",
      headers: { Cookie: adminCookie, "Content-Type": "application/octet-stream" },
      body: Buffer.from("NOT_A_PDF"),
    });
    assert.equal(badMagicPdf.status, 400);

    const badMagicDocx = await fetch(`${baseUrl}/api/accounts/${createdAccountId}/turnitin/check?fileName=fake.docx`, {
      method: "POST",
      headers: { Cookie: adminCookie, "Content-Type": "application/octet-stream" },
      body: Buffer.from("%PDF-1.4"),
    });
    assert.equal(badMagicDocx.status, 400);
  });

  it("enforces CDN asset validation and admin-only deletion", async () => {
    const unauth = await fetch(`${baseUrl}/api/accounts/${createdAccountId}/cdn/files`);
    assert.equal(unauth.status, 401);

    const badExt = await fetch(`${baseUrl}/api/accounts/${createdAccountId}/cdn/upload?fileName=notes.txt`, {
      method: "POST",
      headers: { Cookie: adminCookie, "Content-Type": "application/octet-stream" },
      body: Buffer.from("hello"),
    });
    assert.equal(badExt.status, 400);

    const badMagic = await fetch(`${baseUrl}/api/accounts/${createdAccountId}/cdn/upload?fileName=fake.png`, {
      method: "POST",
      headers: { Cookie: adminCookie, "Content-Type": "application/octet-stream" },
      body: Buffer.from("NOT_PNG"),
    });
    assert.equal(badMagic.status, 400);

    const validPng = await fetch(`${baseUrl}/api/accounts/${createdAccountId}/cdn/upload?fileName=ok.png`, {
      method: "POST",
      headers: { Cookie: adminCookie, "Content-Type": "application/octet-stream" },
      body: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    });
    // Lolos validasi format & magic bytes lalu berhenti karena akun dummy belum login
    assert.equal(validPng.status, 409);

    const uLogin = await fetch(`${baseUrl}/api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "viewer1", password: "viewer-password-123" }),
    });
    const userCookie = uLogin.headers.get("set-cookie")?.split(";")[0] ?? "";
    const delDenied = await fetch(`${baseUrl}/api/accounts/${createdAccountId}/cdn/files/abc123?source=upload`, {
      method: "DELETE",
      headers: { Cookie: userCookie },
    });
    assert.equal(delDenied.status, 403);
  });

  it("verifies Python portal_client helpers, Flight T-chunks, and CDN URL normalization", () => {
    const py = spawnSync(
      process.platform === "win32" ? "python" : "python3",
      [
        "-c",
        `
import sys, json
sys.path.insert(0, "scripts")
import portal_client as pc

assert pc._resolve_cdn_url("reports/a.pdf", pc.PPE_CDN) == "https://cdn-ppe.premiumportal.id/be/reports/a.pdf"
assert pc._resolve_cdn_url("reports/a.pdf", pc.PP_CDN) == "https://cdn.premiumportal.id/be/reports/a.pdf"
assert pc._resolve_cdn_url("https://example.com/x.pdf", pc.PPE_CDN) == "https://example.com/x.pdf"
assert pc._doc_content_type("paper.docx").endswith("document")
assert pc._doc_content_type("slides.pptx").endswith("presentation")
assert pc._normalize_similarity_item({"_id": "1", "documentName": "tes.pdf", "status": "reviewed", "plagiarismPercentage": 12, "finalDocument": "r/1.pdf"}, pc.PP_CDN)["downloadUrl"] == "https://cdn.premiumportal.id/be/r/1.pdf"
assert pc._storage_matches_upload({"id": "s1", "url": "https://cdn-ppe.premiumportal.id/presentation/user-uploads/u1/abc.png"}, "abc")
assert pc._storage_matches_upload({"id": "s2", "url": "https://cdn-ppe.premiumportal.id/presentation/user-uploads/u1/other.png"}, "abc", "https://cdn-ppe.premiumportal.id/presentation/user-uploads/u1/other.png")
assert not pc._storage_matches_upload({"id": "s3", "url": "https://cdn-ppe.premiumportal.id/presentation/user-uploads/u1/abcd.png"}, "abc")
assert not pc._storage_matches_upload({"id": "s4", "url": "https://cdn-ppe.premiumportal.id/presentation/user-uploads/u1/abc.png"}, "abc", "https://cdn-ppe.premiumportal.id/presentation/user-uploads/u1/other.png")
assert pc.extract_data_line('0:{"a":"b"}\\n1:{"success":true,"data":{"point":3}}')["data"]["point"] == 3
flight = '2:T18,https://example.com/file1:{"success":true,"data":{"url":"$2"}}'
assert pc.extract_data_line(flight)["data"]["url"] == "https://example.com/file"
hdrs = pc._presign_put_headers("https://r2.example/obj?X-Amz-SignedHeaders=host&x-amz-acl=public-read", {"Content-Type": "image/png", "x-amz-acl": "public-read"})
assert hdrs == {"Content-Type": "image/png"}
hdrs2 = pc._presign_put_headers("https://r2.example/obj?X-Amz-SignedHeaders=host%3Bx-amz-acl", {"Content-Type": "image/png", "x-amz-acl": "public-read"})
assert hdrs2 == {"Content-Type": "image/png", "x-amz-acl": "public-read"}
class FakeRes:
    url = "https://ppe.premiumportal.id/dashboard/presentation"
    status_code = 303
    headers = {"x-action-redirect": "/auth/login"}
assert pc._is_auth_redirect(FakeRes()) is True
body, ctype = pc._build_multipart_action([("1_mode", "regular"), ("1_includeQuotes", "true")], ("1_file", 'bad"name\\n.pdf', "application/pdf", b"%PDF-1.4"))
assert ctype.startswith("multipart/form-data; boundary=")
text = body.decode("utf-8")
assert 'filename="badname.pdf"' in text
assert text.index('name="1_file"') < text.index('name="1_includeQuotes"') < text.index('name="0"')
print("OK")
`,
      ],
      { encoding: "utf8" },
    );
    assert.equal(py.status, 0, py.stderr);
    assert.equal(py.stdout.trim(), "OK");
  });
});

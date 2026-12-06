import { describe, it, expect } from "vitest";
import {
  parseBackupFile,
  validateFileSize,
  validateCookieRecord,
  validateDomain,
  validateCookiePrefixes,
} from "../../src/core/validation";
import { CookieRecord } from "../../src/core/schema";
import { ValidationError, SchemaError } from "../../src/core/errors";

describe("Validation - File Level", () => {
  it("should reject file exceeding 10MB", () => {
    const elevenMB = 11 * 1024 * 1024;
    expect(() => validateFileSize(elevenMB)).toThrow(ValidationError);
  });

  it("should accept file under 10MB", () => {
    const fiveMB = 5 * 1024 * 1024;
    expect(() => validateFileSize(fiveMB)).not.toThrow();
  });

  it("should reject invalid JSON", () => {
    expect(() => parseBackupFile("not valid json {")).toThrow(SchemaError);
  });

  it("should reject non-object JSON", () => {
    expect(() => parseBackupFile('"string"')).toThrow(SchemaError);
    expect(() => parseBackupFile("123")).toThrow(SchemaError);
    expect(() => parseBackupFile("[]")).toThrow(SchemaError);
  });

  it("should reject wrong format identifier", () => {
    const json = JSON.stringify({
      format: "wrong-format",
      schemaVersion: 1,
      cookies: [],
    });
    expect(() => parseBackupFile(json)).toThrow(SchemaError);
  });

  it("should reject unsupported schema version", () => {
    const json = JSON.stringify({
      format: "chromium-cookie-backup",
      schemaVersion: 999,
      cookies: [],
    });
    expect(() => parseBackupFile(json)).toThrow(SchemaError);
  });

  it("should reject missing cookies array", () => {
    const json = JSON.stringify({
      format: "chromium-cookie-backup",
      schemaVersion: 1,
    });
    expect(() => parseBackupFile(json)).toThrow(SchemaError);
  });

  it("should reject more than 10,000 records", () => {
    const cookies = new Array(10001).fill({});
    const json = JSON.stringify({
      format: "chromium-cookie-backup",
      schemaVersion: 1,
      cookies,
    });
    expect(() => parseBackupFile(json)).toThrow(ValidationError);
  });
});

describe("Validation - Cookie Record", () => {
  const validRecord: CookieRecord = {
    name: "session_id",
    value: "abc123xyz",
    domain: ".example.com",
    hostOnly: false,
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "lax",
    session: false,
    expirationDate: Math.floor(Date.now() / 1000) + 86400,
    storeId: "0",
  };

  it("should validate a completely valid record", () => {
    const result = validateCookieRecord(validRecord, 0);
    expect(result.valid).toBe(true);
  });

  it("should reject empty name", () => {
    const record = { ...validRecord, name: "" };
    const result = validateCookieRecord(record, 0);
    expect(result.valid).toBe(false);
    expect(result.reason).toContain("name");
  });

  it("should reject non-string value", () => {
    const record = { ...validRecord, value: 12345 as any };
    const result = validateCookieRecord(record, 0);
    expect(result.valid).toBe(false);
    expect(result.reason).toContain("value");
  });

  it("should reject empty domain", () => {
    const record = { ...validRecord, domain: "" };
    const result = validateCookieRecord(record, 0);
    expect(result.valid).toBe(false);
  });

  it("should reject empty path", () => {
    const record = { ...validRecord, path: "" };
    const result = validateCookieRecord(record, 0);
    expect(result.valid).toBe(false);
  });

  it("should reject invalid sameSite", () => {
    const record = { ...validRecord, sameSite: "invalid" as any };
    const result = validateCookieRecord(record, 0);
    expect(result.valid).toBe(false);
    expect(result.reason).toContain("sameSite");
  });

  it("should reject persistent cookie without expirationDate", () => {
    const record = { ...validRecord, session: false, expirationDate: undefined };
    const result = validateCookieRecord(record, 0);
    expect(result.valid).toBe(false);
    expect(result.reason).toContain("expirationDate");
  });

  it("should reject persistent cookie with non-positive expirationDate", () => {
    const record = { ...validRecord, session: false, expirationDate: 0 };
    const result = validateCookieRecord(record, 0);
    expect(result.valid).toBe(false);
  });

  it("should reject already expired persistent cookie", () => {
    const record = { ...validRecord, session: false, expirationDate: 1000 };
    const result = validateCookieRecord(record, 0);
    expect(result.valid).toBe(false);
    expect(result.reason).toContain("kedaluwarsa");
  });

  it("should reject session cookie with expirationDate", () => {
    const record = { ...validRecord, session: true, expirationDate: 9999999999 };
    const result = validateCookieRecord(record, 0);
    expect(result.valid).toBe(false);
    expect(result.reason).toContain("session cookie");
  });

  it("should validate session cookie without expirationDate", () => {
    const record = { ...validRecord, session: true, expirationDate: undefined };
    const result = validateCookieRecord(record, 0);
    expect(result.valid).toBe(true);
  });

  it("should reject SameSite=None without Secure=true", () => {
    const record = { ...validRecord, sameSite: "no_restriction" as const, secure: false };
    const result = validateCookieRecord(record, 0);
    expect(result.valid).toBe(false);
    expect(result.reason).toContain("Secure=true");
  });

  it("should accept SameSite=None with Secure=true", () => {
    const record = { ...validRecord, sameSite: "no_restriction" as const, secure: true };
    const result = validateCookieRecord(record, 0);
    expect(result.valid).toBe(true);
  });
});

describe("Validation - Cookie Prefixes", () => {
  const baseRecord: CookieRecord = {
    name: "test",
    value: "val",
    domain: "example.com",
    hostOnly: true,
    path: "/",
    secure: true,
    httpOnly: false,
    sameSite: "lax",
    session: true,
    storeId: "0",
  };

  it("should enforce __Secure- prefix requires secure=true", () => {
    const valid = { ...baseRecord, name: "__Secure-auth", secure: true };
    expect(validateCookiePrefixes(valid).valid).toBe(true);

    const invalid = { ...baseRecord, name: "__Secure-auth", secure: false };
    expect(validateCookiePrefixes(invalid).valid).toBe(false);
  });

  it("should enforce __Host- prefix requirements (secure, hostOnly, path=/)", () => {
    const valid = {
      ...baseRecord,
      name: "__Host-token",
      secure: true,
      hostOnly: true,
      path: "/",
    };
    expect(validateCookiePrefixes(valid).valid).toBe(true);

    const notSecure = { ...valid, secure: false };
    expect(validateCookiePrefixes(notSecure).valid).toBe(false);

    const notHostOnly = { ...valid, hostOnly: false };
    expect(validateCookiePrefixes(notHostOnly).valid).toBe(false);

    const wrongPath = { ...valid, path: "/api" };
    expect(validateCookiePrefixes(wrongPath).valid).toBe(false);
  });
});

describe("Validation - Domain Format", () => {
  it("should accept standard domain", () => {
    expect(validateDomain("example.com").valid).toBe(true);
    expect(validateDomain(".example.com").valid).toBe(true);
    expect(validateDomain("sub.domain.example.co.uk").valid).toBe(true);
  });

  it("should accept localhost", () => {
    expect(validateDomain("localhost").valid).toBe(true);
  });

  it("should reject empty domain", () => {
    expect(validateDomain("").valid).toBe(false);
    expect(validateDomain(".").valid).toBe(false);
  });
});

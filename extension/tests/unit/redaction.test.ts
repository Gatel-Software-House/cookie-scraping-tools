import { describe, it, expect } from "vitest";
import {
  maskValue,
  redactRecord,
  sanitizeImportResults,
  containsSuspiciousContent,
  escapeHtml,
} from "../../src/security/redaction";
import { CookieRecord, ImportResult } from "../../src/core/schema";

describe("Redaction", () => {
  describe("maskValue", () => {
    it("should mask values longer than 3 chars", () => {
      const result = maskValue("abcdef123");
      expect(result.startsWith("abc")).toBe(true);
      expect(result).not.toContain("def");
      expect(result.length).toBeGreaterThan(3);
    });

    it("should fully mask short values", () => {
      const result = maskValue("ab");
      expect(result).toBe("••");
    });

    it("should handle empty value", () => {
      const result = maskValue("");
      expect(result).toBe("");
    });

    it("should mask single character", () => {
      const result = maskValue("x");
      expect(result).toBe("•");
    });

    it("should limit mask length", () => {
      const longValue = "a".repeat(100);
      const result = maskValue(longValue);
      // 3 visible + max 20 mask chars
      expect(result.length).toBeLessThanOrEqual(23);
    });
  });

  describe("redactRecord", () => {
    it("should mask cookie value in record", () => {
      const record: CookieRecord = {
        name: "token",
        value: "secret_session_value_12345",
        domain: "example.com",
        hostOnly: true,
        path: "/",
        secure: true,
        httpOnly: true,
        sameSite: "lax",
        session: true,
        storeId: "0",
      };

      const redacted = redactRecord(record);
      expect(redacted.value).not.toBe(record.value);
      expect(redacted.value.startsWith("sec")).toBe(true);
      expect(redacted.name).toBe(record.name); // name preserved
      expect(redacted.domain).toBe(record.domain); // domain preserved
    });
  });

  describe("sanitizeImportResults", () => {
    it("should strip cookie values from results", () => {
      const results: ImportResult[] = [
        {
          record: {
            name: "token",
            value: "secret_value",
            domain: "example.com",
            hostOnly: true,
            path: "/",
            secure: true,
            httpOnly: true,
            sameSite: "lax",
            session: true,
            storeId: "0",
          },
          status: "created_verified",
          reason: undefined,
        },
      ];

      const sanitized = sanitizeImportResults(results);
      expect(sanitized[0]).not.toHaveProperty("value");
      expect(sanitized[0].name).toBe("token");
      expect(sanitized[0].domain).toBe("example.com");
      expect(sanitized[0].status).toBe("created_verified");
    });
  });

  describe("containsSuspiciousContent", () => {
    it("should detect script tags", () => {
      expect(containsSuspiciousContent("<script>alert(1)</script>")).toBe(true);
    });

    it("should detect javascript: URI", () => {
      expect(containsSuspiciousContent("javascript:alert(1)")).toBe(true);
    });

    it("should detect event handlers", () => {
      expect(containsSuspiciousContent('onload=alert(1)')).toBe(true);
    });

    it("should not flag normal values", () => {
      expect(containsSuspiciousContent("abc123def456")).toBe(false);
      expect(containsSuspiciousContent("eyJhbGciOiJIUzI1NiJ9.token")).toBe(false);
    });
  });

  describe("escapeHtml", () => {
    it("should escape HTML special characters", () => {
      expect(escapeHtml("<script>")).toBe("&lt;script&gt;");
      expect(escapeHtml('"test"')).toBe("&quot;test&quot;");
      expect(escapeHtml("a&b")).toBe("a&amp;b");
      expect(escapeHtml("it's")).toBe("it&#039;s");
    });

    it("should leave safe strings unchanged", () => {
      expect(escapeHtml("hello world 123")).toBe("hello world 123");
    });
  });
});

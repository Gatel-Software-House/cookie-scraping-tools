import { describe, it, expect } from "vitest";
import { compareAttributes } from "../../src/core/cookie-mapper";
import { CookieRecord } from "../../src/core/schema";

describe("Cookie Mapper - compareAttributes", () => {
  const baseRecord: CookieRecord = {
    name: "token",
    value: "abc123",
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

  it("should match identical records", () => {
    const result = compareAttributes(baseRecord, { ...baseRecord });
    expect(result.match).toBe(true);
    expect(result.differences).toHaveLength(0);
  });

  it("should detect value difference", () => {
    const modified = { ...baseRecord, value: "different" };
    const result = compareAttributes(baseRecord, modified);
    expect(result.match).toBe(false);
    expect(result.differences).toContain("value");
  });

  it("should detect secure flag difference", () => {
    const modified = { ...baseRecord, secure: false };
    const result = compareAttributes(baseRecord, modified);
    expect(result.match).toBe(false);
    expect(result.differences).toContain("secure");
  });

  it("should detect sameSite difference", () => {
    const modified = { ...baseRecord, sameSite: "strict" as const };
    const result = compareAttributes(baseRecord, modified);
    expect(result.match).toBe(false);
    expect(result.differences).toContain("sameSite");
  });

  it("should detect multiple differences", () => {
    const modified = { ...baseRecord, value: "new", httpOnly: false, path: "/api" };
    const result = compareAttributes(baseRecord, modified);
    expect(result.match).toBe(false);
    expect(result.differences).toContain("value");
    expect(result.differences).toContain("httpOnly");
    expect(result.differences).toContain("path");
  });

  it("should tolerate expiry difference within tolerance (default 2s)", () => {
    const modified = { ...baseRecord, expirationDate: baseRecord.expirationDate! + 1 };
    const result = compareAttributes(baseRecord, modified);
    expect(result.match).toBe(true);
  });

  it("should detect expiry difference beyond tolerance", () => {
    const modified = { ...baseRecord, expirationDate: baseRecord.expirationDate! + 10 };
    const result = compareAttributes(baseRecord, modified);
    expect(result.match).toBe(false);
    expect(result.differences).toContain("expirationDate");
  });
});

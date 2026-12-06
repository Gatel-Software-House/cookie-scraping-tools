import { describe, it, expect } from "vitest";
import {
  getCookieIdentity,
  cookieIdentityKey,
  areSameIdentity,
  findDuplicates,
} from "../../src/core/identity";
import { CookieRecord } from "../../src/core/schema";

describe("Cookie Identity", () => {
  const baseRecord: CookieRecord = {
    name: "token",
    value: "abc",
    domain: "example.com",
    hostOnly: true,
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "lax",
    session: true,
    storeId: "0",
  };

  it("should extract identity correctly", () => {
    const identity = getCookieIdentity(baseRecord);
    expect(identity).toEqual({
      name: "token",
      domain: "example.com",
      hostOnly: true,
      path: "/",
      storeId: "0",
      partitionKey: undefined,
    });
  });

  it("should create deterministic identity key", () => {
    const key = cookieIdentityKey(baseRecord);
    expect(key).toBe("0|example.com|true|/|token");
  });

  it("should include partition key in identity if present", () => {
    const partitionedRecord: CookieRecord = {
      ...baseRecord,
      partitionKey: {
        topLevelSite: "https://parent.com",
        hasCrossSiteAncestor: true,
      },
    };

    const key = cookieIdentityKey(partitionedRecord);
    expect(key).toBe("0|example.com|true|/|token|https://parent.com|true");
  });

  it("should distinguish different stores", () => {
    const rec1 = { ...baseRecord, storeId: "0" };
    const rec2 = { ...baseRecord, storeId: "1" };
    expect(areSameIdentity(rec1, rec2)).toBe(false);
  });

  it("should distinguish different hostOnly flags", () => {
    const rec1 = { ...baseRecord, hostOnly: true };
    const rec2 = { ...baseRecord, hostOnly: false };
    expect(areSameIdentity(rec1, rec2)).toBe(false);
  });

  it("should distinguish different paths", () => {
    const rec1 = { ...baseRecord, path: "/" };
    const rec2 = { ...baseRecord, path: "/api" };
    expect(areSameIdentity(rec1, rec2)).toBe(false);
  });

  it("should consider identical identity records as same", () => {
    const rec1 = { ...baseRecord, value: "val1" };
    const rec2 = { ...baseRecord, value: "val2" }; // different value, same identity
    expect(areSameIdentity(rec1, rec2)).toBe(true);
  });

  it("should find duplicates in a list", () => {
    const records: CookieRecord[] = [
      { ...baseRecord, name: "a" },
      { ...baseRecord, name: "b" },
      { ...baseRecord, name: "a", value: "diff" }, // duplicate of index 0
      { ...baseRecord, name: "c" },
    ];

    const dupes = findDuplicates(records);
    expect(dupes.size).toBe(1);

    const key = cookieIdentityKey(records[0]);
    expect(dupes.get(key)).toEqual([0, 2]);
  });
});

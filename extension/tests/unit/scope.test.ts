import { describe, it, expect } from "vitest";
import {
  parseDomainScope,
  isDomainInScope,
  isSameRegistrableDomain,
  extractUniqueDomains,
} from "../../src/core/scope";

describe("Domain Scope", () => {
  it("should parse domain scope with tldts", () => {
    const scope = parseDomainScope("sub.example.com");
    expect(scope.hostname).toBe("sub.example.com");
    expect(scope.registrableDomain).toBe("example.com");
    expect(scope.publicSuffix).toBe("com");
    expect(scope.isIP).toBe(false);
  });

  it("should handle IP addresses", () => {
    const scope = parseDomainScope("127.0.0.1");
    expect(scope.isIP).toBe(true);
  });

  describe("isDomainInScope", () => {
    it("host-only cookies should only match exact hostname", () => {
      expect(isDomainInScope("example.com", "example.com", true)).toBe(true);
      expect(isDomainInScope("sub.example.com", "example.com", true)).toBe(false);
      expect(isDomainInScope("example.com", "sub.example.com", true)).toBe(false);
    });

    it("domain cookies should match domain and subdomains", () => {
      expect(isDomainInScope(".example.com", "example.com", false)).toBe(true);
      expect(isDomainInScope(".example.com", "sub.example.com", false)).toBe(true);
      expect(isDomainInScope(".example.com", "deep.sub.example.com", false)).toBe(true);
    });

    it("domain cookies without leading dot should also match", () => {
      expect(isDomainInScope("example.com", "example.com", false)).toBe(true);
      expect(isDomainInScope("example.com", "sub.example.com", false)).toBe(true);
    });

    it("should reject lookalike/partial domain match", () => {
      // evil-example.com should NOT match example.com
      expect(isDomainInScope(".example.com", "evil-example.com", false)).toBe(false);
      expect(isDomainInScope("example.com", "evil-example.com", false)).toBe(false);
      expect(isDomainInScope("example.com", "myexample.com", false)).toBe(false);
    });
  });

  describe("isSameRegistrableDomain", () => {
    it("should identify domains with same eTLD+1", () => {
      expect(isSameRegistrableDomain("a.example.com", "b.example.com")).toBe(true);
      expect(isSameRegistrableDomain("example.com", "sub.example.com")).toBe(true);
      expect(isSameRegistrableDomain("foo.example.co.uk", "bar.example.co.uk")).toBe(true);
    });

    it("should distinguish different registrable domains", () => {
      expect(isSameRegistrableDomain("example.com", "evil-example.com")).toBe(false);
      expect(isSameRegistrableDomain("example.com", "google.com")).toBe(false);
      expect(isSameRegistrableDomain("example.co.uk", "example.com")).toBe(false);
    });
  });

  describe("extractUniqueDomains", () => {
    it("should extract sorted unique domains without leading dots", () => {
      const cookies = [
        { domain: ".b.com" },
        { domain: "a.com" },
        { domain: ".a.com" },
        { domain: "c.com" },
      ];
      expect(extractUniqueDomains(cookies)).toEqual(["a.com", "b.com", "c.com"]);
    });
  });
});

/**
 * Maps chrome.cookies.Cookie objects to CookieRecord and vice versa
 */

import { CookieRecord } from "./schema";
import { cookieToRecord, constructCookieURL } from "../platform/cookies";

/**
 * Convert Chrome API cookies to CookieRecords with deterministic ordering
 */
export function mapCookiesToRecords(
  cookies: chrome.cookies.Cookie[]
): CookieRecord[] {
  return cookies
    .map(cookieToRecord)
    .sort(compareCookieRecords);
}

/**
 * Deterministic sort for stable exports:
 * 1. storeId
 * 2. domain (without leading dot)
 * 3. path
 * 4. name
 */
export function compareCookieRecords(a: CookieRecord, b: CookieRecord): number {
  const storeCompare = a.storeId.localeCompare(b.storeId);
  if (storeCompare !== 0) return storeCompare;

  const domainA = a.domain.replace(/^\./, "");
  const domainB = b.domain.replace(/^\./, "");
  const domainCompare = domainA.localeCompare(domainB);
  if (domainCompare !== 0) return domainCompare;

  const pathCompare = a.path.localeCompare(b.path);
  if (pathCompare !== 0) return pathCompare;

  return a.name.localeCompare(b.name);
}

/**
 * Build URL for cookie set/remove operations
 */
export function buildCookieURL(record: CookieRecord): string {
  return constructCookieURL(record);
}

/**
 * Compare two cookie records to detect attribute changes
 */
export function compareAttributes(
  expected: CookieRecord,
  actual: CookieRecord,
  expiryToleranceSec = 2
): { match: boolean; differences: string[] } {
  const differences: string[] = [];

  if (expected.name !== actual.name) differences.push("name");
  if (expected.value !== actual.value) differences.push("value");
  if (expected.domain !== actual.domain) differences.push("domain");
  if (expected.hostOnly !== actual.hostOnly) differences.push("hostOnly");
  if (expected.path !== actual.path) differences.push("path");
  if (expected.secure !== actual.secure) differences.push("secure");
  if (expected.httpOnly !== actual.httpOnly) differences.push("httpOnly");
  if (expected.sameSite !== actual.sameSite) differences.push("sameSite");
  if (expected.session !== actual.session) differences.push("session");

  // Compare expiry with tolerance
  if (!expected.session && !actual.session) {
    const diff = Math.abs(
      (expected.expirationDate ?? 0) - (actual.expirationDate ?? 0)
    );
    if (diff > expiryToleranceSec) {
      differences.push("expirationDate");
    }
  }

  return {
    match: differences.length === 0,
    differences,
  };
}

/**
 * Security: redaction utilities for cookie values in logs and UI
 */

import { CookieRecord, ImportResult } from "../core/schema";

const MASK_CHAR = "•";
const VISIBLE_CHARS = 3;

/**
 * Mask a cookie value: show first few chars, mask the rest
 */
export function maskValue(value: string): string {
  if (value.length <= VISIBLE_CHARS) {
    return MASK_CHAR.repeat(value.length);
  }

  const visible = value.substring(0, VISIBLE_CHARS);
  const masked = MASK_CHAR.repeat(Math.min(value.length - VISIBLE_CHARS, 20));
  return visible + masked;
}

/**
 * Create a sanitized copy of a CookieRecord with masked value
 */
export function redactRecord(record: CookieRecord): CookieRecord {
  return {
    ...record,
    value: maskValue(record.value),
  };
}

/**
 * Create a sanitized copy of import results for report download
 */
export function sanitizeImportResults(
  results: ImportResult[]
): Array<{ name: string; domain: string; path: string; status: string; reason?: string }> {
  return results.map((result) => ({
    name: result.record.name,
    domain: result.record.domain,
    path: result.record.path,
    status: result.status,
    reason: result.reason,
  }));
}

/**
 * Check for potential XSS/injection payloads in cookie values
 * (for display safety, not security filtering)
 */
export function containsSuspiciousContent(value: string): boolean {
  const patterns = [
    /<script/i,
    /javascript:/i,
    /on\w+=/i,
    /<iframe/i,
    /<object/i,
    /<embed/i,
  ];

  return patterns.some((p) => p.test(value));
}

/**
 * Safely render text content — HTML-encode for display
 */
export function escapeHtml(text: string): string {
  const map: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  };

  return text.replace(/[&<>"']/g, (char) => map[char] || char);
}

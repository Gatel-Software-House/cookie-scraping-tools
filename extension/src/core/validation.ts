/**
 * Validation logic for cookie records and backup files
 */

import {
  CookieRecord,
  CookieBackupFile,
  SCHEMA_VERSION,
  FORMAT_ID,
  SameSiteStatus,
} from "./schema";
import { ValidationError, SchemaError } from "./errors";
import { parse } from "tldts";

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MiB
const MAX_RECORDS = 10_000;

const VALID_SAMESITE: SameSiteStatus[] = [
  "no_restriction",
  "lax",
  "strict",
  "unspecified",
];

export function validateFileSize(size: number): void {
  if (size > MAX_FILE_SIZE) {
    throw new ValidationError(
      `File ukuran ${Math.round(size / 1024 / 1024)}MB melebihi batas ${MAX_FILE_SIZE / 1024 / 1024}MB`
    );
  }
}

export function parseBackupFile(content: string): CookieBackupFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new SchemaError("File bukan JSON yang valid");
  }

  if (!isObject(parsed)) {
    throw new SchemaError("File harus berupa object JSON");
  }

  // Validate format and version
  if (parsed.format !== FORMAT_ID) {
    throw new SchemaError(
      `Format tidak dikenal: ${parsed.format}. Hanya ${FORMAT_ID} yang didukung`
    );
  }

  if (parsed.schemaVersion !== SCHEMA_VERSION) {
    throw new SchemaError(
      `Schema version ${parsed.schemaVersion} tidak didukung. Versi yang didukung: ${SCHEMA_VERSION}`
    );
  }

  // Validate structure
  if (!Array.isArray(parsed.cookies)) {
    throw new SchemaError("Field 'cookies' harus berupa array");
  }

  if (parsed.cookies.length > MAX_RECORDS) {
    throw new ValidationError(
      `Jumlah record ${parsed.cookies.length} melebihi batas ${MAX_RECORDS}`
    );
  }

  // Basic validation passed, return as CookieBackupFile
  return parsed as unknown as CookieBackupFile;
}

export function validateCookieRecord(
  record: CookieRecord,
  index: number
): { valid: boolean; reason?: string } {
  // Required string fields
  if (typeof record.name !== "string" || record.name === "") {
    return { valid: false, reason: `Record ${index}: name harus string non-kosong` };
  }

  if (typeof record.value !== "string") {
    return { valid: false, reason: `Record ${index}: value harus string` };
  }

  if (typeof record.domain !== "string" || record.domain === "") {
    return { valid: false, reason: `Record ${index}: domain harus string non-kosong` };
  }

  if (typeof record.path !== "string" || record.path === "") {
    return { valid: false, reason: `Record ${index}: path harus string non-kosong` };
  }

  // Validate domain format
  const domainValidation = validateDomain(record.domain);
  if (!domainValidation.valid) {
    return { valid: false, reason: `Record ${index}: ${domainValidation.reason}` };
  }

  // Boolean fields
  if (typeof record.hostOnly !== "boolean") {
    return { valid: false, reason: `Record ${index}: hostOnly harus boolean` };
  }

  if (typeof record.secure !== "boolean") {
    return { valid: false, reason: `Record ${index}: secure harus boolean` };
  }

  if (typeof record.httpOnly !== "boolean") {
    return { valid: false, reason: `Record ${index}: httpOnly harus boolean` };
  }

  if (typeof record.session !== "boolean") {
    return { valid: false, reason: `Record ${index}: session harus boolean` };
  }

  // SameSite
  if (!VALID_SAMESITE.includes(record.sameSite)) {
    return {
      valid: false,
      reason: `Record ${index}: sameSite tidak valid: ${record.sameSite}`,
    };
  }

  // Expiration validation
  if (!record.session) {
    if (typeof record.expirationDate !== "number") {
      return {
        valid: false,
        reason: `Record ${index}: persistent cookie harus memiliki expirationDate`,
      };
    }

    if (record.expirationDate <= 0) {
      return {
        valid: false,
        reason: `Record ${index}: expirationDate harus positif`,
      };
    }

    // Check if already expired
    const now = Date.now() / 1000;
    if (record.expirationDate < now) {
      return {
        valid: false,
        reason: `Cookie sudah kedaluwarsa pada ${new Date(record.expirationDate * 1000).toISOString()}`,
      };
    }
  } else if (record.expirationDate !== undefined) {
    return {
      valid: false,
      reason: `Record ${index}: session cookie tidak boleh memiliki expirationDate`,
    };
  }

  // Validate storeId
  if (typeof record.storeId !== "string") {
    return { valid: false, reason: `Record ${index}: storeId harus string` };
  }

  // Validate cookie name prefixes
  const prefixValidation = validateCookiePrefixes(record);
  if (!prefixValidation.valid) {
    return { valid: false, reason: `Record ${index}: ${prefixValidation.reason}` };
  }

  // Validate SameSite=None requires Secure
  if (record.sameSite === "no_restriction" && !record.secure) {
    return {
      valid: false,
      reason: `Record ${index}: SameSite=None memerlukan Secure=true`,
    };
  }

  return { valid: true };
}

export function validateDomain(domain: string): { valid: boolean; reason?: string } {
  // Domain can start with '.' for domain cookies
  const cleanDomain = domain.startsWith(".") ? domain.substring(1) : domain;

  // Check for empty after cleaning
  if (cleanDomain === "") {
    return { valid: false, reason: "Domain kosong" };
  }

  // Validate using tldts
  const parsed = parse(domain);

  // Must be a valid hostname or domain
  if (!parsed.hostname && !parsed.domain) {
    return { valid: false, reason: `Format domain tidak valid: ${domain}` };
  }

  return { valid: true };
}

export function validateCookiePrefixes(
  record: CookieRecord
): { valid: boolean; reason?: string } {
  // __Secure- prefix requires Secure flag
  if (record.name.startsWith("__Secure-") && !record.secure) {
    return {
      valid: false,
      reason: "Cookie dengan prefix __Secure- harus memiliki Secure=true",
    };
  }

  // __Host- prefix requires Secure, hostOnly, and path=/
  if (record.name.startsWith("__Host-")) {
    if (!record.secure) {
      return {
        valid: false,
        reason: "Cookie dengan prefix __Host- harus memiliki Secure=true",
      };
    }

    if (!record.hostOnly) {
      return {
        valid: false,
        reason: "Cookie dengan prefix __Host- harus memiliki hostOnly=true",
      };
    }

    if (record.path !== "/") {
      return {
        valid: false,
        reason: "Cookie dengan prefix __Host- harus memiliki path=/",
      };
    }
  }

  return { valid: true };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

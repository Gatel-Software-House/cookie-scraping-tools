/**
 * Schema definitions for cookie backup format v1
 */

export const SCHEMA_VERSION = 1;
export const FORMAT_ID = "chromium-cookie-backup";

export type SameSiteStatus = "no_restriction" | "lax" | "strict" | "unspecified";

export interface PartitionKey {
  topLevelSite?: string;
  hasCrossSiteAncestor?: boolean;
}

export interface CookieRecord {
  name: string;
  value: string;
  domain: string;
  hostOnly: boolean;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite: SameSiteStatus;
  session: boolean;
  expirationDate?: number; // epoch seconds (not milliseconds)
  storeId: string; // source store metadata, not auto-apply target
  partitionKey?: PartitionKey;
}

export interface ExportScope {
  type: "url" | "hostname" | "domain" | "multiple-domains" | "all-accessible";
  values: string[];
  storeIds: string[];
}

export interface ExportMetadata {
  appName: string;
  appVersion: string;
  browserName?: string;
  browserVersion?: string;
  platform?: string;
}

export interface CookieBackupFile {
  format: string;
  schemaVersion: number;
  exportedAt: string; // ISO 8601 UTC
  metadata: ExportMetadata;
  scope: ExportScope;
  cookies: CookieRecord[];
}

export interface ImportStatistics {
  total: number;
  created: number;
  updated: number;
  skipped: number;
  invalid: number;
  unsupported: number;
  failed: number;
}

export type ImportStatus =
  | "created_verified"
  | "updated_verified"
  | "skipped"
  | "invalid"
  | "unsupported"
  | "failed"
  | "written_but_mismatch";

export interface ImportResult {
  record: CookieRecord;
  status: ImportStatus;
  reason?: string;
}

export interface ConflictPolicy {
  strategy: "skip-existing" | "overwrite-selected";
  selectedIndices?: Set<number>;
}

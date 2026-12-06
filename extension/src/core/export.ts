/**
 * Export logic — reads cookies and generates backup files
 */

import {
  CookieBackupFile,
  ExportScope,
  FORMAT_ID,
  SCHEMA_VERSION,
} from "./schema";
import { mapCookiesToRecords } from "./cookie-mapper";
import { extractUniqueDomains, isDomainInScope } from "./scope";
import { getAllCookies, getCookieStores } from "../platform/cookies";
import { checkPermissions, buildOriginPermissions } from "../platform/permissions";
import { PermissionError } from "./errors";

export interface ExportOptions {
  url?: string;
  hostname?: string;
  domains?: string[];
  allAccessible?: boolean;
  storeId?: string;
  includePartitioned?: boolean;
}

export interface ExportResult {
  backup: CookieBackupFile;
  stats: {
    totalCookies: number;
    domains: string[];
    storeIds: string[];
    partialFailures: string[];
  };
}

export async function exportCookies(
  options: ExportOptions
): Promise<ExportResult> {
  const partialFailures: string[] = [];

  // Determine scope
  const scope = buildExportScope(options);

  // Get available stores
  const stores = await getCookieStores();
  const storeIds = options.storeId
    ? [options.storeId]
    : stores.map((s) => s.id);

  // Verify permissions for targeted domains
  if (options.domains && options.domains.length > 0) {
    const origins = buildOriginPermissions(options.domains);
    const hasPermission = await checkPermissions({ origins });
    if (!hasPermission) {
      throw new PermissionError(
        "Izin akses domain belum diberikan. Klik 'Grant Permission' untuk memberikan izin."
      );
    }
  }

  // Fetch cookies
  let allCookies: chrome.cookies.Cookie[] = [];

  for (const storeId of storeIds) {
    try {
      if (options.url) {
        const cookies = await getAllCookies({ url: options.url, storeId });
        allCookies = allCookies.concat(cookies);
      } else if (options.hostname || options.domains) {
        // For hostname/domain, use domain filter
        const targetDomains = options.hostname
          ? [options.hostname]
          : options.domains!;

        for (const domain of targetDomains) {
          try {
            const cookies = await getAllCookies({ domain, storeId });
            allCookies = allCookies.concat(cookies);
          } catch {
            partialFailures.push(`Domain ${domain} di store ${storeId}`);
          }
        }
      } else {
        // All accessible
        const cookies = await getAllCookies({ storeId });
        allCookies = allCookies.concat(cookies);
      }

      // Also try to get partitioned cookies if supported
      if (options.includePartitioned !== false) {
        try {
          const partitionedCookies = await getAllCookies({
            storeId,
            partitionKey: {},
          });
          // Merge without duplicates
          const existingKeys = new Set(
            allCookies.map(
              (c) => `${c.storeId}|${c.domain}|${c.path}|${c.name}`
            )
          );
          for (const c of partitionedCookies) {
            const key = `${c.storeId}|${c.domain}|${c.path}|${c.name}`;
            if (!existingKeys.has(key)) {
              allCookies.push(c);
              existingKeys.add(key);
            }
          }
        } catch {
          // Partitioned cookies not supported in this browser version
          partialFailures.push("Partitioned cookies tidak didukung browser ini");
        }
      }
    } catch {
      partialFailures.push(`Store ${storeId} tidak dapat diakses`);
    }
  }

  // Post-filter cookies for domain scope if hostname specified
  if (options.hostname) {
    allCookies = allCookies.filter((c) =>
      isDomainInScope(c.domain, options.hostname!, c.hostOnly)
    );
  }

  // Convert to records
  const records = mapCookiesToRecords(allCookies);
  const domains = extractUniqueDomains(records);

  // Build scope for backup file
  scope.storeIds = storeIds;

  const backup: CookieBackupFile = {
    format: FORMAT_ID,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    metadata: {
      appName: "Cookie Export & Import",
      appVersion: "1.0.0",
    },
    scope,
    cookies: records,
  };

  return {
    backup,
    stats: {
      totalCookies: records.length,
      domains,
      storeIds,
      partialFailures,
    },
  };
}

function buildExportScope(options: ExportOptions): ExportScope {
  if (options.url) {
    return { type: "url", values: [options.url], storeIds: [] };
  }
  if (options.hostname) {
    return { type: "hostname", values: [options.hostname], storeIds: [] };
  }
  if (options.domains) {
    return { type: "multiple-domains", values: options.domains, storeIds: [] };
  }
  return { type: "all-accessible", values: [], storeIds: [] };
}

export function createBackupFilename(domains: string[]): string {
  const timestamp = new Date()
    .toISOString()
    .replace(/[:.]/g, "-")
    .replace("T", "_")
    .slice(0, 19);
  const domainPart =
    domains.length === 1
      ? domains[0].replace(/[^a-zA-Z0-9.-]/g, "_")
      : `${domains.length}-domains`;
  return `cookies_${domainPart}_${timestamp}.json`;
}

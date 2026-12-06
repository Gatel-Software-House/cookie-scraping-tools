/**
 * Import planner — builds the dry-run plan before applying changes
 */

import {
  CookieRecord,
  CookieBackupFile,
  ConflictPolicy,
  ImportStatus,
} from "./schema";
import { validateCookieRecord } from "./validation";
import { cookieIdentityKey } from "./identity";
import { extractUniqueDomains } from "./scope";
import { constructCookieURL, getAllCookies, getCookieStores } from "../platform/cookies";
import { cookieToRecord } from "../platform/cookies";
import { compareAttributes } from "./cookie-mapper";

export interface PlanItem {
  index: number;
  record: CookieRecord;
  targetUrl: string;
  targetStoreId: string;
  status: ImportStatus | "pending";
  reason?: string;
  existingCookie?: CookieRecord;
  hasConflict: boolean;
}

export interface ImportPlan {
  items: PlanItem[];
  domains: string[];
  availableStores: chrome.cookies.CookieStore[];
  storeMapping: Map<string, string>;
  stats: {
    pending: number;
    invalid: number;
    unsupported: number;
    skipped: number;
    conflicts: number;
  };
}

export async function buildImportPlan(
  backup: CookieBackupFile,
  targetStoreId: string,
  conflictPolicy: ConflictPolicy
): Promise<ImportPlan> {
  const items: PlanItem[] = [];
  const availableStores = await getCookieStores();
  const availableStoreIds = new Set(availableStores.map((s) => s.id));

  // Map source storeIds to target
  const storeMapping = new Map<string, string>();
  const uniqueSourceStores = new Set(backup.cookies.map((c) => c.storeId));
  for (const sourceStore of uniqueSourceStores) {
    storeMapping.set(sourceStore, targetStoreId);
  }

  // Validate target store exists
  if (!availableStoreIds.has(targetStoreId)) {
    throw new Error(`Target store '${targetStoreId}' tidak tersedia`);
  }

  // Process each record
  for (let i = 0; i < backup.cookies.length; i++) {
    const record = backup.cookies[i];
    const mappedStoreId = storeMapping.get(record.storeId) ?? targetStoreId;
    const recordWithMappedStore = { ...record, storeId: mappedStoreId };

    // 1. Validate record
    const validation = validateCookieRecord(record, i);
    if (!validation.valid) {
      items.push({
        index: i,
        record,
        targetUrl: "",
        targetStoreId: mappedStoreId,
        status: "invalid",
        reason: validation.reason,
        hasConflict: false,
      });
      continue;
    }

    // 2. Build target URL
    const targetUrl = constructCookieURL(recordWithMappedStore);

    // 3. Check for existing cookies
    let existingCookie: CookieRecord | undefined;
    let hasConflict = false;

    try {
      const existingCookies = await getAllCookies({
        domain: record.domain.replace(/^\./, ""),
        name: record.name,
        path: record.path,
        storeId: mappedStoreId,
      });

      // Find exact match by identity
      const recordKey = cookieIdentityKey(recordWithMappedStore);
      for (const existing of existingCookies) {
        const existingRecord = cookieToRecord(existing);
        const existingWithStore = { ...existingRecord, storeId: mappedStoreId };
        if (cookieIdentityKey(existingWithStore) === recordKey) {
          existingCookie = existingRecord;
          hasConflict = true;
          break;
        }
      }
    } catch {
      // Permission might not be available yet, proceed as pending
    }

    // 4. Determine initial status based on conflict policy
    let status: ImportStatus | "pending" = "pending";
    let reason: string | undefined;

    if (hasConflict && existingCookie) {
      const comparison = compareAttributes(recordWithMappedStore, existingCookie);

      if (comparison.match) {
        status = "skipped";
        reason = "Cookie identik sudah ada";
      } else if (conflictPolicy.strategy === "skip-existing") {
        status = "skipped";
        reason = `Cookie sudah ada (perbedaan: ${comparison.differences.join(", ")})`;
      } else if (conflictPolicy.strategy === "overwrite-selected") {
        if (conflictPolicy.selectedIndices?.has(i)) {
          status = "pending";
          reason = `Akan menimpa (perbedaan: ${comparison.differences.join(", ")})`;
        } else {
          status = "skipped";
          reason = "Cookie konflik, tidak dipilih untuk ditimpa";
        }
      }
    }

    items.push({
      index: i,
      record,
      targetUrl,
      targetStoreId: mappedStoreId,
      status,
      reason,
      existingCookie,
      hasConflict,
    });
  }

  const domains = extractUniqueDomains(backup.cookies);

  return {
    items,
    domains,
    availableStores,
    storeMapping,
    stats: {
      pending: items.filter((i) => i.status === "pending").length,
      invalid: items.filter((i) => i.status === "invalid").length,
      unsupported: items.filter((i) => i.status === "unsupported").length,
      skipped: items.filter((i) => i.status === "skipped").length,
      conflicts: items.filter((i) => i.hasConflict).length,
    },
  };
}

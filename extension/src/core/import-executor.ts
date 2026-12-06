/**
 * Import executor — applies the import plan sequentially with verification
 */

import { CookieRecord, ImportResult, ImportStatistics, ImportStatus } from "./schema";
import { setCookie, getAllCookies } from "../platform/cookies";
import { cookieToRecord } from "../platform/cookies";
import { compareAttributes } from "./cookie-mapper";
import { cookieIdentityKey } from "./identity";
import { PlanItem } from "./import-plan";

export interface ExecutionCallbacks {
  onProgress: (current: number, total: number, item: ImportResult) => void;
  onComplete: (results: ImportResult[], stats: ImportStatistics) => void;
  shouldCancel: () => boolean;
}

export interface ExecutionSnapshot {
  targetUrl: string;
  originalCookie: CookieRecord | null;
}

export async function executeImportPlan(
  items: PlanItem[],
  callbacks: ExecutionCallbacks
): Promise<{ results: ImportResult[]; stats: ImportStatistics }> {
  const results: ImportResult[] = [];
  const pendingItems = items.filter((i) => i.status === "pending");
  const nonPendingItems = items.filter((i) => i.status !== "pending");

  // Add non-pending items as-is to results
  for (const item of nonPendingItems) {
    results.push({
      record: item.record,
      status: item.status as ImportStatus,
      reason: item.reason,
    });
  }

  // Process pending items sequentially
  for (let i = 0; i < pendingItems.length; i++) {
    // Check for cancel
    if (callbacks.shouldCancel()) {
      // Mark remaining as skipped
      for (let j = i; j < pendingItems.length; j++) {
        results.push({
          record: pendingItems[j].record,
          status: "skipped",
          reason: "Dibatalkan oleh pengguna",
        });
      }
      break;
    }

    const item = pendingItems[i];
    const result = await applyRecord(item);
    results.push(result);

    callbacks.onProgress(i + 1, pendingItems.length, result);
  }

  const stats = calculateStats(results);
  callbacks.onComplete(results, stats);

  return { results, stats };
}

async function applyRecord(item: PlanItem): Promise<ImportResult> {
  const record = item.record;
  const mappedRecord = { ...record, storeId: item.targetStoreId };
  const targetUrl = item.targetUrl;

  try {
    // Set the cookie
    const result = await setCookie(targetUrl, mappedRecord);

    if (!result) {
      return {
        record,
        status: "failed",
        reason: "chrome.cookies.set mengembalikan null — cookie mungkin ditolak browser",
      };
    }

    // Verify by reading back
    const verifyResult = await verifyCookie(mappedRecord);

    return {
      record,
      status: verifyResult.status,
      reason: verifyResult.reason,
    };
  } catch (error) {
    return {
      record,
      status: "failed",
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

async function verifyCookie(
  expected: CookieRecord
): Promise<{ status: ImportStatus; reason?: string }> {
  try {
    const existing = await getAllCookies({
      domain: expected.domain.replace(/^\./, ""),
      name: expected.name,
      path: expected.path,
      storeId: expected.storeId,
    });

    const expectedKey = cookieIdentityKey(expected);

    for (const cookie of existing) {
      const actual = cookieToRecord(cookie);
      const actualWithStore = { ...actual, storeId: expected.storeId };

      if (cookieIdentityKey(actualWithStore) === expectedKey) {
        const comparison = compareAttributes(expected, actual);

        if (comparison.match) {
          // Determine if this was a create or update based on context
          return { status: "created_verified" };
        } else {
          return {
            status: "written_but_mismatch",
            reason: `Perbedaan atribut setelah penulisan: ${comparison.differences.join(", ")}`,
          };
        }
      }
    }

    return {
      status: "failed",
      reason: "Cookie tidak ditemukan setelah penulisan — mungkin ditolak oleh browser",
    };
  } catch (error) {
    return {
      status: "failed",
      reason: `Verifikasi gagal: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

export function calculateStats(results: ImportResult[]): ImportStatistics {
  const stats: ImportStatistics = {
    total: results.length,
    created: 0,
    updated: 0,
    skipped: 0,
    invalid: 0,
    unsupported: 0,
    failed: 0,
  };

  for (const result of results) {
    switch (result.status) {
      case "created_verified":
        stats.created++;
        break;
      case "updated_verified":
        stats.updated++;
        break;
      case "skipped":
        stats.skipped++;
        break;
      case "invalid":
        stats.invalid++;
        break;
      case "unsupported":
        stats.unsupported++;
        break;
      case "failed":
      case "written_but_mismatch":
        stats.failed++;
        break;
    }
  }

  return stats;
}

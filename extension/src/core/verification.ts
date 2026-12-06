/**
 * Verification module — post-write cookie verification
 */

import { CookieRecord, ImportStatus } from "./schema";
import { getAllCookies, cookieToRecord } from "../platform/cookies";
import { compareAttributes } from "./cookie-mapper";
import { cookieIdentityKey } from "./identity";

export interface VerificationResult {
  status: ImportStatus;
  reason?: string;
  actualCookie?: CookieRecord;
}

/**
 * Verify that a cookie was written correctly by reading it back from the browser
 */
export async function verifyCookieWrite(
  expected: CookieRecord,
  isUpdate: boolean
): Promise<VerificationResult> {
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
          return {
            status: isUpdate ? "updated_verified" : "created_verified",
            actualCookie: actual,
          };
        } else {
          return {
            status: "written_but_mismatch",
            reason: `Perbedaan atribut: ${comparison.differences.join(", ")}`,
            actualCookie: actual,
          };
        }
      }
    }

    return {
      status: "failed",
      reason: "Cookie tidak ditemukan di browser setelah operasi penulisan",
    };
  } catch (error) {
    return {
      status: "failed",
      reason: `Verifikasi gagal: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

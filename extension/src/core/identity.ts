/**
 * Cookie identity — unique key for comparison and deduplication
 */

import { CookieRecord, PartitionKey } from "./schema";

export interface CookieIdentity {
  name: string;
  domain: string;
  hostOnly: boolean;
  path: string;
  storeId: string;
  partitionKey?: PartitionKey;
}

export function getCookieIdentity(record: CookieRecord): CookieIdentity {
  return {
    name: record.name,
    domain: record.domain,
    hostOnly: record.hostOnly,
    path: record.path,
    storeId: record.storeId,
    partitionKey: record.partitionKey,
  };
}

export function identityKey(identity: CookieIdentity): string {
  const parts = [
    identity.storeId,
    identity.domain,
    String(identity.hostOnly),
    identity.path,
    identity.name,
  ];

  if (identity.partitionKey) {
    parts.push(identity.partitionKey.topLevelSite ?? "");
    parts.push(String(identity.partitionKey.hasCrossSiteAncestor ?? ""));
  }

  return parts.join("|");
}

export function cookieIdentityKey(record: CookieRecord): string {
  return identityKey(getCookieIdentity(record));
}

export function areSameIdentity(a: CookieRecord, b: CookieRecord): boolean {
  return cookieIdentityKey(a) === cookieIdentityKey(b);
}

export function findDuplicates(records: CookieRecord[]): Map<string, number[]> {
  const indexMap = new Map<string, number[]>();

  for (let i = 0; i < records.length; i++) {
    const key = cookieIdentityKey(records[i]);
    const indices = indexMap.get(key) ?? [];
    indices.push(i);
    indexMap.set(key, indices);
  }

  const duplicates = new Map<string, number[]>();
  for (const [key, indices] of indexMap) {
    if (indices.length > 1) {
      duplicates.set(key, indices);
    }
  }

  return duplicates;
}

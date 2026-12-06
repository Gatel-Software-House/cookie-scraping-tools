/**
 * Platform adapter for cookie stores
 */

import { getCookieStores } from "./cookies";

export interface StoreInfo {
  id: string;
  tabIds: number[];
  isIncognito: boolean;
}

export async function getAvailableStores(): Promise<StoreInfo[]> {
  const stores = await getCookieStores();

  return stores.map((store) => ({
    id: store.id,
    tabIds: store.tabIds,
    // Store ID "1" is typically the incognito store in Chrome
    isIncognito: store.id === "1",
  }));
}

export function getDefaultStoreId(): string {
  return "0"; // Default Chrome store
}

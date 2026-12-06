/**
 * Platform adapter for chrome.cookies API
 */

import { CookieRecord, PartitionKey } from "../core/schema";
import { CookieError } from "../core/errors";

export interface CookieFilter {
  url?: string;
  name?: string;
  domain?: string;
  path?: string;
  secure?: boolean;
  session?: boolean;
  storeId?: string;
  partitionKey?: PartitionKey;
}

export async function getAllCookies(filter?: CookieFilter): Promise<chrome.cookies.Cookie[]> {
  try {
    const details: chrome.cookies.GetAllDetails = {};

    if (filter?.url) details.url = filter.url;
    if (filter?.name) details.name = filter.name;
    if (filter?.domain) details.domain = filter.domain;
    if (filter?.path) details.path = filter.path;
    if (filter?.secure !== undefined) details.secure = filter.secure;
    if (filter?.session !== undefined) details.session = filter.session;
    if (filter?.storeId) details.storeId = filter.storeId;
    if (filter?.partitionKey) details.partitionKey = filter.partitionKey;

    return await chrome.cookies.getAll(details);
  } catch (error) {
    throw new CookieError(
      `Gagal membaca cookies: ${error instanceof Error ? error.message : String(error)}`,
      "FETCH_ERROR",
      error
    );
  }
}

export async function setCookie(
  url: string,
  record: CookieRecord
): Promise<chrome.cookies.Cookie | null> {
  try {
    const details: chrome.cookies.SetDetails = {
      url,
      name: record.name,
      value: record.value,
      path: record.path,
      secure: record.secure,
      httpOnly: record.httpOnly,
      sameSite: mapSameSite(record.sameSite),
      storeId: record.storeId,
    };

    // Set domain only for domain cookies (not host-only)
    if (!record.hostOnly) {
      details.domain = record.domain;
    }

    // Set expiration for persistent cookies
    if (!record.session && record.expirationDate) {
      details.expirationDate = record.expirationDate;
    }

    // Set partition key if present
    if (record.partitionKey) {
      details.partitionKey = record.partitionKey;
    }

    return (await chrome.cookies.set(details)) ?? null;
  } catch (error) {
    throw new CookieError(
      `Gagal menulis cookie: ${error instanceof Error ? error.message : String(error)}`,
      "SET_ERROR",
      error
    );
  }
}

export async function removeCookie(
  url: string,
  name: string,
  storeId?: string,
  partitionKey?: PartitionKey
): Promise<chrome.cookies.CookieDetails | null> {
  try {
    const details: chrome.cookies.CookieDetails = { url, name };
    if (storeId) details.storeId = storeId;
    if (partitionKey) details.partitionKey = partitionKey;

    return await chrome.cookies.remove(details);
  } catch (error) {
    throw new CookieError(
      `Gagal menghapus cookie: ${error instanceof Error ? error.message : String(error)}`,
      "REMOVE_ERROR",
      error
    );
  }
}

export async function getCookieStores(): Promise<chrome.cookies.CookieStore[]> {
  try {
    return await chrome.cookies.getAllCookieStores();
  } catch (error) {
    throw new CookieError(
      `Gagal membaca cookie stores: ${error instanceof Error ? error.message : String(error)}`,
      "STORE_ERROR",
      error
    );
  }
}

function mapSameSite(
  sameSite: CookieRecord["sameSite"]
): `${chrome.cookies.SameSiteStatus}` {
  switch (sameSite) {
    case "no_restriction":
      return "no_restriction";
    case "lax":
      return "lax";
    case "strict":
      return "strict";
    case "unspecified":
      return "unspecified";
  }
}

export function cookieToRecord(cookie: chrome.cookies.Cookie): CookieRecord {
  return {
    name: cookie.name,
    value: cookie.value,
    domain: cookie.domain,
    hostOnly: cookie.hostOnly,
    path: cookie.path,
    secure: cookie.secure,
    httpOnly: cookie.httpOnly,
    sameSite: cookie.sameSite as CookieRecord["sameSite"],
    session: cookie.session,
    expirationDate: cookie.expirationDate,
    storeId: cookie.storeId,
    partitionKey: cookie.partitionKey,
  };
}

export function constructCookieURL(record: CookieRecord): string {
  const scheme = record.secure ? "https" : "http";
  const domain = record.domain.startsWith(".")
    ? record.domain.substring(1)
    : record.domain;
  const path = record.path;

  return `${scheme}://${domain}${path}`;
}

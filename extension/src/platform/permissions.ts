/**
 * Platform adapter for chrome.permissions API
 */

import { PermissionError } from "../core/errors";

export interface PermissionRequest {
  origins?: string[];
  permissions?: chrome.runtime.ManifestPermission[];
}

export async function requestPermissions(
  request: PermissionRequest
): Promise<boolean> {
  try {
    return await chrome.permissions.request(request);
  } catch (error) {
    throw new PermissionError(
      `Gagal meminta izin: ${error instanceof Error ? error.message : String(error)}`,
      error
    );
  }
}

export async function checkPermissions(
  request: PermissionRequest
): Promise<boolean> {
  try {
    return await chrome.permissions.contains(request);
  } catch (error) {
    throw new PermissionError(
      `Gagal memeriksa izin: ${error instanceof Error ? error.message : String(error)}`,
      error
    );
  }
}

export async function removePermissions(
  request: PermissionRequest
): Promise<boolean> {
  try {
    return await chrome.permissions.remove(request);
  } catch (error) {
    throw new PermissionError(
      `Gagal mencabut izin: ${error instanceof Error ? error.message : String(error)}`,
      error
    );
  }
}

export function buildOriginPermission(domain: string, secure: boolean): string {
  const scheme = secure ? "https" : "http";
  const cleanDomain = domain.startsWith(".") ? domain.substring(1) : domain;
  return `${scheme}://${cleanDomain}/*`;
}

export function buildOriginPermissions(domains: string[]): string[] {
  const origins = new Set<string>();

  for (const domain of domains) {
    // Request both http and https to cover all cookies
    origins.add(buildOriginPermission(domain, false));
    origins.add(buildOriginPermission(domain, true));
  }

  return Array.from(origins);
}

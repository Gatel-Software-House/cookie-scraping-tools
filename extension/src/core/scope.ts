/**
 * Domain scope logic — ensures cookies are correctly bounded to domains
 */

import { parse } from "tldts";

export interface DomainScope {
  hostname: string;
  registrableDomain: string | null;
  publicSuffix: string | null;
  isIP: boolean;
}

export function parseDomainScope(hostname: string): DomainScope {
  const result = parse(hostname);

  return {
    hostname: result.hostname ?? hostname,
    registrableDomain: result.domain,
    publicSuffix: result.publicSuffix,
    isIP: result.isIp ?? false,
  };
}

/**
 * Check if a cookie domain is within scope of a target hostname.
 * Cookie domain ".example.com" matches "sub.example.com" and "example.com".
 * Cookie domain "exact.example.com" matches only "exact.example.com".
 */
export function isDomainInScope(
  cookieDomain: string,
  targetHostname: string,
  hostOnly: boolean
): boolean {
  const normalizedTarget = targetHostname.toLowerCase();

  if (hostOnly) {
    // Host-only cookies match exact hostname only
    const normalizedCookie = cookieDomain.toLowerCase();
    return normalizedCookie === normalizedTarget;
  }

  // Domain cookies: the domain starts with a dot and matches any subdomain
  let normalizedCookie = cookieDomain.toLowerCase();
  if (normalizedCookie.startsWith(".")) {
    normalizedCookie = normalizedCookie.substring(1);
  }

  // Exact match
  if (normalizedCookie === normalizedTarget) return true;

  // Cookie domain must be a suffix of the target hostname
  if (normalizedTarget.endsWith("." + normalizedCookie)) return true;

  return false;
}

/**
 * Check if two domains share the same registrable domain using tldts.
 * This prevents example.com from matching evil-example.com.
 */
export function isSameRegistrableDomain(
  domain1: string,
  domain2: string
): boolean {
  const parsed1 = parse(domain1);
  const parsed2 = parse(domain2);

  if (!parsed1.domain || !parsed2.domain) {
    return false;
  }

  return parsed1.domain === parsed2.domain;
}

/**
 * Extract unique domains from a list of cookie records
 */
export function extractUniqueDomains(
  cookies: Array<{ domain: string }>
): string[] {
  const domains = new Set<string>();

  for (const cookie of cookies) {
    let domain = cookie.domain;
    if (domain.startsWith(".")) {
      domain = domain.substring(1);
    }
    domains.add(domain.toLowerCase());
  }

  return Array.from(domains).sort();
}

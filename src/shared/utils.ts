import type { ClusterGroup } from '../types/messages';

/**
 * Shared utility functions used across extension contexts.
 * Side-effect-free and dependency-free.
 */

// ---------------------------------------------------------------------------
// URL Helpers
// ---------------------------------------------------------------------------

/** Returns true if a URL should be indexed (skips chrome:// pages, etc.) */
export function isIndexableUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Builds a Scroll-to-Text-Fragment URL so Chrome highlights the exact passage.
 */
export function buildTextFragmentUrl(baseUrl: string, textSnippet: string): string {
  const clean = baseUrl.split('#')[0];
  const encoded = encodeURIComponent(textSnippet.trim().slice(0, 200));
  return `${clean}#:~:text=${encoded}`;
}

// ---------------------------------------------------------------------------
// Text Helpers
// ---------------------------------------------------------------------------

/** Truncates a string to `maxLen` characters, appending "..." if trimmed. */
export function truncate(str: string | undefined | null, maxLen = 120): string {
  if (!str || str.length <= maxLen) return str ?? '';
  return str.slice(0, maxLen).trimEnd() + '\u2026';
}

/** Extracts a short display hostname from a URL (e.g. "github.com"). */
export function hostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

// ---------------------------------------------------------------------------
// Async Helpers
// ---------------------------------------------------------------------------

/**
 * Retries an async factory function up to `maxAttempts` times with
 * exponential back-off (base 200 ms, doubles each attempt).
 */
export async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      await sleep(200 * 2 ** attempt);
    }
  }
  throw lastError;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// Cluster Helpers
// ---------------------------------------------------------------------------

/** Builds a stable signature so equivalent cluster results can be compared cheaply. */
export function clusterGroupsSignature(groups: ClusterGroup[]): string {
  return groups
    .map((group) => ({
      name: group.name,
      tabIds: [...group.tabIds].sort((a, b) => a - b),
    }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.tabIds[0]! - b.tabIds[0]!)
    .map((group) => `${group.name}:${group.tabIds.join(',')}`)
    .join('|');
}

// ---------------------------------------------------------------------------
// Chrome Storage Helpers
// ---------------------------------------------------------------------------

/** Typed wrapper around chrome.storage.local.get. */
export async function storageGet<T>(key: string, defaultValue: T): Promise<T> {
  const result = await chrome.storage.local.get(key);
  return (result[key] as T) ?? defaultValue;
}

/** Typed wrapper around chrome.storage.local.set. */
export async function storageSet(key: string, value: unknown): Promise<void> {
  await chrome.storage.local.set({ [key]: value });
}

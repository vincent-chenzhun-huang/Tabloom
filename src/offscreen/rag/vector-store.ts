/**
 * Orama database wrapper for hybrid semantic + keyword search
 * with IndexedDB persistence.
 */

import {
  create,
  insert,
  remove,
  search,
  save,
  load,
  type RawData,
  type AnyOrama,
} from '@orama/orama';
import { CONFIG } from '../../shared/constants';
import type { SearchHit, TextAnchor, Chunk } from '../../types/messages';

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

const SCHEMA = {
  tabId: 'number',
  url: 'string',
  title: 'string',
  text: 'string',
  chunkIndex: 'number',
  embedding: `vector[${CONFIG.EMBEDDING_DIM}]`,
} as const;

// ---------------------------------------------------------------------------
// Singleton
// ---------------------------------------------------------------------------

let _db: AnyOrama | null = null;

async function _createDb(): Promise<AnyOrama> {
  return create({ schema: SCHEMA, id: 'tabloom' });
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Initialises the Orama database, restoring from IndexedDB if available. */
export async function init(): Promise<void> {
  _db = await _createDb();
  const raw = await _idbLoad();

  if (raw) {
    await load(_db, raw as RawData);
  }
}

/** Checks whether a tab with the given URL is already indexed. */
export async function hasTab(tabId: number, url: string): Promise<boolean> {
  if (!_db) return false;

  const results = await search(_db, {
    term: '',
    where: { tabId: { eq: tabId } },
    limit: 1,
  });

  if (results.hits.length === 0) return false;

  // If the URL changed, the old data is stale — caller should re-index
  const doc = results.hits[0].document as unknown as { url: string };
  return doc.url === url;
}

/** Inserts chunks + embeddings for a single tab. */
export async function insertTabChunks(
  tabId: number,
  url: string,
  title: string,
  chunks: Chunk[],
  embeddings: number[][],
): Promise<void> {
  if (!_db) await init();
  await removeTab(tabId);

  for (let i = 0; i < chunks.length; i++) {
    await insert(_db!, {
      tabId,
      url,
      title,
      text: chunks[i].text,
      chunkIndex: chunks[i].index,
      embedding: embeddings[i],
    });
  }
}

/** Removes all chunks for a given tab. */
export async function removeTab(tabId: number): Promise<void> {
  if (!_db) return;

  const results = await search(_db, {
    term: '',
    where: { tabId: { eq: tabId } },
    limit: 1000,
  });

  for (const hit of results.hits) {
    await remove(_db, hit.id);
  }
}

/** Performs hybrid semantic + keyword search, deduplicated per tab. */
export async function hybridSearch(
  query: string,
  queryEmbedding: number[],
  limit = CONFIG.MAX_SEARCH_RESULTS,
): Promise<SearchHit[]> {
  if (!_db) return [];

  // Fetch more raw hits so we have enough after dedup
  const results = await search(_db, {
    term: query,
    vector: {
      value: queryEmbedding,
      property: 'embedding',
    },
    limit: limit * 5,
    similarity: 0.3,
  });

  // Group by tabId — keep best score, collect multiple snippets
  const byTab = new Map<number, SearchHit>();

  for (const hit of results.hits) {
    const doc = hit.document as unknown as {
      tabId: number;
      url: string;
      title: string;
      text: string;
      chunkIndex: number;
    };
    const existing = byTab.get(doc.tabId);
    const { snippet, anchor } = _buildSearchAnchor(doc.text, query, doc.chunkIndex);

    if (!existing) {
      byTab.set(doc.tabId, {
        tabId: doc.tabId,
        url: doc.url,
        title: doc.title,
        anchor,
        snippet,
        snippets: [snippet],
        score: hit.score,
      });
    } else {
      if (hit.score > existing.score) {
        existing.score = hit.score;
        existing.url = doc.url;
        existing.title = doc.title;
        existing.anchor = anchor;
        existing.snippet = snippet;
        existing.snippets = _promoteSnippet(existing.snippets ?? [existing.snippet], snippet);
      } else if (
        existing.snippets != null &&
        existing.snippets.length < 3 &&
        !existing.snippets.includes(snippet)
      ) {
        existing.snippets.push(snippet);
      }
    }
  }

  return Array.from(byTab.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

function _buildSearchAnchor(
  text: string,
  query: string,
  chunkIndex: number,
): { snippet: string; anchor: TextAnchor } {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return {
      snippet: '',
      anchor: {
        chunkIndex,
        startOffset: 0,
        endOffset: 0,
        exact: '',
      },
    };
  }

  const matchRange = _findBestMatchRange(normalized, query);
  const anchorRange = _expandAnchorRange(normalized, matchRange.start, matchRange.end);
  const snippetRange = _expandSnippetRange(normalized, anchorRange.start, anchorRange.end);
  const prefixStart = _findBoundaryBackward(
    normalized,
    Math.max(0, anchorRange.start - 40),
  );
  const suffixEnd = _findBoundaryForward(
    normalized,
    Math.min(normalized.length, anchorRange.end + 40),
  );
  const exact = normalized.slice(anchorRange.start, anchorRange.end).trim();

  return {
    snippet: _decorateSnippet(
      normalized.slice(snippetRange.start, snippetRange.end).trim(),
      snippetRange.start > 0,
      snippetRange.end < normalized.length,
    ),
    anchor: {
      chunkIndex,
      startOffset: anchorRange.start,
      endOffset: anchorRange.end,
      prefix: _optionalSlice(normalized, prefixStart, anchorRange.start),
      exact,
      suffix: _optionalSlice(normalized, anchorRange.end, suffixEnd),
    },
  };
}

function _findBestMatchRange(text: string, query: string): { start: number; end: number } {
  const normalizedQuery = query.replace(/\s+/g, ' ').trim();
  if (!normalizedQuery) {
    return { start: 0, end: Math.min(text.length, 80) };
  }

  const lowerText = text.toLowerCase();
  const lowerQuery = normalizedQuery.toLowerCase();
  const exactIndex = lowerText.indexOf(lowerQuery);
  if (exactIndex >= 0) {
    return { start: exactIndex, end: exactIndex + normalizedQuery.length };
  }

  const terms = _buildQueryTerms(lowerQuery);
  let best: { start: number; end: number; score: number } | null = null;
  let candidateCount = 0;

  for (const term of terms) {
    let fromIndex = 0;
    while (candidateCount < 50) {
      const index = lowerText.indexOf(term, fromIndex);
      if (index < 0) break;

      const start = index;
      const end = index + term.length;
      const score = _scoreCandidate(lowerText, terms, start, end);

      if (best == null || score > best.score) {
        best = { start, end, score };
      }

      candidateCount += 1;
      fromIndex = end;
    }
  }

  if (best != null) {
    return { start: best.start, end: best.end };
  }

  return { start: 0, end: Math.min(text.length, 80) };
}

function _buildQueryTerms(query: string): string[] {
  const parts = query
    .split(/\s+/)
    .map((part) => part.trim())
    .filter(Boolean);

  const unique = new Set<string>();
  for (const part of parts) {
    if (part.length >= 2 || parts.length === 1) {
      unique.add(part);
    }
  }

  return Array.from(unique);
}

function _scoreCandidate(
  lowerText: string,
  terms: string[],
  start: number,
  end: number,
): number {
  const window = lowerText.slice(
    Math.max(0, start - 80),
    Math.min(lowerText.length, end + 120),
  );

  return terms.reduce((score, term) => {
    if (!window.includes(term)) return score;
    return score + term.length * 10;
  }, 0);
}

function _expandAnchorRange(
  text: string,
  matchStart: number,
  matchEnd: number,
): { start: number; end: number } {
  const tentativeStart = Math.max(0, matchStart - 24);
  const tentativeEnd = Math.min(text.length, matchEnd + 72);
  let start = _findBoundaryBackward(text, tentativeStart);
  let end = _findBoundaryForward(text, tentativeEnd);

  if (end <= start) {
    start = matchStart;
    end = Math.max(matchEnd, matchStart + 1);
  }

  if (end - start > 120) {
    start = _findBoundaryBackward(text, Math.max(0, matchStart - 12));
    end = _findBoundaryForward(text, Math.min(text.length, matchEnd + 48));
  }

  if (end <= start) {
    start = matchStart;
    end = Math.min(text.length, Math.max(matchEnd, matchStart + 1));
  }

  return { start, end };
}

function _expandSnippetRange(
  text: string,
  anchorStart: number,
  anchorEnd: number,
): { start: number; end: number } {
  const start = _findBoundaryBackward(text, Math.max(0, anchorStart - 80));
  const end = _findBoundaryForward(text, Math.min(text.length, anchorEnd + 100));
  return { start, end };
}

function _findBoundaryBackward(text: string, index: number): number {
  for (let i = Math.min(index, text.length); i > 0; i--) {
    if (_isBoundary(text[i - 1]!)) {
      return i;
    }
  }
  return 0;
}

function _findBoundaryForward(text: string, index: number): number {
  for (let i = Math.max(0, index); i < text.length; i++) {
    if (_isBoundary(text[i]!)) {
      return i;
    }
  }
  return text.length;
}

function _isBoundary(char: string): boolean {
  return /[\s,.;:!?()[\]{}"'`，。；：！？（）【】]/.test(char);
}

function _optionalSlice(text: string, start: number, end: number): string | undefined {
  const value = text.slice(start, end).trim();
  return value || undefined;
}

function _decorateSnippet(snippet: string, hasLeadingGap: boolean, hasTrailingGap: boolean): string {
  return `${hasLeadingGap ? '\u2026' : ''}${snippet}${hasTrailingGap ? '\u2026' : ''}`;
}

function _promoteSnippet(snippets: string[], nextPrimary: string): string[] {
  return [nextPrimary, ...snippets.filter((snippet) => snippet !== nextPrimary)].slice(0, 3);
}

/** Removes all chunks whose tabId is NOT in the active set, then persists. */
export async function purgeExcept(activeTabIds: number[]): Promise<void> {
  if (!_db) return;

  const activeSet = new Set(activeTabIds);

  // Fetch all documents to find stale tabIds
  const results = await search(_db, { term: '', limit: 100_000 });
  const toRemove: string[] = [];

  for (const hit of results.hits) {
    const doc = hit.document as unknown as { tabId: number };
    if (!activeSet.has(doc.tabId)) {
      toRemove.push(hit.id);
    }
  }

  if (toRemove.length === 0) return;

  for (const id of toRemove) {
    await remove(_db, id);
  }

  console.log(`[VectorStore] Purged ${toRemove.length} stale chunks`);
  await snapshot();
}

/** Serialises the database to IndexedDB. */
export async function snapshot(): Promise<void> {
  if (!_db) return;
  const data = await save(_db);
  await _idbSave(data);
}

/** Restores the database from IndexedDB. */
export async function restore(): Promise<void> {
  const raw = await _idbLoad();
  if (raw) {
    _db = await _createDb();
    await load(_db, raw as RawData);
  }
}

// ---------------------------------------------------------------------------
// IndexedDB Helpers
// ---------------------------------------------------------------------------

function _openIDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(CONFIG.IDB_NAME, CONFIG.IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(CONFIG.IDB_STORE)) {
        db.createObjectStore(CONFIG.IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function _idbSave(data: unknown): Promise<void> {
  const db = await _openIDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CONFIG.IDB_STORE, 'readwrite');
    tx.objectStore(CONFIG.IDB_STORE).put(data, 'snapshot');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function _idbLoad(): Promise<unknown | null> {
  try {
    const db = await _openIDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(CONFIG.IDB_STORE, 'readonly');
      const req = tx.objectStore(CONFIG.IDB_STORE).get('snapshot');
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

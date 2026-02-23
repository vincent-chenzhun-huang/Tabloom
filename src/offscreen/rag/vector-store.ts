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
import type { SearchHit, Chunk } from '../../types/messages';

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
    };
    const existing = byTab.get(doc.tabId);
    const snippet = doc.text.slice(0, 200);

    if (!existing) {
      byTab.set(doc.tabId, {
        tabId: doc.tabId,
        url: doc.url,
        title: doc.title,
        snippet,
        snippets: [snippet],
        score: hit.score,
      });
    } else {
      // Keep the higher score, append snippet if distinct
      if (hit.score > existing.score) existing.score = hit.score;
      if (existing.snippets!.length < 3 && !existing.snippets!.includes(snippet)) {
        existing.snippets!.push(snippet);
      }
    }
  }

  return Array.from(byTab.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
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

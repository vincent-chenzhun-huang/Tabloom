/**
 * Shared constants used across all extension contexts.
 * Any change here propagates to: Service Worker, Offscreen Document,
 * Content Script, and Side Panel.
 */

// ---------------------------------------------------------------------------
// Message Types
// ---------------------------------------------------------------------------

export const MSG = {
  // Content Script → Service Worker
  CONTENT_EXTRACTED: 'CONTENT_EXTRACTED',

  // Service Worker → Offscreen Document
  PROCESS_TAB:     'PROCESS_TAB',
  REMOVE_TAB:      'REMOVE_TAB',
  CLUSTER_TABS:    'CLUSTER_TABS',
  SEARCH:          'SEARCH',
  CORRECT_CLUSTER: 'CORRECT_CLUSTER',
  PURGE_STALE_TABS: 'PURGE_STALE_TABS',
  CHECK_AI_STATUS: 'CHECK_AI_STATUS',

  // Offscreen Document → All listeners (broadcast)
  TAB_PROCESSED:   'TAB_PROCESSED',
  CLUSTER_RESULT:  'CLUSTER_RESULT',
  SEARCH_RESULT:   'SEARCH_RESULT',
  PROGRESS:        'PROGRESS',
  ERROR:           'ERROR',

  // Side Panel → Service Worker
  REQUEST_CLUSTERS: 'REQUEST_CLUSTERS',
  REQUEST_AI_STATUS: 'REQUEST_AI_STATUS',
  SEND_SEARCH:      'SEND_SEARCH',
  NAVIGATE_TO_TAB:  'NAVIGATE_TO_TAB',
  CORRECT_GROUP:    'CORRECT_GROUP',
} as const;

export type MsgType = (typeof MSG)[keyof typeof MSG];

// ---------------------------------------------------------------------------
// Tier-1 Global Category Labels
// ---------------------------------------------------------------------------

export const TIER1_CATEGORIES = [
  'Development',
  'Research',
  'Shopping',
  'Social Media',
  'News & Media',
  'Productivity',
  'Entertainment',
  'Finance',
  'Education',
  'Other',
] as const;

// ---------------------------------------------------------------------------
// Application Configuration
// ---------------------------------------------------------------------------

export const CONFIG = {
  EMBEDDING_MODEL:    'Xenova/all-MiniLM-L6-v2',
  EMBEDDING_DIM:      384,

  CHUNK_SIZE:         500,
  CHUNK_OVERLAP:      50,

  TIER2_THRESHOLD:    5,

  IDLE_TIMEOUT_MS:    5 * 60 * 1000,

  MAX_SEARCH_RESULTS: 5,

  OFFSCREEN_PATH:     'src/offscreen/index.html',

  IDB_NAME:           'tabloom-db',
  IDB_VERSION:        1,
  IDB_STORE:          'orama-snapshot',

  MAX_CORRECTIONS:    50,

  STORAGE_AUTO_CLUSTER: 'autoCluster',
} as const;

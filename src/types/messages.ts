/**
 * Shared domain types and discriminated-union message definitions
 * for all cross-context communication in Tabloom.
 */

import { MSG } from '../shared/constants';

// ---------------------------------------------------------------------------
// Domain Types
// ---------------------------------------------------------------------------

export interface TabDescriptor {
  id: number;
  title: string;
  url: string;
  windowId: number;
}

export interface TabRecord extends TabDescriptor {
  favIconUrl: string;
  processed: boolean;
  lastContentHash?: string;
}

export interface ClusterGroup {
  name: string;
  tabIds: number[];
}

export type AIAvailability = 'readily' | 'after-download' | 'no' | 'unknown';

export interface AIStatus {
  available: AIAvailability;
  model: 'languageModel';
}

export interface SearchHit {
  tabId: number;
  url: string;
  title: string;
  anchor: TextAnchor;
  /** Canonical best-matching snippet used for navigation and primary display. */
  snippet: string;
  /** Multiple matching passages from the same tab (up to 3). */
  snippets?: string[];
  score: number;
}

export interface TextAnchor {
  chunkIndex: number;
  startOffset: number;
  endOffset: number;
  prefix?: string;
  exact: string;
  suffix?: string;
}

export interface Chunk {
  text: string;
  index: number;
}

// ---------------------------------------------------------------------------
// Message Response Wrapper
// ---------------------------------------------------------------------------

export interface MessageResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

// ---------------------------------------------------------------------------
// Correction
// ---------------------------------------------------------------------------

export interface Correction {
  tabId: number;
  url?: string;
  title?: string;
  hostname?: string;
  newGroupName: string;
  ts?: number;
}

// ---------------------------------------------------------------------------
// Discriminated Union: ExtensionMessage
// ---------------------------------------------------------------------------

// Content Script → Service Worker
interface ContentExtractedMsg {
  type: typeof MSG.CONTENT_EXTRACTED;
  tabId?: number;
  content: string;
  contentHash: string;
  title: string;
  url: string;
}

// Service Worker → Offscreen Document
interface ProcessTabMsg {
  type: typeof MSG.PROCESS_TAB;
  target: 'offscreen';
  tabId: number;
  content: string;
  title: string;
  url: string;
}

interface RemoveTabMsg {
  type: typeof MSG.REMOVE_TAB;
  target: 'offscreen';
  tabId: number;
}

interface ClusterTabsMsg {
  type: typeof MSG.CLUSTER_TABS;
  target: 'offscreen';
  tabs: TabDescriptor[];
}

interface SearchMsg {
  type: typeof MSG.SEARCH;
  target: 'offscreen';
  query: string;
}

interface CorrectClusterMsg {
  type: typeof MSG.CORRECT_CLUSTER;
  target: 'offscreen';
  tabId: number;
  url?: string;
  title?: string;
  hostname?: string;
  newGroupName: string;
}

interface PurgeStaleTabsMsg {
  type: typeof MSG.PURGE_STALE_TABS;
  target: 'offscreen';
  activeTabIds: number[];
}

interface CheckAIStatusMsg {
  type: typeof MSG.CHECK_AI_STATUS;
  target: 'offscreen';
}

// Offscreen Document → All listeners (broadcast)
interface TabProcessedMsg {
  type: typeof MSG.TAB_PROCESSED;
  tabId: number;
}

interface ClusterResultMsg {
  type: typeof MSG.CLUSTER_RESULT;
  groups: ClusterGroup[];
  windowId?: number;
}

interface SearchResultMsg {
  type: typeof MSG.SEARCH_RESULT;
  hits: SearchHit[];
}

interface ProgressMsg {
  type: typeof MSG.PROGRESS;
  stage: string;
  done: number;
  total: number;
}

interface ErrorMsg {
  type: typeof MSG.ERROR;
  source: string;
  message: string;
}

// Side Panel → Service Worker
interface RequestClustersMsg {
  type: typeof MSG.REQUEST_CLUSTERS;
  windowId?: number;
}

interface RequestAIStatusMsg {
  type: typeof MSG.REQUEST_AI_STATUS;
}

interface SendSearchMsg {
  type: typeof MSG.SEND_SEARCH;
  query: string;
}

interface NavigateToTabMsg {
  type: typeof MSG.NAVIGATE_TO_TAB;
  tabId: number;
  url: string;
  anchor?: TextAnchor;
}

interface CorrectGroupMsg {
  type: typeof MSG.CORRECT_GROUP;
  tabId: number;
  newGroupName: string;
}

export type ExtensionMessage =
  | ContentExtractedMsg
  | ProcessTabMsg
  | RemoveTabMsg
  | ClusterTabsMsg
  | SearchMsg
  | CorrectClusterMsg
  | PurgeStaleTabsMsg
  | CheckAIStatusMsg
  | TabProcessedMsg
  | ClusterResultMsg
  | SearchResultMsg
  | ProgressMsg
  | ErrorMsg
  | RequestClustersMsg
  | RequestAIStatusMsg
  | SendSearchMsg
  | NavigateToTabMsg
  | CorrectGroupMsg;

// Re-export MSG type values as a union type
export type MsgType = (typeof MSG)[keyof typeof MSG];

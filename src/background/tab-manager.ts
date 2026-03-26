/**
 * TabManager — tracks live tab metadata and lifecycle events.
 * This module has NO knowledge of AI or messaging; it only manages state.
 */

import { isIndexableUrl } from '../shared/utils';
import type { TabRecord } from '../types/messages';

export interface TabUpdateResult {
  record: TabRecord;
  shouldRecluster: boolean;
}

export class TabManager {
  private _tabs = new Map<number, TabRecord>();

  // ---------------------------------------------------------------------------
  // Chrome Event Handlers (called by service-worker.ts)
  // ---------------------------------------------------------------------------

  /**
   * Called when a tab finishes loading or its URL/title changes.
   * Returns whether the tab changed in a way that affects clustering.
   */
  onTabUpdated(
    tabId: number,
    changeInfo: chrome.tabs.TabChangeInfo,
    tab: chrome.tabs.Tab,
  ): TabUpdateResult | null {
    if (changeInfo.status !== 'complete') return null;
    if (!isIndexableUrl(tab.url)) {
      this._tabs.delete(tabId);
      return null;
    }

    const previous = this._tabs.get(tabId);

    const record: TabRecord = {
      id: tabId,
      title: tab.title ?? '',
      url: tab.url ?? '',
      windowId: tab.windowId,
      favIconUrl: tab.favIconUrl ?? '',
      processed: previous?.processed === true && previous.url === (tab.url ?? ''),
      lastContentHash: previous?.url === (tab.url ?? '') ? previous.lastContentHash : undefined,
    };
    this._tabs.set(tabId, record);

    const shouldRecluster =
      !previous ||
      previous.title !== record.title ||
      previous.url !== record.url ||
      previous.windowId !== record.windowId;

    return { record, shouldRecluster };
  }

  /** Called when a tab is closed. Removes it from the local registry. */
  onTabRemoved(tabId: number): void {
    this._tabs.delete(tabId);
  }

  // ---------------------------------------------------------------------------
  // Accessors
  // ---------------------------------------------------------------------------

  /** Marks a tab as embedded/processed so we don't re-embed it. */
  markProcessed(tabId: number): void {
    const tab = this._tabs.get(tabId);
    if (tab) tab.processed = true;
  }

  /** Remembers the last extracted content hash for a tab so duplicate re-indexes can be skipped. */
  markContentIndexed(tabId: number, contentHash: string): void {
    const tab = this._tabs.get(tabId);
    if (tab) tab.lastContentHash = contentHash;
  }

  /**
   * Returns all currently-open indexable tabs, queried live from Chrome
   * to include tabs that were open before the extension installed.
   */
  async getAllTabs(): Promise<chrome.tabs.Tab[]> {
    const tabs = await chrome.tabs.query({});
    return tabs.filter((t) => isIndexableUrl(t.url));
  }

  /** Returns indexable tabs for a single Chrome window. */
  async getTabsForWindow(windowId: number): Promise<chrome.tabs.Tab[]> {
    const tabs = await chrome.tabs.query({ windowId });
    return tabs.filter((t) => isIndexableUrl(t.url));
  }

  /** Returns the lightweight metadata map (used for quick lookups). */
  get registry(): Map<number, TabRecord> {
    return this._tabs;
  }
}

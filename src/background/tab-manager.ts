/**
 * TabManager — tracks live tab metadata and lifecycle events.
 * This module has NO knowledge of AI or messaging; it only manages state.
 */

import { isIndexableUrl } from '../shared/utils';
import type { TabRecord } from '../types/messages';

export class TabManager {
  private _tabs = new Map<number, TabRecord>();

  // ---------------------------------------------------------------------------
  // Chrome Event Handlers (called by service-worker.ts)
  // ---------------------------------------------------------------------------

  /**
   * Called when a tab finishes loading or its URL/title changes.
   * Returns the updated tab record, or null if it shouldn't be indexed.
   */
  onTabUpdated(
    tabId: number,
    changeInfo: chrome.tabs.TabChangeInfo,
    tab: chrome.tabs.Tab,
  ): TabRecord | null {
    if (changeInfo.status !== 'complete') return null;
    if (!isIndexableUrl(tab.url)) return null;

    const record: TabRecord = {
      id: tabId,
      title: tab.title ?? '',
      url: tab.url ?? '',
      favIconUrl: tab.favIconUrl ?? '',
      processed: false,
    };
    this._tabs.set(tabId, record);
    return record;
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

  /**
   * Returns all currently-open indexable tabs, queried live from Chrome
   * to include tabs that were open before the extension installed.
   */
  async getAllTabs(): Promise<chrome.tabs.Tab[]> {
    const tabs = await chrome.tabs.query({});
    return tabs.filter((t) => isIndexableUrl(t.url));
  }

  /** Returns the lightweight metadata map (used for quick lookups). */
  get registry(): Map<number, TabRecord> {
    return this._tabs;
  }
}

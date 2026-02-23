/**
 * MessageRouter — single dispatch table for all runtime messages
 * arriving at the Service Worker.
 */

import { MSG, CONFIG } from '../shared/constants';
import { buildTextFragmentUrl, storageGet, storageSet } from '../shared/utils';
import type { TabManager } from './tab-manager';
import type { OffscreenManager } from './offscreen-manager';
import type { ExtensionMessage, MessageResponse, Correction, ClusterGroup } from '../types/messages';

export class MessageRouter {
  private _tabs: TabManager;
  private _offscreen: OffscreenManager;
  private _clusterInFlight = false;
  private _clusterPending = false;

  constructor(tabManager: TabManager, offscreenManager: OffscreenManager) {
    this._tabs = tabManager;
    this._offscreen = offscreenManager;
  }

  /**
   * Entry point: called from chrome.runtime.onMessage listener.
   * Always calls sendResponse to prevent "The message port closed" errors.
   */
  async route(
    message: ExtensionMessage,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response: MessageResponse) => void,
  ): Promise<void> {
    try {
      const result = await this._dispatch(message, sender);
      sendResponse({ ok: true, data: result ?? null });
    } catch (err) {
      console.error('[Router] Unhandled error for', message?.type, err);
      sendResponse({ ok: false, error: (err as Error).message });
    }
  }

  // ---------------------------------------------------------------------------
  // Private Dispatch
  // ---------------------------------------------------------------------------

  private async _dispatch(
    message: ExtensionMessage,
    sender: chrome.runtime.MessageSender,
  ): Promise<unknown> {
    switch (message.type) {
      case MSG.CONTENT_EXTRACTED:
        return this._onContentExtracted(message, sender);

      case MSG.REQUEST_CLUSTERS:
        return this._onRequestClusters();

      case MSG.SEND_SEARCH:
        return this._onSearch(message);

      case MSG.NAVIGATE_TO_TAB:
        return this._onNavigate(message);

      case MSG.CORRECT_GROUP:
        return this._onCorrectGroup(message);

      case MSG.TAB_PROCESSED:
        this._tabs.markProcessed(message.tabId);
        await this._scheduleAutoCluster();
        return null;

      case MSG.CLUSTER_RESULT:
        await this._applyTabGroups(message.groups);
        await this._purgeStaleTabs();
        // If another tab was processed while clustering, re-cluster now
        if (this._clusterPending) {
          this._clusterPending = false;
          this._clusterInFlight = false;
          await this._scheduleAutoCluster();
        } else {
          this._clusterInFlight = false;
        }
        return null;

      case MSG.PROGRESS:
      case MSG.SEARCH_RESULT:
      case MSG.ERROR:
        // Pass-through: side panel receives these via onMessage
        return null;

      default:
        return null;
    }
  }

  // ---------------------------------------------------------------------------
  // Handlers
  // ---------------------------------------------------------------------------

  private async _onContentExtracted(
    msg: Extract<ExtensionMessage, { type: typeof MSG.CONTENT_EXTRACTED }>,
    sender: chrome.runtime.MessageSender,
  ) {
    await this._offscreen.ensure();

    chrome.runtime.sendMessage({
      type: MSG.PROCESS_TAB,
      target: 'offscreen',
      tabId: msg.tabId ?? sender?.tab?.id,
      content: msg.content,
      title: msg.title,
      url: msg.url,
    }).catch(() => {});

    return { ack: true };
  }

  private async _onRequestClusters() {
    await this._offscreen.ensure();
    const tabs = await this._tabs.getAllTabs();

    chrome.runtime.sendMessage({
      type: MSG.CLUSTER_TABS,
      target: 'offscreen',
      tabs: tabs.map((t) => ({ id: t.id!, title: t.title!, url: t.url! })),
    }).catch(() => {});

    return { ack: true, tabCount: tabs.length };
  }

  private async _onSearch(
    msg: Extract<ExtensionMessage, { type: typeof MSG.SEND_SEARCH }>,
  ) {
    await this._offscreen.ensure();

    chrome.runtime.sendMessage({
      type: MSG.SEARCH,
      target: 'offscreen',
      query: msg.query,
    }).catch(() => {});

    return { ack: true };
  }

  private async _onNavigate(
    msg: Extract<ExtensionMessage, { type: typeof MSG.NAVIGATE_TO_TAB }>,
  ) {
    const navigateUrl = msg.textFragment
      ? buildTextFragmentUrl(msg.url, msg.textFragment)
      : msg.url;

    await chrome.tabs.update(msg.tabId, { active: true });

    if (msg.textFragment) {
      await chrome.tabs.update(msg.tabId, { url: navigateUrl });
    }

    const tab = await chrome.tabs.get(msg.tabId);
    await chrome.windows.update(tab.windowId, { focused: true });

    return { ack: true };
  }

  // ---------------------------------------------------------------------------
  // Chrome Tab Groups
  // ---------------------------------------------------------------------------

  private static readonly GROUP_COLORS: chrome.tabGroups.ColorEnum[] = [
    'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange', 'grey',
  ];

  /**
   * Creates real Chrome tab groups from clustering results.
   * Groups tabs per-window since chrome.tabs.group() requires same-window tabs.
   * chrome.tabs.group() automatically moves tabs out of their old groups.
   *
   * NOTE: Chrome 145 has a bug where tabGroups.update() correctly updates
   * internal state (verified via tabGroups.query()) but never triggers a
   * tab-strip repaint.  Group titles/colours only become visible after the
   * user manually clicks on a group header.  No programmatic workaround
   * has been found — see https://crbug.com for tracking.
   */
  private async _applyTabGroups(groups: ClusterGroup[]): Promise<void> {
    const allTabIds = groups.flatMap((g) => g.tabIds);
    if (allTabIds.length === 0) return;

    // Build tabId → windowId lookup, only for tabs in normal windows.
    // Filter by window type manually — the windowTypes query param is
    // unreliable in some Chrome versions.
    const allTabs = await chrome.tabs.query({});
    const normalWindowIds = new Set(
      (await chrome.windows.getAll())
        .filter((w) => w.type === 'normal')
        .map((w) => w.id),
    );
    const windowOf = new Map<number, number>();
    for (const tab of allTabs) {
      if (tab.id != null && normalWindowIds.has(tab.windowId)) {
        windowOf.set(tab.id, tab.windowId);
      }
    }

    for (let i = 0; i < groups.length; i++) {
      const { name, tabIds } = groups[i];
      if (tabIds.length === 0) continue;

      // Partition tab IDs by window
      const byWindow = new Map<number, number[]>();
      for (const tabId of tabIds) {
        const wid = windowOf.get(tabId);
        if (wid == null) continue;
        if (!byWindow.has(wid)) byWindow.set(wid, []);
        byWindow.get(wid)!.push(tabId);
      }

      for (const [, windowTabIds] of byWindow) {
        try {
          const groupId = await chrome.tabs.group({ tabIds: windowTabIds });
          const color = MessageRouter.GROUP_COLORS[i % MessageRouter.GROUP_COLORS.length];

          // NOTE: Chrome 145 bug — title/color are set in internal state
          // but don't trigger a tab-strip repaint.  Clicking a group
          // header manually will reveal the correct values.
          await chrome.tabGroups.update(groupId, { title: name, color });

          console.log('[Router] Grouped', JSON.stringify(name), '→', color, 'tabs:', windowTabIds);
        } catch (err) {
          console.error('[Router] Tab group error:', err);
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Auto-Cluster
  // ---------------------------------------------------------------------------

  /**
   * Triggers clustering immediately when auto-cluster is enabled.
   * Guards against concurrent requests — if one is in-flight, sets a
   * pending flag so CLUSTER_RESULT handler re-clusters afterwards.
   * No setTimeout is used (unreliable in MV3 service workers).
   */
  private async _scheduleAutoCluster(): Promise<void> {
    const enabled = await storageGet<boolean>(CONFIG.STORAGE_AUTO_CLUSTER, false);
    if (!enabled) return;

    if (this._clusterInFlight) {
      this._clusterPending = true;
      return;
    }

    this._clusterInFlight = true;

    await this._offscreen.ensure();
    const tabs = await this._tabs.getAllTabs();
    if (tabs.length === 0) {
      this._clusterInFlight = false;
      return;
    }

    chrome.runtime.sendMessage({
      type: MSG.CLUSTER_TABS,
      target: 'offscreen',
      tabs: tabs.map((t) => ({ id: t.id!, title: t.title!, url: t.url! })),
    }).catch(() => {});
  }

  /**
   * Tells the offscreen document to remove vector-store entries for
   * tabs that are no longer open in the browser.
   */
  private async _purgeStaleTabs(): Promise<void> {
    const tabs = await this._tabs.getAllTabs();
    const activeTabIds = tabs.map((t) => t.id!);

    chrome.runtime.sendMessage({
      type: MSG.PURGE_STALE_TABS,
      target: 'offscreen',
      activeTabIds,
    }).catch(() => {});
  }

  private async _onCorrectGroup(
    msg: Extract<ExtensionMessage, { type: typeof MSG.CORRECT_GROUP }>,
  ) {
    const corrections = await storageGet<Correction[]>('corrections', []);
    corrections.push({ tabId: msg.tabId, newGroupName: msg.newGroupName, ts: Date.now() });
    await storageSet('corrections', corrections.slice(-CONFIG.MAX_CORRECTIONS));

    await this._offscreen.ensure();
    chrome.runtime.sendMessage({
      type: MSG.CORRECT_CLUSTER,
      target: 'offscreen',
      tabId: msg.tabId,
      newGroupName: msg.newGroupName,
    }).catch(() => {});

    return { ack: true };
  }
}

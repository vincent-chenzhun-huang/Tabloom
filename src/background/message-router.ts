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
        return null;

      case MSG.CLUSTER_RESULT:
        this._applyTabGroups(message.groups).catch((err) =>
          console.error('[Router] Failed to apply tab groups:', err),
        );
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
   * Creates (or updates) real Chrome tab groups from clustering results.
   * Ungroups tabs first to avoid stale groups, then creates fresh ones.
   */
  private async _applyTabGroups(groups: ClusterGroup[]): Promise<void> {
    // Ungroup all tabs that will be re-grouped
    const allTabIds = groups.flatMap((g) => g.tabIds);
    if (allTabIds.length === 0) return;

    // Ungroup existing grouped tabs (ignore errors for tabs that aren't grouped)
    await Promise.all(
      allTabIds.map((id) => chrome.tabs.ungroup(id).catch(() => {})),
    );

    for (let i = 0; i < groups.length; i++) {
      const { name, tabIds } = groups[i];
      if (tabIds.length === 0) continue;

      try {
        const groupId = await chrome.tabs.group({ tabIds });
        await chrome.tabGroups.update(groupId, {
          title: name,
          color: MessageRouter.GROUP_COLORS[i % MessageRouter.GROUP_COLORS.length],
          collapsed: tabIds.length > 6,
        });
      } catch {
        // Tab may have been closed between clustering and grouping — skip
      }
    }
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

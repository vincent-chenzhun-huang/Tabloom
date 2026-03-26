/**
 * MessageRouter — single dispatch table for all runtime messages
 * arriving at the Service Worker.
 */

import { MSG, CONFIG } from '../shared/constants';
import {
  buildTextFragmentUrl,
  clusterGroupsSignature,
  correctionIdentity,
  hostname,
  storageGet,
  storageSet,
} from '../shared/utils';
import type { TabManager } from './tab-manager';
import type { OffscreenManager } from './offscreen-manager';
import type {
  AIStatus,
  ExtensionMessage,
  MessageResponse,
  Correction,
  ClusterGroup,
} from '../types/messages';

export class MessageRouter {
  private _tabs: TabManager;
  private _offscreen: OffscreenManager;
  private _clusterInFlight = false;
  private _clusterPendingWindowIds = new Set<number>();
  private _lastAppliedGroupSignatureByWindow = new Map<number, string>();

  constructor(tabManager: TabManager, offscreenManager: OffscreenManager) {
    this._tabs = tabManager;
    this._offscreen = offscreenManager;
  }

  /**
   * Called by the service worker when an indexable tab finishes loading
   * so auto-clustering does not depend on content extraction succeeding.
   */
  async onIndexableTabUpdated(windowId: number): Promise<void> {
    await this._scheduleAutoCluster(windowId);
  }

  /** Called by the service worker after a tab closes to update that window's grouping state. */
  async onTabRemoved(windowId: number, isWindowClosing: boolean): Promise<void> {
    await this._ungroupSingletonChromeGroups(windowId);

    if (isWindowClosing) {
      this._clusterPendingWindowIds.delete(windowId);
      this._lastAppliedGroupSignatureByWindow.delete(windowId);
      return;
    }

    await this._scheduleAutoCluster(windowId);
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
        return this._onRequestClusters(message, sender);

      case MSG.REQUEST_AI_STATUS:
        return this._onRequestAIStatus();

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
        if (message.windowId != null) {
          const nextSignature = clusterGroupsSignature(message.groups);
          const previous = this._lastAppliedGroupSignatureByWindow.get(message.windowId);
          if (previous !== nextSignature) {
            await this._applyTabGroups(message.groups);
            this._lastAppliedGroupSignatureByWindow.set(message.windowId, nextSignature);
          }
        }
        await this._purgeStaleTabs();
        this._clusterInFlight = false;

        const nextPendingWindowId = this._clusterPendingWindowIds.values().next().value as
          | number
          | undefined;
        if (nextPendingWindowId != null) {
          this._clusterPendingWindowIds.delete(nextPendingWindowId);
          await this._scheduleAutoCluster(nextPendingWindowId);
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
    const tabId = msg.tabId ?? sender?.tab?.id;
    if (tabId == null) {
      return { ack: true, skipped: 'missing-tab-id' };
    }

    const currentUrl = this._tabs.registry.get(tabId)?.url ?? sender?.tab?.url;
    if (currentUrl && currentUrl !== msg.url) {
      return { ack: true, skipped: 'stale-tab-url' };
    }

    const currentHash = this._tabs.registry.get(tabId)?.lastContentHash;
    if (currentUrl === msg.url && currentHash === msg.contentHash) {
      return { ack: true, skipped: 'unchanged-content' };
    }

    await this._offscreen.ensure();
    this._tabs.markContentIndexed(tabId, msg.contentHash);

    chrome.runtime.sendMessage({
      type: MSG.PROCESS_TAB,
      target: 'offscreen',
      tabId,
      content: msg.content,
      title: msg.title,
      url: msg.url,
    }).catch(() => {});

    return { ack: true };
  }

  private async _onRequestClusters(
    msg: Extract<ExtensionMessage, { type: typeof MSG.REQUEST_CLUSTERS }>,
    sender: chrome.runtime.MessageSender,
  ) {
    await this._offscreen.ensure();
    const windowId = msg.windowId ?? sender.tab?.windowId;
    const tabs = windowId != null
      ? await this._tabs.getTabsForWindow(windowId)
      : await this._tabs.getAllTabs();

    chrome.runtime.sendMessage({
      type: MSG.CLUSTER_TABS,
      target: 'offscreen',
      tabs: tabs.map((t) => ({
        id: t.id!,
        title: t.title!,
        url: t.url!,
        windowId: t.windowId,
      })),
    }).catch(() => {});

    return { ack: true, tabCount: tabs.length, windowId: windowId ?? null };
  }

  private async _onRequestAIStatus(): Promise<AIStatus> {
    await this._offscreen.ensure();

    const response = await chrome.runtime.sendMessage({
      type: MSG.CHECK_AI_STATUS,
      target: 'offscreen',
    }) as MessageResponse<AIStatus>;

    if (!response.ok || !response.data) {
      throw new Error(response.error ?? 'Failed to determine AI model status');
    }

    return response.data;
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
    const navigateUrl = msg.anchor
      ? buildTextFragmentUrl(msg.url, msg.anchor)
      : msg.url;

    await chrome.tabs.update(msg.tabId, { active: true });

    if (msg.anchor) {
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

  private static _colorForGroupName(name: string): chrome.tabGroups.ColorEnum {
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
      hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
    }
    return MessageRouter.GROUP_COLORS[hash % MessageRouter.GROUP_COLORS.length];
  }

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

    const targetWindowId = groups
      .flatMap((group) => group.tabIds)
      .map((tabId) => windowOf.get(tabId))
      .find((windowId): windowId is number => windowId != null);

    let orderedGroups = groups;
    if (targetWindowId != null) {
      orderedGroups = await this._sortGroupsForWindow(targetWindowId, groups);
    }

    for (const { name, tabIds } of orderedGroups) {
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
          const color = MessageRouter._colorForGroupName(name);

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

  /**
   * Preserves the visible group order in a window by anchoring existing group
   * names to their current leftmost tab, and placing brand-new groups near
   * the leftmost tab that will belong to them after regrouping.
   */
  private async _sortGroupsForWindow(
    windowId: number,
    groups: ClusterGroup[],
  ): Promise<ClusterGroup[]> {
    const tabs = (await chrome.tabs.query({ windowId }))
      .filter((tab) => tab.id != null)
      .sort((a, b) => a.index - b.index);

    const groupTitleById = new Map<number, string>();
    for (const group of await chrome.tabGroups.query({ windowId })) {
      groupTitleById.set(group.id, group.title ?? '');
    }

    const currentIndexByTabId = new Map<number, number>();
    const currentAnchorByGroupName = new Map<string, number>();

    for (const tab of tabs) {
      currentIndexByTabId.set(tab.id!, tab.index);

      if (tab.groupId == null || tab.groupId < 0) continue;
      const name = groupTitleById.get(tab.groupId);
      if (!name || currentAnchorByGroupName.has(name)) continue;
      currentAnchorByGroupName.set(name, tab.index);
    }

    return [...groups].sort((a, b) => {
      const aAnchor = currentAnchorByGroupName.get(a.name)
        ?? Math.min(...a.tabIds.map((tabId) => currentIndexByTabId.get(tabId) ?? Number.MAX_SAFE_INTEGER));
      const bAnchor = currentAnchorByGroupName.get(b.name)
        ?? Math.min(...b.tabIds.map((tabId) => currentIndexByTabId.get(tabId) ?? Number.MAX_SAFE_INTEGER));

      return aAnchor - bAnchor || a.name.localeCompare(b.name);
    });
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
  private async _scheduleAutoCluster(windowId: number): Promise<void> {
    const enabled = await storageGet<boolean>(CONFIG.STORAGE_AUTO_CLUSTER, false);
    if (!enabled) return;

    if (this._clusterInFlight) {
      this._clusterPendingWindowIds.add(windowId);
      return;
    }

    this._clusterInFlight = true;

    await this._offscreen.ensure();
    const tabs = await this._tabs.getTabsForWindow(windowId);
    if (tabs.length === 0) {
      this._clusterInFlight = false;
      return;
    }

    chrome.runtime.sendMessage({
      type: MSG.CLUSTER_TABS,
      target: 'offscreen',
      tabs: tabs.map((t) => ({
        id: t.id!,
        title: t.title!,
        url: t.url!,
        windowId: t.windowId,
      })),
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

  /** Chrome prompts on close for 1-tab groups, so flatten them proactively. */
  private async _ungroupSingletonChromeGroups(windowId?: number): Promise<void> {
    const tabs = windowId != null
      ? await chrome.tabs.query({ windowId })
      : await chrome.tabs.query({});
    const byGroup = new Map<number, number[]>();

    for (const tab of tabs) {
      if (tab.id == null || tab.groupId == null || tab.groupId < 0) continue;

      if (!byGroup.has(tab.groupId)) byGroup.set(tab.groupId, []);
      byGroup.get(tab.groupId)!.push(tab.id);
    }

    const singletonTabIds = Array.from(byGroup.values())
      .filter((tabIds) => tabIds.length === 1)
      .flat();

    if (singletonTabIds.length === 0) return;

    await chrome.tabs.ungroup(singletonTabIds);
  }

  private async _onCorrectGroup(
    msg: Extract<ExtensionMessage, { type: typeof MSG.CORRECT_GROUP }>,
  ) {
    const registryTab = this._tabs.registry.get(msg.tabId);
    const liveTab = registryTab ?? await chrome.tabs.get(msg.tabId).catch(() => null);
    const url = liveTab?.url;
    const title = liveTab?.title ?? '';

    const corrections = await storageGet<Correction[]>('corrections', []);
    const nextCorrection: Correction = {
      tabId: msg.tabId,
      url,
      title,
      hostname: url ? hostname(url) : undefined,
      newGroupName: msg.newGroupName,
      ts: Date.now(),
    };
    const nextIdentity = correctionIdentity(nextCorrection);
    const dedupedCorrections = corrections.filter(
      (candidate) => correctionIdentity(candidate) !== nextIdentity,
    );
    dedupedCorrections.push(nextCorrection);
    await storageSet(
      'corrections',
      dedupedCorrections.slice(-CONFIG.MAX_CORRECTIONS),
    );

    await this._offscreen.ensure();
    chrome.runtime.sendMessage({
      type: MSG.CORRECT_CLUSTER,
      target: 'offscreen',
      tabId: msg.tabId,
      url,
      title,
      hostname: url ? hostname(url) : undefined,
      newGroupName: msg.newGroupName,
    }).catch(() => {});

    return { ack: true };
  }
}

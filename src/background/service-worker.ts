/**
 * Service Worker — the lightweight orchestrator.
 *
 * NO AI model execution happens here. Heavy work lives in the Offscreen Document.
 */

import { TabManager } from './tab-manager';
import { OffscreenManager } from './offscreen-manager';
import { MessageRouter } from './message-router';
import { MSG } from '../shared/constants';
import { isIndexableUrl } from '../shared/utils';
import type { ExtensionMessage } from '../types/messages';

// ---------------------------------------------------------------------------
// Singleton instances
// ---------------------------------------------------------------------------
const tabManager = new TabManager();
const offscreenManager = new OffscreenManager();
const messageRouter = new MessageRouter(tabManager, offscreenManager);

// ---------------------------------------------------------------------------
// Tab Lifecycle Events
// ---------------------------------------------------------------------------

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  const update = tabManager.onTabUpdated(tabId, changeInfo, tab);
  if (!update) return;

  if (update.shouldRecluster) {
    void messageRouter.onIndexableTabUpdated(tab.windowId);
  }
});

chrome.tabs.onRemoved.addListener((tabId, removeInfo) => {
  tabManager.onTabRemoved(tabId);
  void messageRouter.onTabRemoved(removeInfo.windowId, removeInfo.isWindowClosing);

  offscreenManager
    .ensure()
    .then(() =>
      chrome.runtime.sendMessage({
        type: MSG.REMOVE_TAB,
        target: 'offscreen',
        tabId,
      }),
    )
    .catch(() => {});
});

// ---------------------------------------------------------------------------
// Message Bus
// ---------------------------------------------------------------------------

chrome.runtime.onMessage.addListener(
  (message: ExtensionMessage, sender, sendResponse) => {
    if ((message as ExtensionMessage & { target?: string }).target === 'offscreen')
      return false;

    messageRouter.route(message, sender, sendResponse);
    return true;
  },
);

// ---------------------------------------------------------------------------
// Action Button → Open Side Panel
// ---------------------------------------------------------------------------

chrome.action.onClicked.addListener(async (tab) => {
  try {
    await chrome.sidePanel.open({ tabId: tab.id! });
  } catch (err) {
    console.error('[SW] Failed to open side panel:', err);
  }
});

// ---------------------------------------------------------------------------
// Installation — process tabs already open in the browser
// ---------------------------------------------------------------------------

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  console.log(`[SW] onInstalled — reason: ${reason}`);

  const tabs = await chrome.tabs.query({});
  const indexable = tabs.filter((t) => isIndexableUrl(t.url));

  if (indexable.length === 0) return;

  console.log(`[SW] Injecting content script into ${indexable.length} existing tabs`);

  for (const tab of indexable) {
    tabManager.onTabUpdated(tab.id!, { status: 'complete' }, tab);
    chrome.scripting
      .executeScript({
        target: { tabId: tab.id! },
        files: [chrome.runtime.getManifest().content_scripts![0].js![0]],
      })
      .catch(() => {});
  }
});

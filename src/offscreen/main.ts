/**
 * Offscreen document message dispatcher.
 * Routes incoming messages to AI and RAG modules and orchestrates
 * the full embed pipeline.
 */

import { MSG, CONFIG } from '../shared/constants';
import { embed, embedBatch } from './ai/embedder';
import { cluster, addCorrection } from './ai/clusterer';
import { summarise } from './ai/summarizer';
import { chunkText } from './rag/chunker';
import * as vectorStore from './rag/vector-store';
import type { AIStatus, ExtensionMessage, TabDescriptor } from '../types/messages';

// Initialise the vector store on load
vectorStore.init().catch((err) => {
  console.error('[Offscreen] Failed to initialise vector store:', err);
});

// ---------------------------------------------------------------------------
// Message Listener
// ---------------------------------------------------------------------------

chrome.runtime.onMessage.addListener(
  (message: ExtensionMessage & { target?: string }, _sender, sendResponse) => {
    if (message.target !== 'offscreen') return false;

    handleMessage(message)
      .then((data) => sendResponse({ ok: true, data: data ?? null }))
      .catch((err) => {
        console.error('[Offscreen] Handler error:', err);
        broadcastError(message.type, (err as Error).message);
        sendResponse({ ok: false, error: (err as Error).message });
      });

    return true; // Keep port open for async response
  },
);

// ---------------------------------------------------------------------------
// Handler Dispatch
// ---------------------------------------------------------------------------

async function handleMessage(message: ExtensionMessage): Promise<unknown> {
  switch (message.type) {
    case MSG.PROCESS_TAB:
      await processTab(
        message.tabId,
        message.url,
        message.title,
        message.content,
      );
      return null;

    case MSG.REMOVE_TAB:
      await vectorStore.removeTab(message.tabId);
      await vectorStore.snapshot();
      return null;

    case MSG.PURGE_STALE_TABS:
      await vectorStore.purgeExcept(message.activeTabIds);
      return null;

    case MSG.CLUSTER_TABS:
      await clusterTabs(message.tabs);
      return null;

    case MSG.SEARCH:
      await searchQuery(message.query);
      return null;

    case MSG.CORRECT_CLUSTER:
      addCorrection({
        tabId: message.tabId,
        newGroupName: message.newGroupName,
      });
      return null;

    case MSG.CHECK_AI_STATUS:
      return await getAIStatus();
  }
}

// ---------------------------------------------------------------------------
// Pipeline Orchestration
// ---------------------------------------------------------------------------

async function processTab(
  tabId: number,
  url: string,
  title: string,
  content: string,
): Promise<void> {
  // Skip if this tab+url is already indexed
  if (await vectorStore.hasTab(tabId, url)) return;

  // Summarise long documents before chunking (PRD §4)
  let text = content;
  if (text.length > CONFIG.CHUNK_SIZE * 20) {
    broadcastProgress('Summarising', 0, 1);
    text = await summarise(text);
  }

  // 1. Chunk
  broadcastProgress('Chunking', 0, 1);
  const chunks = chunkText(text);

  if (chunks.length === 0) return;

  // 2. Embed
  const embeddings = await embedBatch(
    chunks.map((c) => c.text),
    (done, total) => broadcastProgress('Embedding', done, total),
  );

  // 3. Store
  broadcastProgress('Storing', 0, 1);
  await vectorStore.insertTabChunks(tabId, url, title, chunks, embeddings);

  // 4. Persist
  await vectorStore.snapshot();

  // 5. Broadcast completion
  chrome.runtime.sendMessage({
    type: MSG.TAB_PROCESSED,
    tabId,
  }).catch(() => {});
}

async function clusterTabs(tabs: TabDescriptor[]): Promise<void> {
  broadcastProgress('Clustering', 0, tabs.length);
  const windowId = tabs[0]?.windowId;
  const tabsByWindow = new Map<number, TabDescriptor[]>();
  for (const tab of tabs) {
    if (!tabsByWindow.has(tab.windowId)) tabsByWindow.set(tab.windowId, []);
    tabsByWindow.get(tab.windowId)!.push(tab);
  }

  const groups = (
    await Promise.all(
      Array.from(tabsByWindow.values()).map(async (windowTabs) => await cluster(windowTabs)),
    )
  ).flat();

  chrome.runtime.sendMessage({
    type: MSG.CLUSTER_RESULT,
    groups,
    windowId,
  }).catch(() => {});
}

async function searchQuery(query: string): Promise<void> {
  broadcastProgress('Searching', 0, 1);

  const queryEmbedding = await embed(query);
  const hits = await vectorStore.hybridSearch(query, queryEmbedding);

  chrome.runtime.sendMessage({
    type: MSG.SEARCH_RESULT,
    hits,
  }).catch(() => {});
}

async function getAIStatus(): Promise<AIStatus> {
  try {
    if (!window.ai?.languageModel) {
      return { available: 'unknown', model: 'languageModel' };
    }

    const caps = await window.ai.languageModel.capabilities();
    return {
      available: caps.available ?? 'unknown',
      model: 'languageModel',
    };
  } catch {
    return { available: 'unknown', model: 'languageModel' };
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function broadcastProgress(stage: string, done: number, total: number): void {
  chrome.runtime.sendMessage({
    type: MSG.PROGRESS,
    stage,
    done,
    total,
  }).catch(() => {});
}

function broadcastError(source: string, message: string): void {
  chrome.runtime.sendMessage({
    type: MSG.ERROR,
    source,
    message,
  }).catch(() => {});
}

// Signal that the offscreen document is fully loaded and ready
chrome.runtime.sendMessage({ type: '__OFFSCREEN_READY__' }).catch(() => {});

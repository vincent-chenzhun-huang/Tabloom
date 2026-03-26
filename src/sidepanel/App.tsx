/**
 * Root component. Manages cluster groups, search results, progress state.
 * Switches between cluster view and search results mode.
 */

import { useState, useCallback, useEffect, useRef } from 'react';
import { MSG, CONFIG } from '../shared/constants';
import { clusterGroupsSignature } from '../shared/utils';
import { useExtensionMessages } from './hooks/useExtensionMessages';
import { SearchBar } from './components/SearchBar';
import { ClusterView } from './components/ClusterView';
import { SearchResults } from './components/SearchResults';
import { ProgressBar } from './components/ProgressBar';
import type {
  AIStatus,
  ClusterGroup,
  SearchHit,
  TabRecord,
  ExtensionMessage,
} from '../types/messages';

/** Queries Chrome for all open tabs and builds a lookup map. */
async function fetchTabsMap(): Promise<Map<number, TabRecord>> {
  const tabs = await chrome.tabs.query({});
  const map = new Map<number, TabRecord>();
  for (const t of tabs) {
    if (t.id != null) {
      map.set(t.id, {
        id: t.id,
        title: t.title ?? '',
        url: t.url ?? '',
        windowId: t.windowId,
        favIconUrl: t.favIconUrl ?? '',
        processed: false,
      });
    }
  }
  return map;
}

export function App() {
  const [groups, setGroups] = useState<ClusterGroup[]>([]);
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [tabsMap, setTabsMap] = useState<Map<number, TabRecord>>(new Map());
  const [currentWindowId, setCurrentWindowId] = useState<number | null>(null);
  const [isSearchMode, setIsSearchMode] = useState(false);
  const [progress, setProgress] = useState<{
    stage: string;
    done: number;
    total: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [autoCluster, setAutoCluster] = useState(false);
  const [aiStatus, setAiStatus] = useState<AIStatus | null>(null);
  const [isCheckingAI, setIsCheckingAI] = useState(false);
  const lastGroupSignatureRef = useRef('');

  const openAIDocs = useCallback(() => {
    void chrome.tabs.create({ url: 'https://developer.chrome.com/docs/extensions/ai/prompt-api' });
  }, []);

  const refreshAIStatus = useCallback(async () => {
    setIsCheckingAI(true);
    try {
      const response = await chrome.runtime.sendMessage({
        type: MSG.REQUEST_AI_STATUS,
      });

      if (response.ok && response.data) {
        setAiStatus(response.data as AIStatus);
      } else {
        setAiStatus({ available: 'unknown', model: 'languageModel' });
      }
    } catch {
      setAiStatus({ available: 'unknown', model: 'languageModel' });
    } finally {
      setIsCheckingAI(false);
    }
  }, []);

  // Restore toggle state and fetch tab metadata on mount
  useEffect(() => {
    fetchTabsMap().then(setTabsMap);
    chrome.windows.getCurrent().then((window) => setCurrentWindowId(window.id ?? null));
    chrome.storage.local.get(CONFIG.STORAGE_AUTO_CLUSTER).then((result) => {
      setAutoCluster(result[CONFIG.STORAGE_AUTO_CLUSTER] === true);
    });
    void refreshAIStatus();
  }, [refreshAIStatus]);

  const handleMessage = useCallback((message: ExtensionMessage) => {
    switch (message.type) {
      case MSG.CLUSTER_RESULT:
        if (message.windowId != null && currentWindowId != null && message.windowId !== currentWindowId) {
          break;
        }
        {
          const nextSignature = clusterGroupsSignature(message.groups);
          if (lastGroupSignatureRef.current !== nextSignature) {
            lastGroupSignatureRef.current = nextSignature;
            setGroups(message.groups);
          }
        }
        setProgress(null);
        setError(null);
        fetchTabsMap().then(setTabsMap);
        break;
      case MSG.SEARCH_RESULT:
        setSearchHits(message.hits);
        setIsSearchMode(true);
        setProgress(null);
        setError(null);
        break;
      case MSG.PROGRESS:
        setError(null);
        setProgress({
          stage: message.stage,
          done: message.done,
          total: message.total,
        });
        break;
      case MSG.TAB_PROCESSED:
        fetchTabsMap().then(setTabsMap);
        break;
      case MSG.ERROR:
        setProgress(null);
        setError(message.message);
        break;
    }
  }, [currentWindowId]);

  const { send } = useExtensionMessages(handleMessage);

  const handleSearch = useCallback(
    (query: string) => {
      setIsSearchMode(true);
      setSearchHits([]);
      send({ type: MSG.SEND_SEARCH, query });
    },
    [send],
  );

  const handleClearSearch = useCallback(() => {
    setIsSearchMode(false);
    setSearchHits([]);
  }, []);

  const handleRequestClusters = useCallback(() => {
    send({ type: MSG.REQUEST_CLUSTERS, windowId: currentWindowId ?? undefined });
  }, [currentWindowId, send]);

  const handleToggleAutoCluster = useCallback(async () => {
    const next = !autoCluster;
    setAutoCluster(next);
    await chrome.storage.local.set({ [CONFIG.STORAGE_AUTO_CLUSTER]: next });
    // Immediately trigger clustering when toggling ON
    if (next) {
      send({ type: MSG.REQUEST_CLUSTERS, windowId: currentWindowId ?? undefined });
    }
  }, [autoCluster, currentWindowId, send]);

  const handleNavigate = useCallback(
    (tabId: number, url: string, textFragment?: string) => {
      send({ type: MSG.NAVIGATE_TO_TAB, tabId, url, textFragment });
    },
    [send],
  );

  const handleCorrectGroup = useCallback(
    (tabId: number, newGroupName: string) => {
      send({ type: MSG.CORRECT_GROUP, tabId, newGroupName });
    },
    [send],
  );

  const aiWarningContent = (() => {
    if (!aiStatus || aiStatus.available === 'readily') return null;

    if (aiStatus.available === 'after-download') {
      return {
        title: 'Gemini Nano is supported but not ready yet',
        body:
          'Chrome still needs to download the built-in model. Official guidance says model download starts when an extension uses the Prompt API after user interaction, so keep Chrome open, use an unmetered network, and try clustering again.',
      };
    }

    return {
      title: 'Chrome built-in AI is not available on this device',
      body:
        'For extensions, the official checks are Chrome version support, desktop OS support, enough free storage and RAM, and the built-in model status in Chrome. The localhost-only flags are not the normal setup path for users.',
    };
  })();

  return (
    <div className="app-shell">
      <div className="app-bg-orb app-bg-orb-a" />
      <div className="app-bg-orb app-bg-orb-b" />

      <SearchBar onSearch={handleSearch} onClear={handleClearSearch} />

      {aiWarningContent && (
        <div className="panel warning-card">
          <div className="warning-icon">AI</div>
          <div className="warning-body">
            <div className="warning-title">{aiWarningContent.title}</div>
            <div className="warning-text">{aiWarningContent.body}</div>
            <div className="warning-hint">
              Check the Chrome Extensions Prompt API docs, confirm Chrome is up to
              date, then inspect `chrome://on-device-internals` for model status.
            </div>
            <div className="warning-actions">
              <button className="secondary-button" onClick={openAIDocs}>
                Open setup docs
              </button>
              <button
                className="ghost-button"
                onClick={refreshAIStatus}
                disabled={isCheckingAI}
              >
                {isCheckingAI ? 'Checking...' : 'Re-check'}
              </button>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="panel error-card">
          <span className="error-copy">{error}</span>
          <button className="icon-button" onClick={() => setError(null)}>
            ×
          </button>
        </div>
      )}

      {progress && <ProgressBar stage={progress.stage} done={progress.done} total={progress.total} />}

      {!isSearchMode && (
        <>
          <div className="panel controls-panel">
            <label className="toggle-row">
              <button
                type="button"
                className={`toggle-switch ${autoCluster ? 'is-on' : ''}`}
                onClick={handleToggleAutoCluster}
                aria-pressed={autoCluster}
              >
                <span className="toggle-knob" />
              </button>
              <span>
                <span className="toggle-label">Auto-cluster</span>
                <span className="toggle-copy">
                  Re-run grouping when open tabs materially change.
                </span>
              </span>
            </label>

            <button className="primary-button" onClick={handleRequestClusters}>
              Cluster now
            </button>
          </div>

          <section className="panel content-panel">
            <div className="section-header">
              <div>
                <div className="section-title">Clusters</div>
                <div className="section-copy">
                  Drag a tab into a different cluster to teach future grouping.
                </div>
              </div>
              <div className="section-badge">{groups.length} groups</div>
            </div>

            <ClusterView
              groups={groups}
              tabsMap={tabsMap}
              onNavigate={handleNavigate}
              onCorrectGroup={handleCorrectGroup}
            />
          </section>
        </>
      )}

      {isSearchMode && (
        <section className="panel content-panel">
          <div className="section-header">
            <div>
              <div className="section-title">Search results</div>
              <div className="section-copy">
                Ranked passages from your currently indexed tabs.
              </div>
            </div>
            <div className="section-badge">{searchHits.length} hits</div>
          </div>
          <SearchResults hits={searchHits} onNavigate={handleNavigate} />
        </section>
      )}
    </div>
  );
}

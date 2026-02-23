/**
 * Root component. Manages cluster groups, search results, progress state.
 * Switches between cluster view and search results mode.
 */

import { useState, useCallback, useEffect } from 'react';
import { MSG, CONFIG } from '../shared/constants';
import { useExtensionMessages } from './hooks/useExtensionMessages';
import { SearchBar } from './components/SearchBar';
import { ClusterView } from './components/ClusterView';
import { SearchResults } from './components/SearchResults';
import { ProgressBar } from './components/ProgressBar';
import type {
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
  const [isSearchMode, setIsSearchMode] = useState(false);
  const [progress, setProgress] = useState<{
    stage: string;
    done: number;
    total: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [autoCluster, setAutoCluster] = useState(false);

  // Restore toggle state and fetch tab metadata on mount
  useEffect(() => {
    fetchTabsMap().then(setTabsMap);
    chrome.storage.local.get(CONFIG.STORAGE_AUTO_CLUSTER).then((result) => {
      setAutoCluster(result[CONFIG.STORAGE_AUTO_CLUSTER] === true);
    });
  }, []);

  const handleMessage = useCallback((message: ExtensionMessage) => {
    switch (message.type) {
      case MSG.CLUSTER_RESULT:
        setGroups(message.groups);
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
  }, []);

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
    send({ type: MSG.REQUEST_CLUSTERS });
  }, [send]);

  const handleToggleAutoCluster = useCallback(async () => {
    const next = !autoCluster;
    setAutoCluster(next);
    await chrome.storage.local.set({ [CONFIG.STORAGE_AUTO_CLUSTER]: next });
    // Immediately trigger clustering when toggling ON
    if (next) {
      send({ type: MSG.REQUEST_CLUSTERS });
    }
  }, [autoCluster, send]);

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

  return (
    <div style={{ padding: 12 }}>
      <h1 style={{ fontSize: 18, marginBottom: 12 }}>Tabloom</h1>

      <SearchBar onSearch={handleSearch} onClear={handleClearSearch} />

      {error && (
        <div
          style={{
            padding: '8px 12px',
            marginBottom: 12,
            background: '#fdecea',
            border: '1px solid #f5c6cb',
            borderRadius: 6,
            color: '#721c24',
            fontSize: 12,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <span style={{ flex: 1 }}>{error}</span>
          <button
            onClick={() => setError(null)}
            style={{
              background: 'none',
              border: 'none',
              color: '#721c24',
              cursor: 'pointer',
              fontSize: 14,
              padding: 0,
              lineHeight: 1,
            }}
          >
            ×
          </button>
        </div>
      )}

      {progress && (
        <ProgressBar
          stage={progress.stage}
          done={progress.done}
          total={progress.total}
        />
      )}

      {!isSearchMode && (
        <>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              marginBottom: 12,
            }}
          >
            {/* Auto-cluster toggle */}
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                cursor: 'pointer',
                fontSize: 13,
                flex: 1,
              }}
            >
              <div
                onClick={handleToggleAutoCluster}
                style={{
                  width: 36,
                  height: 20,
                  borderRadius: 10,
                  background: autoCluster ? '#4a90d9' : '#ccc',
                  position: 'relative',
                  transition: 'background 0.2s',
                  flexShrink: 0,
                  cursor: 'pointer',
                }}
              >
                <div
                  style={{
                    width: 16,
                    height: 16,
                    borderRadius: '50%',
                    background: '#fff',
                    position: 'absolute',
                    top: 2,
                    left: autoCluster ? 18 : 2,
                    transition: 'left 0.2s',
                    boxShadow: '0 1px 2px rgba(0,0,0,0.2)',
                  }}
                />
              </div>
              <span onClick={handleToggleAutoCluster}>Auto-cluster</span>
            </label>

            {/* Manual re-cluster button */}
            <button
              onClick={handleRequestClusters}
              style={{
                padding: '6px 12px',
                border: '1px solid #ddd',
                borderRadius: 6,
                background: '#fff',
                cursor: 'pointer',
                fontSize: 12,
                whiteSpace: 'nowrap',
              }}
            >
              Cluster Now
            </button>
          </div>

          <ClusterView
            groups={groups}
            tabsMap={tabsMap}
            onNavigate={handleNavigate}
            onCorrectGroup={handleCorrectGroup}
          />
        </>
      )}

      {isSearchMode && (
        <SearchResults hits={searchHits} onNavigate={handleNavigate} />
      )}
    </div>
  );
}

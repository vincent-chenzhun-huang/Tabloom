/**
 * Root component. Manages cluster groups, search results, progress state.
 * Switches between cluster view and search results mode.
 */

import { useState, useCallback, useEffect } from 'react';
import { MSG } from '../shared/constants';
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

  // Fetch tab metadata on mount and keep it reasonably fresh
  useEffect(() => {
    fetchTabsMap().then(setTabsMap);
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
          <button
            onClick={handleRequestClusters}
            style={{
              width: '100%',
              padding: '8px 12px',
              marginBottom: 12,
              border: '1px solid #ddd',
              borderRadius: 6,
              background: '#fff',
              cursor: 'pointer',
              fontSize: 13,
            }}
          >
            Cluster My Tabs
          </button>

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

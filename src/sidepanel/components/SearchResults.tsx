/**
 * Renders deduplicated search hits (one per tab) with highlighted
 * matching snippets explaining relevance.
 */

import { truncate, hostname } from '../../shared/utils';
import type { SearchHit, TextAnchor } from '../../types/messages';

interface SearchResultsProps {
  hits: SearchHit[];
  onNavigate: (tabId: number, url: string, anchor?: TextAnchor) => void;
}

export function SearchResults({ hits, onNavigate }: SearchResultsProps) {
  if (hits.length === 0) {
    return (
      <div className="empty-state">
        No results found. Try a different query.
      </div>
    );
  }

  return (
    <div className="search-results">
      {hits.map((hit) => {
        const passages = hit.snippets ?? [hit.snippet];

        return (
          <div
            key={hit.tabId}
            onClick={() => onNavigate(hit.tabId, hit.url, hit.anchor)}
            className="search-result-card"
          >
            <div className="search-result-title">{truncate(hit.title, 60)}</div>
            <div className="search-result-host">{hostname(hit.url)}</div>

            {passages.map((snippet, j) => (
              <div key={j} className="search-snippet">
                {truncate(snippet, 150)}
              </div>
            ))}

            <div className="search-score">
              Score: {hit.score.toFixed(3)}
            </div>
          </div>
        );
      })}
    </div>
  );
}

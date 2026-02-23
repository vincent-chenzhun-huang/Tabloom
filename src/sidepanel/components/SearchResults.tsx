/**
 * Renders deduplicated search hits (one per tab) with highlighted
 * matching snippets explaining relevance.
 */

import { truncate, hostname } from '../../shared/utils';
import type { SearchHit } from '../../types/messages';

interface SearchResultsProps {
  hits: SearchHit[];
  onNavigate: (tabId: number, url: string, textFragment?: string) => void;
}

export function SearchResults({ hits, onNavigate }: SearchResultsProps) {
  if (hits.length === 0) {
    return (
      <div style={{ color: '#888', fontSize: 13, textAlign: 'center', padding: 20 }}>
        No results found. Try a different query.
      </div>
    );
  }

  return (
    <div>
      {hits.map((hit) => {
        const passages = hit.snippets ?? [hit.snippet];

        return (
          <div
            key={hit.tabId}
            onClick={() => onNavigate(hit.tabId, hit.url, passages[0])}
            style={{
              padding: '8px 10px',
              marginBottom: 6,
              border: '1px solid #eee',
              borderRadius: 6,
              cursor: 'pointer',
              background: '#fff',
            }}
          >
            <div
              style={{
                fontSize: 13,
                fontWeight: 600,
                marginBottom: 2,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {truncate(hit.title, 60)}
            </div>
            <div style={{ fontSize: 11, color: '#888', marginBottom: 4 }}>
              {hostname(hit.url)}
            </div>

            {passages.map((snippet, j) => (
              <div
                key={j}
                style={{
                  fontSize: 12,
                  color: '#555',
                  lineHeight: 1.4,
                  padding: '4px 6px',
                  marginBottom: 3,
                  background: '#f8f8f8',
                  borderLeft: '3px solid #4a90d9',
                  borderRadius: 2,
                }}
              >
                {truncate(snippet, 150)}
              </div>
            ))}

            <div style={{ fontSize: 10, color: '#aaa', marginTop: 4 }}>
              Score: {hit.score.toFixed(3)}
            </div>
          </div>
        );
      })}
    </div>
  );
}

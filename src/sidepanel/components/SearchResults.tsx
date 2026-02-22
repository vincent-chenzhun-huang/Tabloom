/**
 * Renders top-K search hits with snippets.
 * Click navigates with text fragment.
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
      {hits.map((hit, i) => (
        <div
          key={`${hit.tabId}-${i}`}
          onClick={() => onNavigate(hit.tabId, hit.url, hit.snippet)}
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
          <div style={{ fontSize: 12, color: '#555', lineHeight: 1.4 }}>
            {truncate(hit.snippet, 150)}
          </div>
          <div style={{ fontSize: 10, color: '#aaa', marginTop: 4 }}>
            Score: {hit.score.toFixed(3)}
          </div>
        </div>
      ))}
    </div>
  );
}

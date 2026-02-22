/**
 * Controlled text input for semantic search queries.
 * Sends search on submit.
 */

import { useState, type FormEvent } from 'react';

interface SearchBarProps {
  onSearch: (query: string) => void;
  onClear: () => void;
}

export function SearchBar({ onSearch, onClear }: SearchBarProps) {
  const [query, setQuery] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed) {
      onSearch(trimmed);
    }
  };

  const handleClear = () => {
    setQuery('');
    onClear();
  };

  return (
    <form onSubmit={handleSubmit} style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search your tabs..."
        style={{
          flex: 1,
          padding: '6px 10px',
          border: '1px solid #ddd',
          borderRadius: 6,
          fontSize: 13,
          outline: 'none',
        }}
      />
      <button
        type="submit"
        style={{
          padding: '6px 12px',
          border: '1px solid #ddd',
          borderRadius: 6,
          background: '#fff',
          cursor: 'pointer',
          fontSize: 13,
        }}
      >
        Search
      </button>
      {query && (
        <button
          type="button"
          onClick={handleClear}
          style={{
            padding: '6px 8px',
            border: '1px solid #ddd',
            borderRadius: 6,
            background: '#fff',
            cursor: 'pointer',
            fontSize: 13,
          }}
        >
          Clear
        </button>
      )}
    </form>
  );
}

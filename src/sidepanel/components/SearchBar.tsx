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
    <form onSubmit={handleSubmit} className="panel searchbar">
      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search your tabs..."
        className="searchbar-input"
      />
      <button type="submit" className="primary-button">
        Search
      </button>
      {query && (
        <button type="button" onClick={handleClear} className="ghost-button">
          Clear
        </button>
      )}
    </form>
  );
}

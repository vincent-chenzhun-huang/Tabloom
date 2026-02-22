/**
 * Single tab display: favicon, title, hostname. HTML5 draggable.
 */

import { hostname, truncate } from '../../shared/utils';

interface TabCardProps {
  tabId: number;
  title: string;
  url: string;
  favIconUrl?: string;
  onNavigate: (tabId: number, url: string) => void;
}

export function TabCard({ tabId, title, url, favIconUrl, onNavigate }: TabCardProps) {
  const handleDragStart = (e: React.DragEvent) => {
    e.dataTransfer.setData('text/plain', String(tabId));
    e.dataTransfer.effectAllowed = 'move';
  };

  return (
    <div
      draggable
      onDragStart={handleDragStart}
      onClick={() => onNavigate(tabId, url)}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '6px 8px',
        borderRadius: 4,
        cursor: 'pointer',
        background: '#fff',
        border: '1px solid #eee',
        marginBottom: 4,
      }}
      title={url}
    >
      {favIconUrl && (
        <img
          src={favIconUrl}
          alt=""
          width={16}
          height={16}
          style={{ flexShrink: 0 }}
          onError={(e) => {
            (e.target as HTMLImageElement).style.display = 'none';
          }}
        />
      )}
      <div style={{ minWidth: 0, flex: 1 }}>
        <div
          style={{
            fontSize: 13,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {truncate(title, 60)}
        </div>
        <div style={{ fontSize: 11, color: '#888' }}>{hostname(url)}</div>
      </div>
    </div>
  );
}

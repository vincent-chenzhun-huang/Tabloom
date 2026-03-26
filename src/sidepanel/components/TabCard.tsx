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
      className="tab-card"
      title={url}
    >
      {favIconUrl && (
        <img
          src={favIconUrl}
          alt=""
          width={16}
          height={16}
          className="tab-card-icon"
          onError={(e) => {
            (e.target as HTMLImageElement).style.display = 'none';
          }}
        />
      )}
      <div className="tab-card-content">
        <div className="tab-card-title">{truncate(title, 60)}</div>
        <div className="tab-card-host">{hostname(url)}</div>
      </div>
    </div>
  );
}

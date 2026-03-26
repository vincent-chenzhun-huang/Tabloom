/**
 * Renders tab clusters as collapsible groups with drag-and-drop
 * for corrections. Drop zones highlight on hover.
 */

import { useState, useCallback, type DragEvent } from 'react';
import { TabCard } from './TabCard';
import type { ClusterGroup, TabRecord } from '../../types/messages';

interface ClusterViewProps {
  groups: ClusterGroup[];
  tabsMap: Map<number, TabRecord>;
  onNavigate: (tabId: number, url: string) => void;
  onCorrectGroup: (tabId: number, newGroupName: string) => void;
}

export function ClusterView({ groups, tabsMap, onNavigate, onCorrectGroup }: ClusterViewProps) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [dragOverGroup, setDragOverGroup] = useState<string | null>(null);
  const [movedTab, setMovedTab] = useState<{ tabId: number; groupName: string } | null>(null);

  if (groups.length === 0) {
    return (
      <div className="empty-state">
        Turn on Auto-cluster to organize your open tabs automatically.
      </div>
    );
  }

  const toggleCollapse = (name: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const handleDragOver = (e: DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDragEnter = (groupName: string) => (e: DragEvent) => {
    e.preventDefault();
    setDragOverGroup(groupName);
  };

  const handleDragLeave = (groupName: string) => (e: DragEvent) => {
    // Only clear if leaving the group container itself (not a child)
    const related = e.relatedTarget as Node | null;
    if (related && (e.currentTarget as Node).contains(related)) return;
    if (dragOverGroup === groupName) setDragOverGroup(null);
  };

  const handleDrop = (groupName: string) => (e: DragEvent) => {
    e.preventDefault();
    setDragOverGroup(null);
    const tabId = Number(e.dataTransfer.getData('text/plain'));
    if (!isNaN(tabId)) {
      onCorrectGroup(tabId, groupName);
      // Brief visual confirmation
      setMovedTab({ tabId, groupName });
      setTimeout(() => setMovedTab(null), 1500);
    }
  };

  return (
    <div className="cluster-list">
      {groups.map((group) => {
        const isDropTarget = dragOverGroup === group.name;
        const justReceived = movedTab?.groupName === group.name;

        return (
          <div
            key={group.name}
            onDragOver={handleDragOver}
            onDragEnter={handleDragEnter(group.name)}
            onDragLeave={handleDragLeave(group.name)}
            onDrop={handleDrop(group.name)}
            className={`cluster-group ${isDropTarget ? 'is-drop-target' : ''}`}
          >
            <div
              onClick={() => toggleCollapse(group.name)}
              className={`cluster-header ${justReceived ? 'is-highlighted' : ''}`}
            >
              <span className="cluster-chevron">
                {collapsed.has(group.name) ? '\u25B6' : '\u25BC'}
              </span>
              <span className="cluster-title">{group.name}</span>
              <span className="cluster-count">
                {group.tabIds.length}
              </span>
            </div>

            {!collapsed.has(group.name) && (
              <div className="cluster-body">
                {group.tabIds.map((tabId) => {
                  const tab = tabsMap.get(tabId);
                  return (
                    <TabCard
                      key={tabId}
                      tabId={tabId}
                      title={tab?.title ?? `Tab ${tabId}`}
                      url={tab?.url ?? ''}
                      favIconUrl={tab?.favIconUrl}
                      onNavigate={onNavigate}
                    />
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

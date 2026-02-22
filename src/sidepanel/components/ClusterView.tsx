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
      <div style={{ color: '#888', fontSize: 13, textAlign: 'center', padding: 20 }}>
        Click "Cluster My Tabs" to organise your open tabs.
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
    <div>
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
            style={{
              marginBottom: 8,
              borderRadius: 8,
              border: isDropTarget ? '2px dashed #4a90d9' : '2px solid transparent',
              background: isDropTarget ? '#e8f0fe' : 'transparent',
              transition: 'all 150ms ease',
            }}
          >
            <div
              onClick={() => toggleCollapse(group.name)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '6px 8px',
                background: justReceived ? '#d4edda' : '#f0f0f0',
                borderRadius: 6,
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: 13,
                userSelect: 'none',
                transition: 'background 300ms ease',
              }}
            >
              <span style={{ fontSize: 10 }}>
                {collapsed.has(group.name) ? '\u25B6' : '\u25BC'}
              </span>
              <span style={{ flex: 1 }}>{group.name}</span>
              <span style={{ fontSize: 11, color: '#888', fontWeight: 400 }}>
                {group.tabIds.length}
              </span>
            </div>

            {!collapsed.has(group.name) && (
              <div style={{ paddingLeft: 12, paddingTop: 4 }}>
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

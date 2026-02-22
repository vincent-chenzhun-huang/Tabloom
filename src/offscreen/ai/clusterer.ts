/**
 * Clusterer — two-tier tab clustering using Chrome's built-in
 * Gemini Nano via the window.ai.languageModel API.
 *
 * Falls back to URL-domain grouping when window.ai is unavailable.
 */

import { CONFIG, TIER1_CATEGORIES } from '../../shared/constants';
import { storageGet } from '../../shared/utils';
import type { TabDescriptor, ClusterGroup, Correction } from '../../types/messages';

// ---------------------------------------------------------------------------
// JSON Schema enforced via responseConstraint
// ---------------------------------------------------------------------------

const CLUSTER_SCHEMA = {
  type: 'object',
  properties: {
    groups: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          tabIds: { type: 'array', items: { type: 'number' } },
        },
        required: ['name', 'tabIds'],
        additionalProperties: false,
      },
    },
  },
  required: ['groups'],
  additionalProperties: false,
} as const;

// ---------------------------------------------------------------------------
// User Correction Store
// ---------------------------------------------------------------------------

let _corrections: Correction[] = [];

/** Called by the offscreen message handler to apply user drag-and-drop corrections. */
export function addCorrection({ tabId, newGroupName }: Correction): void {
  _corrections = _corrections.filter((c) => c.tabId !== tabId);
  _corrections.push({ tabId, newGroupName });
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Clusters an array of tab descriptors into named groups. */
export async function cluster(tabs: TabDescriptor[]): Promise<ClusterGroup[]> {
  if (!tabs.length) return [];

  const available = await _checkAvailability();

  if (available === 'no') {
    console.warn('[Clusterer] window.ai unavailable — using domain fallback');
    return _domainFallback(tabs);
  }

  try {
    return await _clusterWithAI(tabs);
  } catch (err) {
    console.error('[Clusterer] AI clustering failed, falling back:', err);
    return _domainFallback(tabs);
  }
}

// ---------------------------------------------------------------------------
// AI Clustering
// ---------------------------------------------------------------------------

async function _checkAvailability(): Promise<string> {
  try {
    const caps = await window.ai.languageModel.capabilities();
    return caps.available;
  } catch {
    return 'no';
  }
}

async function _clusterWithAI(tabs: TabDescriptor[]): Promise<ClusterGroup[]> {
  const storedCorrections = await storageGet<Correction[]>('corrections', []);
  const allCorrections = [...storedCorrections, ..._corrections];

  const tier1Groups = await _tier1Cluster(tabs, allCorrections);

  const finalGroups: ClusterGroup[] = [];
  for (const group of tier1Groups) {
    if (group.tabIds.length > CONFIG.TIER2_THRESHOLD) {
      const subTabs = tabs.filter((t) => group.tabIds.includes(t.id));
      const subGroups = await _tier2Cluster(group.name, subTabs);
      finalGroups.push(...subGroups);
    } else {
      finalGroups.push(group);
    }
  }

  return finalGroups;
}

async function _tier1Cluster(
  tabs: TabDescriptor[],
  corrections: Correction[],
): Promise<ClusterGroup[]> {
  const fewShotExamples = _buildFewShotExamples(corrections, tabs);

  const systemPrompt = [
    'You are a browser tab organizer. Categorise each tab into exactly one category.',
    `Available categories: ${TIER1_CATEGORIES.join(', ')}.`,
    'Use the tabId numbers exactly as given. Every tab must appear in exactly one group.',
    fewShotExamples
      ? `\nUser correction examples (respect these):\n${fewShotExamples}`
      : '',
  ].join('\n');

  const userPrompt = _buildTabList(tabs);
  return await _promptModel(systemPrompt, userPrompt);
}

async function _tier2Cluster(
  parentCategory: string,
  tabs: TabDescriptor[],
): Promise<ClusterGroup[]> {
  const systemPrompt = [
    `You are a browser tab organizer. The following tabs all belong to the "${parentCategory}" category.`,
    'Create specific sub-groups based on topic, project, or domain similarity.',
    'Generate between 2 and 5 sub-groups. Use the tabId numbers exactly as given.',
    'Every tab must appear in exactly one sub-group.',
  ].join('\n');

  const userPrompt = _buildTabList(tabs);
  const subGroups = await _promptModel(systemPrompt, userPrompt);

  return subGroups.map((g) => ({ ...g, name: `${parentCategory} \u203A ${g.name}` }));
}

async function _promptModel(
  systemPrompt: string,
  userPrompt: string,
): Promise<ClusterGroup[]> {
  const session = await window.ai.languageModel.create({ systemPrompt });
  try {
    const raw = await session.prompt(userPrompt, {
      responseConstraint: CLUSTER_SCHEMA,
    });
    const parsed = JSON.parse(raw) as { groups?: ClusterGroup[] };
    return parsed.groups ?? [];
  } finally {
    session.destroy();
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function _buildTabList(tabs: TabDescriptor[]): string {
  return (
    'Tabs to organise:\n' +
    tabs.map((t) => `- id:${t.id}  title:"${t.title}"  url:${t.url}`).join('\n')
  );
}

function _buildFewShotExamples(
  corrections: Correction[],
  tabs: TabDescriptor[],
): string {
  if (!corrections.length) return '';
  return corrections
    .slice(-10)
    .map(({ tabId, newGroupName }) => {
      const tab = tabs.find((t) => t.id === tabId);
      return tab
        ? `  - "${tab.title}" (${tab.url}) \u2192 group: "${newGroupName}"`
        : `  - tabId:${tabId} \u2192 group: "${newGroupName}"`;
    })
    .join('\n');
}

// ---------------------------------------------------------------------------
// Domain Fallback
// ---------------------------------------------------------------------------

function _domainFallback(tabs: TabDescriptor[]): ClusterGroup[] {
  const byDomain = new Map<string, number[]>();

  for (const tab of tabs) {
    try {
      const host = new URL(tab.url).hostname.replace(/^www\./, '');
      const key = host || 'Other';
      if (!byDomain.has(key)) byDomain.set(key, []);
      byDomain.get(key)!.push(tab.id);
    } catch {
      const other = byDomain.get('Other') ?? [];
      other.push(tab.id);
      byDomain.set('Other', other);
    }
  }

  return Array.from(byDomain.entries()).map(([name, tabIds]) => ({ name, tabIds }));
}

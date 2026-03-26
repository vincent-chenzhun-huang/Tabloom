/**
 * Content Script — extracts searchable text from the current page.
 * Uses Readability for article-like pages, with a visible-text fallback
 * for search results, dashboards, and other app-style layouts.
 */

import { Readability } from '@mozilla/readability';
import { MSG } from '../shared/constants';

const EXTRACTION_RETRY_DELAYS_MS = [0, 1200, 3500];
const MUTATION_WINDOW_MS = 8_000;
const MUTATION_DEBOUNCE_MS = 900;
const MAX_EXTRACTION_ATTEMPTS = 6;
const MIN_READABILITY_TEXT = 280;
const MIN_VISIBLE_TEXT = 120;
const MAX_EXTRACTED_CHARS = 60_000;
const ROOT_SELECTORS = [
  '#search',
  '#rcnt',
  '#center_col',
  '#res',
  'main',
  '[role="main"]',
  'article',
  '#content',
  '#main',
] as const;
const NOISE_SELECTOR = 'nav,header,footer,aside,[aria-hidden="true"],[hidden]';

let lastSentHash = '';
let extractionAttempts = 0;
let mutationTimer: number | null = null;

// Guard against double execution
if (!window.__tabloom_extracted) {
  window.__tabloom_extracted = true;
  startExtractionLoop();
}

function startExtractionLoop(): void {
  for (const delayMs of EXTRACTION_RETRY_DELAYS_MS) {
    _scheduleExtraction(delayMs);
  }

  if (document.readyState !== 'complete') {
    window.addEventListener('load', () => _scheduleExtraction(250), { once: true });
  }

  window.addEventListener('popstate', () => _scheduleExtraction(250));
  window.addEventListener('hashchange', () => _scheduleExtraction(250));
  _observeMutations();
}

function _scheduleExtraction(delayMs: number): void {
  if (extractionAttempts >= MAX_EXTRACTION_ATTEMPTS) return;

  window.setTimeout(() => {
    if (extractionAttempts >= MAX_EXTRACTION_ATTEMPTS) return;
    extractionAttempts += 1;
    extractAndSend();
  }, delayMs);
}

function extractAndSend(): void {
  try {
    const extraction = _extractBestContent();
    if (!extraction) return;

    const contentHash = _hashString(extraction.content);
    if (contentHash === lastSentHash) return;
    lastSentHash = contentHash;

    chrome.runtime.sendMessage({
      type: MSG.CONTENT_EXTRACTED,
      content: extraction.content,
      contentHash,
      title: extraction.title,
      url: location.href,
    }).catch(() => {});
  } catch {
    // Silent fail for unparseable pages (PDFs, binary, etc.)
  }
}

function _extractBestContent(): { title: string; content: string } | null {
  const readable = _extractReadabilityText();
  const visible = _extractVisibleText();
  const useVisible = _shouldPreferVisibleText(readable.text, visible);
  const content = useVisible ? visible : readable.text || visible;

  if (!content) return null;

  return {
    title: readable.title || document.title,
    content,
  };
}

function _extractReadabilityText(): { title: string; text: string } {
  try {
    const docClone = document.cloneNode(true) as Document;
    const reader = new Readability(docClone);
    const article = reader.parse();

    return {
      title: article?.title || '',
      text: _normaliseText(article?.textContent ?? ''),
    };
  } catch {
    return { title: '', text: '' };
  }
}

function _extractVisibleText(): string {
  const root = _pickPrimaryRoot();
  const rootText = _normaliseText(root.innerText || root.textContent || '');

  if (root !== document.body && rootText.length < MIN_VISIBLE_TEXT) {
    return _normaliseText(document.body?.innerText || document.body?.textContent || '');
  }

  return rootText;
}

function _pickPrimaryRoot(): HTMLElement {
  const candidates = new Set<HTMLElement>();

  for (const selector of ROOT_SELECTORS) {
    document.querySelectorAll<HTMLElement>(selector).forEach((element) => {
      if (_isUsableRoot(element)) {
        candidates.add(element);
      }
    });
  }

  if (document.body) {
    candidates.add(document.body);
  }

  let bestRoot = document.body ?? document.documentElement;
  let bestScore = -1;

  for (const candidate of candidates) {
    const score = _scoreRoot(candidate);
    if (score > bestScore) {
      bestRoot = candidate;
      bestScore = score;
    }
  }

  return bestRoot as HTMLElement;
}

function _isUsableRoot(element: HTMLElement): boolean {
  if (element.matches(NOISE_SELECTOR)) return false;
  if (_isHidden(element)) return false;
  return _normaliseText(element.innerText || element.textContent || '').length >= MIN_VISIBLE_TEXT;
}

function _scoreRoot(element: HTMLElement): number {
  const text = _normaliseText(element.innerText || element.textContent || '').slice(0, 12_000);
  if (!text) return 0;

  let score = text.length;
  if (element.matches('#search, #rcnt, #center_col, #res')) score += 3_000;
  if (element.matches('main, [role="main"]')) score += 2_000;
  if (element.matches('article')) score += 2_500;
  if (_looksLikeSearchPage() && !element.matches('article')) score += 1_500;
  score -= element.querySelectorAll('nav, header, footer, aside').length * 200;
  return score;
}

function _shouldPreferVisibleText(readabilityText: string, visibleText: string): boolean {
  if (_looksLikeSearchPage()) {
    return visibleText.length >= MIN_VISIBLE_TEXT;
  }

  if (!readabilityText) {
    return visibleText.length >= MIN_VISIBLE_TEXT;
  }

  if (readabilityText.length < MIN_READABILITY_TEXT) {
    return visibleText.length >= readabilityText.length;
  }

  return visibleText.length > readabilityText.length * 1.35 && _looksLikeListingPage();
}

function _looksLikeSearchPage(): boolean {
  return (
    /(^|\.)google\./.test(location.hostname) &&
    location.pathname === '/search'
  ) || document.querySelector('#search, #rcnt, #center_col') != null;
}

function _looksLikeListingPage(): boolean {
  return (
    _looksLikeSearchPage() ||
    document.querySelector('[role="list"], [role="grid"], .list, .results, .feed') != null
  );
}

function _isHidden(element: HTMLElement): boolean {
  const style = window.getComputedStyle(element);
  if (style.display === 'none' || style.visibility === 'hidden') {
    return true;
  }

  const rect = element.getBoundingClientRect();
  return rect.width === 0 || rect.height === 0;
}

function _observeMutations(): void {
  if (!document.body) return;

  const observer = new MutationObserver((mutations) => {
    if (extractionAttempts >= MAX_EXTRACTION_ATTEMPTS) return;
    if (!mutations.some(_isMeaningfulMutation)) return;

    if (mutationTimer != null) {
      window.clearTimeout(mutationTimer);
    }

    mutationTimer = window.setTimeout(() => {
      mutationTimer = null;
      _scheduleExtraction(0);
    }, MUTATION_DEBOUNCE_MS);
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
  });

  window.setTimeout(() => {
    observer.disconnect();
    if (mutationTimer != null) {
      window.clearTimeout(mutationTimer);
      mutationTimer = null;
    }
  }, MUTATION_WINDOW_MS);
}

function _isMeaningfulMutation(mutation: MutationRecord): boolean {
  if (mutation.type === 'characterData') {
    return mutation.target.textContent?.trim().length != null
      && mutation.target.textContent.trim().length > 0;
  }

  return Array.from(mutation.addedNodes).some((node) => node.textContent?.trim().length);
}

function _normaliseText(text: string): string {
  return text
    .replace(/\r/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
    .slice(0, MAX_EXTRACTED_CHARS);
}

function _hashString(text: string): string {
  let hash = 2166136261;

  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  return (hash >>> 0).toString(16);
}

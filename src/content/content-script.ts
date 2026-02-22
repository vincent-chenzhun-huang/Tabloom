/**
 * Content Script — extracts main readable content from the current page
 * using Readability.js, converts HTML to Markdown via Turndown,
 * and sends CONTENT_EXTRACTED to the Service Worker.
 */

import { Readability } from '@mozilla/readability';
import TurndownService from 'turndown';
import { MSG } from '../shared/constants';

// Guard against double execution
if (!window.__tabloom_extracted) {
  window.__tabloom_extracted = true;
  extractAndSend();
}

function extractAndSend(): void {
  try {
    // Clone the document so Readability doesn't mutate the live page
    const docClone = document.cloneNode(true) as Document;
    const reader = new Readability(docClone);
    const article = reader.parse();

    if (!article?.content) return;

    const turndown = new TurndownService({ headingStyle: 'atx' });
    const markdown = turndown.turndown(article.content);

    if (!markdown.trim()) return;

    chrome.runtime.sendMessage({
      type: MSG.CONTENT_EXTRACTED,
      content: markdown,
      title: article.title || document.title,
      url: location.href,
    });
  } catch {
    // Silent fail for unparseable pages (PDFs, binary, etc.)
  }
}

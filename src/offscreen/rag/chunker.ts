/**
 * Recursive character text splitter for the RAG pipeline.
 * Splits Markdown into overlapping chunks, preferring
 * paragraph/sentence/word boundaries.
 */

import { CONFIG } from '../../shared/constants';
import type { Chunk } from '../../types/messages';

const SEPARATORS = ['\n\n', '\n', '. ', ' ', ''];

/**
 * Splits `text` into overlapping chunks of approximately CHUNK_SIZE
 * characters, respecting natural boundaries where possible.
 */
export function chunkText(text: string): Chunk[] {
  if (!text) return [];

  const rawChunks = _recursiveSplit(
    text,
    CONFIG.CHUNK_SIZE,
    CONFIG.CHUNK_OVERLAP,
    SEPARATORS,
  );

  return rawChunks.map((t, i) => ({ text: t, index: i }));
}

function _recursiveSplit(
  text: string,
  chunkSize: number,
  overlap: number,
  separators: string[],
): string[] {
  if (text.length <= chunkSize) return [text];

  const sep = separators.find((s) => text.includes(s)) ?? '';
  const parts = sep ? text.split(sep) : [text];

  const chunks: string[] = [];
  let current = '';

  for (const part of parts) {
    const candidate = current ? current + sep + part : part;

    if (candidate.length > chunkSize && current) {
      chunks.push(current.trim());
      // Overlap: keep the tail of the previous chunk
      const overlapStart = Math.max(0, current.length - overlap);
      current = current.slice(overlapStart) + sep + part;
    } else {
      current = candidate;
    }
  }

  if (current.trim()) {
    chunks.push(current.trim());
  }

  // If any chunk is still too large, recurse with the next separator
  const nextSeparators = separators.slice(separators.indexOf(sep) + 1);
  if (nextSeparators.length === 0) return chunks;

  const result: string[] = [];
  for (const chunk of chunks) {
    if (chunk.length > chunkSize) {
      result.push(..._recursiveSplit(chunk, chunkSize, overlap, nextSeparators));
    } else {
      result.push(chunk);
    }
  }

  return result;
}

/**
 * Summarizer — recursive summarisation for documents that
 * exceed Gemini Nano's context window.
 *
 * Falls back to naive truncation when window.ai is unavailable.
 */

const SEGMENT_SIZE = 3_000;
const MAX_DEPTH = 3;

/**
 * Returns a condensed version of `text` that fits within Gemini Nano's
 * context limit for the Prompt API call that follows.
 */
export async function summarise(text: string, depth = 0): Promise<string> {
  if (!text || text.length <= SEGMENT_SIZE) return text;
  if (depth >= MAX_DEPTH) return text.slice(0, SEGMENT_SIZE);

  const aiSummarizer = await _getAISummarizer();

  if (!aiSummarizer) {
    return text.slice(0, SEGMENT_SIZE);
  }

  const segments = _splitIntoSegments(text);
  const summaries = await Promise.all(
    segments.map((seg) => _summariseSegment(aiSummarizer, seg)),
  );
  aiSummarizer.destroy();

  const combined = summaries.join('\n\n');

  if (combined.length > SEGMENT_SIZE) {
    return summarise(combined, depth + 1);
  }

  return combined;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function _getAISummarizer(): Promise<AISummarizerSession | null> {
  try {
    if (!window.ai?.summarizer) return null;
    const caps = await window.ai.summarizer.capabilities();
    if (caps.available === 'no') return null;

    return await window.ai.summarizer.create({
      type: 'key-points',
      format: 'plain-text',
      length: 'short',
    });
  } catch {
    return null;
  }
}

async function _summariseSegment(
  summarizer: AISummarizerSession,
  segment: string,
): Promise<string> {
  try {
    return await summarizer.summarize(segment);
  } catch {
    return segment.slice(0, 500);
  }
}

/** Splits `text` into segments of SEGMENT_SIZE characters. */
function _splitIntoSegments(text: string): string[] {
  const segments: string[] = [];
  let start = 0;
  while (start < text.length) {
    segments.push(text.slice(start, start + SEGMENT_SIZE));
    start += SEGMENT_SIZE;
  }
  return segments;
}

/**
 * Embedder — wraps Transformers.js to produce 384-dimensional
 * sentence embeddings using the quantized all-MiniLM-L6-v2 model.
 */

import { pipeline, env } from '@xenova/transformers';
import type { FeatureExtractionPipeline } from '@xenova/transformers';
import { CONFIG } from '../../shared/constants';

// ---------------------------------------------------------------------------
// Environment Configuration
// ---------------------------------------------------------------------------

env.allowLocalModels = false;
env.useBrowserCache = true;
env.backends.onnx.wasm.numThreads = 1;

// ---------------------------------------------------------------------------
// Singleton Embedder
// ---------------------------------------------------------------------------

let _pipeline: FeatureExtractionPipeline | null = null;
let _loading: Promise<FeatureExtractionPipeline> | null = null;

/**
 * Lazily initialises and returns the embedding pipeline.
 * Concurrent callers share the same Promise so the model loads only once.
 */
async function getPipeline(
  onProgress?: (progress: number) => void,
): Promise<FeatureExtractionPipeline> {
  if (_pipeline) return _pipeline;

  if (!_loading) {
    _loading = pipeline('feature-extraction', CONFIG.EMBEDDING_MODEL, {
      quantized: true,
      progress_callback: onProgress
        ? (p: { progress?: number }) => onProgress(Math.round(p.progress ?? 0))
        : undefined,
    }).then((p) => {
      _pipeline = p as FeatureExtractionPipeline;
      _loading = null;
      return _pipeline;
    });
  }

  return _loading;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Converts a text string into a normalised 384-dimensional embedding vector. */
export async function embed(
  text: string,
  onProgress?: (progress: number) => void,
): Promise<number[]> {
  const model = await getPipeline(onProgress);
  const output = await model(text, { pooling: 'mean', normalize: true });
  return Array.from(output.data as Float32Array);
}

/** Embeds an array of texts sequentially. */
export async function embedBatch(
  texts: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<number[][]> {
  const results: number[][] = [];
  for (let i = 0; i < texts.length; i++) {
    results.push(await embed(texts[i]));
    onProgress?.(i + 1, texts.length);
  }
  return results;
}

/** Warms up the model (downloads if necessary) without embedding anything. */
export async function warmUp(
  onProgress?: (progress: number) => void,
): Promise<void> {
  await getPipeline(onProgress);
}

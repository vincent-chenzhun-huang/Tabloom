/**
 * OffscreenManager — creates, reuses, and tears down the
 * Offscreen Document that hosts the AI models and vector database.
 *
 * Chrome allows only ONE offscreen document per extension at a time.
 */

import { CONFIG } from '../shared/constants';

const OFFSCREEN_URL = chrome.runtime.getURL(CONFIG.OFFSCREEN_PATH);

export class OffscreenManager {
  private _creating: Promise<void> | null = null;
  private _idleTimer: ReturnType<typeof setTimeout> | null = null;

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Ensures the offscreen document exists and resets the idle timer.
   * Safe to call concurrently — creation is de-duplicated.
   */
  async ensure(): Promise<void> {
    if (await this._exists()) {
      this._resetIdleTimer();
      return;
    }

    if (!this._creating) {
      this._creating = this._create().finally(() => {
        this._creating = null;
      });
    }
    await this._creating;
    this._resetIdleTimer();
  }

  /** Explicitly closes the offscreen document and cancels the idle timer. */
  async close(): Promise<void> {
    if (this._idleTimer) clearTimeout(this._idleTimer);
    this._idleTimer = null;
    try {
      await chrome.offscreen.closeDocument();
    } catch {
      // Already closed — that's fine
    }
  }

  // ---------------------------------------------------------------------------
  // Private Helpers
  // ---------------------------------------------------------------------------

  private async _exists(): Promise<boolean> {
    try {
      const contexts = await (chrome.runtime as any).getContexts({
        contextTypes: ['OFFSCREEN_DOCUMENT'],
        documentUrls: [OFFSCREEN_URL],
      });
      return contexts.length > 0;
    } catch {
      // Fallback: not available
    }

    return false;
  }

  private async _create(): Promise<void> {
    try {
      await chrome.offscreen.createDocument({
        url: OFFSCREEN_URL,
        reasons: ['DOM_PARSER', 'BLOBS'] as chrome.offscreen.Reason[],
        justification:
          'Runs Transformers.js embeddings, Orama vector DB, and window.ai clustering ' +
          'without blocking the service worker or the user interface.',
      });
    } catch (err) {
      if ((err as Error).message?.includes('single offscreen')) return;
      throw err;
    }

    // Wait for the offscreen document's scripts to finish loading.
    // The document sends __OFFSCREEN_READY__ once its onMessage listener
    // is registered and it's ready to accept work.
    await this._waitForReady();
  }

  private _waitForReady(): Promise<void> {
    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        // Safety: resolve anyway after 10s to avoid hanging forever
        chrome.runtime.onMessage.removeListener(listener);
        resolve();
      }, 10_000);

      const listener = (message: { type?: string }) => {
        if (message?.type === '__OFFSCREEN_READY__') {
          clearTimeout(timeout);
          chrome.runtime.onMessage.removeListener(listener);
          resolve();
        }
      };

      chrome.runtime.onMessage.addListener(listener);
    });
  }

  private _resetIdleTimer(): void {
    if (this._idleTimer) clearTimeout(this._idleTimer);
    this._idleTimer = setTimeout(async () => {
      console.log('[OffscreenManager] Idle timeout — closing offscreen document');
      await this.close();
    }, CONFIG.IDLE_TIMEOUT_MS);
  }
}

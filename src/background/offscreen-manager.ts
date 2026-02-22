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
      // getContexts is available in Chrome 116+ but not yet in @types/chrome
      const contexts = await (chrome.offscreen as any).getContexts({
        contextTypes: ['OFFSCREEN_DOCUMENT'],
        documentUrls: [OFFSCREEN_URL],
      });
      return contexts.length > 0;
    } catch {
      return false;
    }
  }

  private async _create(): Promise<void> {
    await chrome.offscreen.createDocument({
      url: OFFSCREEN_URL,
      reasons: ['DOM_PARSER', 'BLOBS'] as chrome.offscreen.Reason[],
      justification:
        'Runs Transformers.js embeddings, Orama vector DB, and window.ai clustering ' +
        'without blocking the service worker or the user interface.',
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

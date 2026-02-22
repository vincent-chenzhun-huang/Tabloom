/**
 * Ambient type declarations for Chrome's built-in window.ai API
 * (Gemini Nano — languageModel & summarizer).
 */

interface AILanguageModelCapabilities {
  available: 'readily' | 'after-download' | 'no';
}

interface AILanguageModelSession {
  prompt(input: string, options?: { responseConstraint?: object }): Promise<string>;
  destroy(): void;
}

interface AILanguageModelFactory {
  capabilities(): Promise<AILanguageModelCapabilities>;
  create(options?: { systemPrompt?: string }): Promise<AILanguageModelSession>;
}

interface AISummarizerCapabilities {
  available: 'readily' | 'after-download' | 'no';
}

interface AISummarizerSession {
  summarize(text: string): Promise<string>;
  destroy(): void;
}

interface AISummarizerFactory {
  capabilities(): Promise<AISummarizerCapabilities>;
  create(options?: {
    type?: 'key-points' | 'tl;dr' | 'teaser' | 'headline';
    format?: 'plain-text' | 'markdown';
    length?: 'short' | 'medium' | 'long';
  }): Promise<AISummarizerSession>;
}

interface WindowAI {
  languageModel: AILanguageModelFactory;
  summarizer: AISummarizerFactory;
}

interface Window {
  ai: WindowAI;
  __tabloom_extracted?: boolean;
}

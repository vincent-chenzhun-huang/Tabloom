<div align="center">

# Tabloom

Smart tab clustering & semantic search — entirely on your device.

[![][chrome-shield]][chrome-link]
[![][license-shield]][license-link]

[Getting Started](#getting-started) · [Architecture](#architecture) · [How It Works](#how-it-works)

</div>

> **`On-Device AI`** · **`Manifest V3`** · **`Privacy First`** — No API keys. No cloud. Your data never leaves your browser.

---

## What It Does

Tabloom is a Chrome extension that uses **on-device AI** to bring order to your tabs.

| Feature | How It Works |
|---|---|
| **Smart Clustering** | Groups your open tabs into meaningful categories using Chrome's built-in Gemini Nano model — no API keys needed |
| **Window-Scoped Groups** | Clusters and applies tab groups per Chrome window, so tabs in one window no longer get regrouped into another |
| **Semantic Search** | Search across the *content* of every open tab, not just titles. Finds the exact paragraph and scrolls right to it |
| **Self-Improving** | Drag a tab to a different group to correct the AI. Your corrections become few-shot examples that improve future results |
| **Instant Cold Start** | Vector database persists to IndexedDB. Reopen Chrome and your search index is ready immediately |

---

## Architecture

Tabloom uses a **tri-process architecture** to work within Manifest V3 constraints:

```
┌─────────────────────────────────────────────────────────┐
│                    Chrome Browser                       │
└────────────┬────────────────────────────┬───────────────┘
             │                            │
     ┌───────▼────────┐          ┌────────▼────────┐
     │ Content Script  │          │   Side Panel    │
     │                 │          │   (React UI)    │
     │ Readability.js  │          │                 │
     │ + Turndown      │          │ Cluster View    │
     │                 │          │ Semantic Search  │
     └───────┬────────┘          │ Drag & Drop     │
             │                    └────────┬────────┘
             │  CONTENT_EXTRACTED          │  User Actions
             │                             │
     ┌───────▼─────────────────────────────▼───────────┐
     │              Service Worker                      │
     │           (Lightweight Router)                   │
     │                                                  │
     │   Tab lifecycle  ·  Message dispatch  ·  Nav     │
     └───────────────────────┬─────────────────────────┘
                             │
                     ┌───────▼───────────┐
                     │ Offscreen Document │
                     │    (AI Core)       │
                     │                    │
                     │  Transformers.js   │
                     │  Gemini Nano       │
                     │  Orama Vector DB   │
                     │  IndexedDB Cache   │
                     └────────────────────┘
```

> **Key insight:** The Service Worker never runs AI. All heavy computation happens in the Offscreen Document, which has DOM access and can execute WASM — then broadcasts results directly to the Side Panel.

---

## Tech Stack

| Layer | Technology | Purpose |
|---|---|---|
| **Embeddings** | [Transformers.js](https://huggingface.co/docs/transformers.js) + `all-MiniLM-L6-v2` | 384-dim sentence embeddings (~23 MB quantized) |
| **Clustering** | [Gemini Nano](https://developer.chrome.com/docs/ai/built-in) via `window.ai` | Zero-shot tab categorization with JSON schema enforcement |
| **Vector DB** | [Orama](https://orama.com/) | Hybrid keyword + cosine similarity search |
| **Extraction** | [Readability.js](https://github.com/mozilla/readability) + [Turndown](https://github.com/mixmark-io/turndown) | Clean article text from any page, converted to Markdown |
| **UI** | [React 18](https://react.dev/) | Side Panel with clustering, search, and drag-and-drop |
| **Build** | [Vite](https://vitejs.dev/) + [vite-plugin-web-extension](https://github.com/nicedoc/vite-plugin-web-extension) | Fast builds with HMR for the UI layer |
| **Language** | TypeScript (strict) | End-to-end type safety across all contexts |

---

## Getting Started

### Prerequisites

- **Node.js 18+**
- **A recent desktop Chrome build with built-in AI / Prompt API support**

If Chrome's built-in model is unavailable, Tabloom still works with a domain-based clustering fallback. The side panel links to the Chrome Extensions Prompt API docs and surfaces the current local model status.

### Install & Build

```bash
# Clone the repo
git clone https://github.com/your-username/tabloom.git
cd tabloom

# Install dependencies
npm install

# Development build (watches for changes)
npm run dev

# Production build
npm run build

# Type check
npm run typecheck
```

### Load in Chrome

1. Navigate to `chrome://extensions`
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked**
4. Select the `dist/` folder

The Tabloom icon will appear in your toolbar. Click it to open the side panel.

If Chrome hasn't finished downloading the built-in model yet, the side panel will show a warning card with setup guidance and a re-check action.

---

## How It Works

### Tab Clustering (Window-Scoped, Two-Tier Strategy)

```
Each Chrome Window
     │
     ▼
┌─────────────────────────────┐
│  Tier 1: Global Routing     │   Zero-shot classification into
│  (10 predefined categories) │   Development, Research, Shopping,
│                              │   Social Media, News, Productivity,
│                              │   Entertainment, Finance, Education, Other
└──────────────┬──────────────┘
               │
               ▼  if group > 5 tabs
┌─────────────────────────────┐
│  Tier 2: Sub-Clustering     │   AI generates granular sub-groups
│  (Dynamic categories)       │   e.g. "Development › React Docs"
└─────────────────────────────┘
```

Operational details:

- Clustering runs independently per Chrome window.
- Auto-cluster only re-runs when tab metadata relevant to grouping changes.
- Unchanged clustering results are not re-applied to Chrome tab groups.
- Group colours are stable per group name, and group ordering is anchored to the current window layout.
- When `window.ai` is unavailable, Tabloom gracefully falls back to **domain-based grouping**.

### Semantic Search (Local RAG Pipeline)

```
Page Load → Readability → Turndown → Chunker → Embedder → Orama
                                       │
                                  500 char chunks
                                  50 char overlap
                                       │
                                  384-dim vectors
                                       │
              Search Query ──→ Embed ──→ Hybrid Search ──→ Top 5 Results
                                              │
                                    BM25 + Cosine Similarity
                                              │
                                    Click → Scroll-to-Text Fragment
                                            (#:~:text=...)
```

---

## Project Structure

```
src/
├── background/                 # Service Worker (orchestrator)
│   ├── service-worker.ts       #   Event router, tab lifecycle
│   ├── tab-manager.ts          #   In-memory tab registry
│   ├── offscreen-manager.ts    #   Offscreen document lifecycle
│   └── message-router.ts       #   Message dispatch table
│
├── content/                    # Content Script (runs in web pages)
│   └── content-script.ts       #   Readability + Turndown extraction
│
├── offscreen/                  # Offscreen Document (AI core)
│   ├── main.ts                 #   Message handler + pipeline orchestration
│   ├── index.html              #   Document shell
│   ├── ai/
│   │   ├── embedder.ts         #   Transformers.js embedding pipeline
│   │   ├── clusterer.ts        #   Two-tier Gemini Nano clustering
│   │   └── summarizer.ts       #   Recursive summarization for long docs
│   └── rag/
│       ├── chunker.ts          #   Recursive text splitter
│       └── vector-store.ts     #   Orama DB + IndexedDB persistence
│
├── sidepanel/                  # Side Panel (React UI)
│   ├── index.html              #   HTML entry
│   ├── main.tsx                #   React mount point
│   ├── styles.css              #   Glass-style panel theme
│   ├── App.tsx                 #   Root component + state management
│   ├── hooks/
│   │   └── useExtensionMessages.ts  # chrome.runtime message hook
│   └── components/
│       ├── SearchBar.tsx       #   Search input
│       ├── ClusterView.tsx     #   Tab group display + drag-and-drop
│       ├── SearchResults.tsx   #   Search hits with snippets
│       ├── TabCard.tsx         #   Individual tab card (draggable)
│       └── ProgressBar.tsx     #   Processing progress indicator
│
├── shared/                     # Cross-context utilities
│   ├── constants.ts            #   Message types, config, categories
│   └── utils.ts                #   URL, text, async, storage helpers
│
└── types/                      # Type declarations
    ├── messages.ts             #   Discriminated union for all messages
    └── window-ai.d.ts          #   Chrome window.ai ambient types
```

---

## Performance

| Metric | Value |
|---|---|
| Embedding model download | ~23 MB (one-time, browser-cached) |
| Per-tab embedding time | ~200-500ms depending on content length |
| Cold start (with IndexedDB cache) | < 100ms to search-ready |
| Memory (idle, offscreen closed) | ~5 MB |
| Memory (active, model loaded) | ~50 MB |
| Offscreen auto-teardown | 5 minutes of inactivity |

---

## License

[MIT](LICENSE)

<!-- LINK GROUP -->

[chrome-link]: #
[chrome-shield]: https://img.shields.io/badge/Chrome_Web_Store-Coming_Soon-black?style=flat-square&logo=googlechrome&logoColor=white
[license-link]: ./LICENSE
[license-shield]: https://img.shields.io/badge/License-MIT-black?style=flat-square

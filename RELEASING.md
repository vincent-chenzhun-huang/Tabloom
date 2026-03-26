# Releasing Tabloom

## Important

For Chrome users on Windows and macOS, a public GitHub release is not enough for a
normal install flow. If you want people to install Tabloom directly in Chrome,
publish it to the Chrome Web Store.

GitHub Releases are still useful for source snapshots, changelogs, and manual QA
artifacts. They are just not the primary end-user distribution channel.

## Release Checklist

1. Bump `version` in `package.json` and `manifest.json` to the same value.
2. Run `npm run release:zip`.
3. Load `dist/` in Chrome via `chrome://extensions` and smoke-test the build.
4. Upload `release/tabloom-v<version>.zip` to the Chrome Web Store dashboard.
5. Fill out the store listing, privacy fields, visibility, and test instructions.
6. Create a GitHub Release with the same version and attach the ZIP if you want a public artifact.

## What `npm run release:zip` Does

- Runs `npm run typecheck`
- Runs `npm run build`
- Creates `release/tabloom-v<version>.zip`
- Ensures the ZIP has `manifest.json` at the root, which is what the Chrome Web Store expects

## Chrome Web Store Submission Notes

### Single purpose

Suggested wording:

> Organize and search open Chrome tabs locally using on-device AI.

### Permission justifications

- `tabs`: Read open tab metadata so the extension can cluster, search, focus, and navigate tabs.
- `storage`: Persist local settings, corrections, and cached search data on-device.
- `sidePanel`: Render the Tabloom UI inside Chrome's side panel.
- `offscreen`: Run the offscreen document that hosts the local AI and vector-search pipeline.
- `scripting`: Inject the content script into tabs that were already open when the extension was installed.
- `tabGroups`: Create and update native Chrome tab groups from clustering results.
- `<all_urls>`: Extract readable page content from open tabs so semantic search can work across the user's currently open pages.

### Data use summary

Suggested facts to disclose:

- Tabloom reads open-tab titles, URLs, and readable page content from tabs the user already has open.
- Processing happens locally in the browser.
- Search index data and settings are stored locally in IndexedDB and `chrome.storage.local`.
- Tabloom does not operate a backend service for tab data, analytics, or ads.

### Remote code note

All executable extension code is bundled locally. However, the current embedding
pipeline may download model assets on first use through Transformers.js. Review
the current Chrome Web Store dashboard wording carefully before answering the
remote-code question. If review flags this setup, vendor the model assets inside
the extension package before resubmitting.

### Privacy policy URL

Host [PRIVACY.md](PRIVACY.md) at a public HTTPS URL and use that URL in the
Chrome Web Store dashboard. A GitHub Pages page is the simplest option.

### Reviewer test instructions

Suggested reviewer instructions:

1. Install the ZIP build in Chrome.
2. Open several normal web pages across at least two categories, such as docs, shopping, and news.
3. Click the extension action to open the side panel.
4. Trigger clustering and confirm native Chrome tab groups appear.
5. Run a semantic search for a phrase visible in one of the open pages and confirm the result focuses the right tab.
6. If Chrome built-in AI is unavailable, confirm Tabloom still falls back to domain-based grouping.

## Known Release Risks

- The extension currently requests broad page access because semantic search depends on page-content extraction from open tabs.
- The first-use embedding model download should be explained clearly in the listing and privacy policy.
- Chrome built-in AI availability varies by Chrome version and local model readiness, so the fallback path should be mentioned in the listing.

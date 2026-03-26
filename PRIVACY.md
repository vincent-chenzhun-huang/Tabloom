# Tabloom Privacy Policy

Last updated: 2026-03-25

Tabloom is a local-first Chrome extension for organizing and searching open tabs.
Its features work by processing tab metadata and readable page content locally in
the browser.

## Data Tabloom Accesses

Tabloom may access:

- Open tab metadata such as tab titles, URLs, tab IDs, and window IDs
- Readable main-content text extracted from pages the user already has open
- Search queries typed into the Tabloom side panel
- User grouping corrections made inside the Tabloom UI
- Local settings and cached search-index data

## How Tabloom Uses Data

Tabloom uses this data only to provide its user-facing features:

- Cluster open tabs into groups
- Search across the content of open tabs
- Navigate the user to a matching tab and passage
- Remember local preferences and grouping corrections
- Restore the local search index more quickly after restart

## Where Data Is Processed And Stored

- Page content and tab metadata are processed locally in the browser
- Cached vectors, search data, and settings are stored locally using browser storage such as IndexedDB and `chrome.storage.local`
- Tabloom does not run a backend service that receives your tab content, search index, or browsing data

## Model Downloads

Tabloom may download open-source model assets required for local embedding
generation on first use. This download is for the model files themselves and is
not used to upload your page content, browsing history, or search index.

When Chrome's built-in local AI is available, Tabloom uses that on-device model
for clustering-related features.

## Sharing And Selling

Tabloom does not sell user data. Tabloom does not use user data for advertising.
Tabloom does not share tab content or browsing data with data brokers or ad
networks.

## Data Retention And Deletion

Tabloom stores working data locally in your browser so its features continue to
work across sessions. You can remove this data by uninstalling the extension and,
if needed, clearing the browser's stored extension data.

## Policy Statement

The use of information received from Google APIs will adhere to the Chrome Web
Store User Data Policy, including the Limited Use requirements.

## Contact

Before publishing, replace this section with your public support email or support
page URL.

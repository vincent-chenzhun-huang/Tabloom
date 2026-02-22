import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import webExtension from 'vite-plugin-web-extension';

export default defineConfig({
  plugins: [
    // React JSX transform for the side panel
    react(),

    // Chrome extension builder — reads manifest.json for entry points
    webExtension({
      manifest: './manifest.json',

      // The offscreen document is created dynamically at runtime,
      // so it isn't in manifest.json; include it as an extra HTML entry.
      additionalInputs: ['src/offscreen/index.html'],

      // Disable HMR in watch mode (MV3 service workers don't support it)
      disableAutoLaunch: true,
    }),
  ],

  build: {
    // Target modern Chrome (127+ for window.ai)
    target: 'esnext',

    // Sourcemaps help with debugging during development
    sourcemap: process.env.NODE_ENV !== 'production',
  },

  // Allow top-level await (used by Orama and Transformers.js)
  optimizeDeps: {
    exclude: ['@xenova/transformers'],
  },
});

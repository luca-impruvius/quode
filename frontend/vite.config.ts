/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // Installable app (ADR-0010, docs/specs/M4-polish.md). The worker precaches the app shell only:
    // /api is never cached or answered by it, so data is never stale and sign-in keeps working.
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.svg', 'apple-touch-icon-180x180.png', 'theme-init.js'],
      manifest: {
        name: 'Quode',
        short_name: 'Quode',
        description: 'Store what you learn as questions and review a few every day.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        // bg (light) from design-system/tokens.json; the theme-init script still picks the theme.
        theme_color: '#F3F3EF',
        background_color: '#F3F3EF',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  server: {
    port: 5173,
    // Same origin as production (Caddy): /api goes to Spring Boot, paths unchanged.
    // changeOrigin false keeps Host: localhost:5173, so the OAuth callback and the post-login
    // redirect come back to this dev server, not to the backend's port.
    proxy: { '/api': { target: 'http://localhost:8080', changeOrigin: false } },
    // The logos live in ../design-system, outside the frontend folder.
    fs: { allow: ['.', '../design-system'] },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
  },
});

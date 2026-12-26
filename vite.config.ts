import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  build: {
    rollupOptions: {
      output: {
        // Tier 2.1: split heavy vendor libs so mobile 2G/3G loads stay tiny & fast!
        manualChunks: {
          react: ['react', 'react-dom'],
          firebase: ['firebase/app', 'firebase/auth', 'firebase/firestore'],
          xlsx: ['xlsx'],
          pdf: ['jspdf', 'jspdf-autotable'],
        },
      },
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'pwa-192.png', 'pwa-512.png', 'apple-touch-icon.png'],
      manifest: {
        name: 'Road Construction ERP',
        short_name: 'RoadERP',
        description: 'Offline-first Road Construction ERP — Cashbook, Subcontracts, Attendance, Diesel/Fleet, Material/HMP, DPR, Billing & Profitability',
        theme_color: '#0f172a',
        background_color: '#f8fafc',
        display: 'standalone',
        orientation: 'portrait-primary',
        start_url: './',
        scope: './',
        icons: [
          {
            src: 'pwa-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: 'pwa-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Phase 4: Keep heavy on-demand Excel/PDF chunks OUT of initial precache
        globIgnores: [
          '**/xlsx-*.js',
          '**/pdf-*.js',
          '**/html2canvas*.js',
          '**/purify*.js',
          '**/index.es-*.js',
        ],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        runtimeCaching: [
          {
            // Cache Excel/PDF chunks CacheFirst after first use so offline export keeps working!
            urlPattern: /\/assets\/(xlsx|pdf|html2canvas|purify|index\.es)[^/]*\.js$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'export-chunks-cache',
              expiration: { maxEntries: 15, maxAgeSeconds: 60 * 60 * 24 * 365 },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-cache',
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
            },
          },
        ],
      },
    }),
  ],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    exclude: ['tests/firestore.rules.test.ts', 'node_modules'],
  },
});

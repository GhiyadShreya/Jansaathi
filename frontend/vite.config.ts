import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const DAY = 24 * 60 * 60;

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // Installable app that keeps working offline: the app itself and the official forms are
    // cached at install; the avatar, voice greetings, fonts and scheme facts on first use.
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/*.png', 'forms/*'],
      manifest: {
        name: 'JanSaathi - Your Government Companion',
        short_name: 'JanSaathi',
        description: 'Find government schemes you qualify for, check documents and fill forms, in your language.',
        lang: 'en-IN',
        start_url: '/',
        display: 'standalone',
        background_color: '#FBF8F4',
        theme_color: '#FF6B35',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,json,pdf}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => /\/api\/(schemes\/reference|verify\/schemes)$/.test(url.pathname),
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'scheme-reference', expiration: { maxAgeSeconds: 30 * DAY } },
          },
          {
            urlPattern: ({ url }) => /\/api\/tts\/(preset|welcome)\//.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'voice-presets', expiration: { maxEntries: 40, maxAgeSeconds: 30 * DAY } },
          },
          {
            urlPattern: ({ url }) => url.pathname.endsWith('.glb'),
            handler: 'CacheFirst',
            options: { cacheName: 'avatar', expiration: { maxEntries: 4 } },
          },
          {
            urlPattern: ({ url }) => url.origin === 'https://fonts.googleapis.com',
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'google-fonts-css' },
          },
          {
            urlPattern: ({ url }) => url.origin === 'https://fonts.gstatic.com',
            handler: 'CacheFirst',
            options: { cacheName: 'google-fonts', cacheableResponse: { statuses: [0, 200] }, expiration: { maxEntries: 40, maxAgeSeconds: 365 * DAY } },
          },
        ],
      },
    }),
  ],
  // Dev only: lets the page call the backend through its own origin
  // (set VITE_API_URL to the page's URL), e.g. behind Codespaces port forwarding.
  server: {
    proxy: { '/api': 'http://localhost:8000' },
    allowedHosts: ['.app.github.dev'],
  },
});

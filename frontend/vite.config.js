import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

const api = { '/api': process.env.API_URL ?? 'http://127.0.0.1:8000' }

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    // Keeps the app's code on the phone, so it opens with no network.
    VitePWA({
      disable: mode === 'native', // a phone app already has all its files
      registerType: 'prompt', // never reloads in the middle of a sale
      includeAssets: ['icon.svg', 'icon-192.png'],
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2,webp}'],
        navigateFallbackDenylist: [/^\/api/],
      },
      manifest: {
        name: 'Jewelry stock',
        short_name: 'Stock',
        description: 'Stock for a jewelry shop',
        display: 'standalone',
        start_url: '/',
        background_color: '#47593a',
        theme_color: '#47593a',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  server: { proxy: api },
  preview: { proxy: api },
}))

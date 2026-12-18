import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// Served from GitHub Pages at /projects-dashboard/; the Android build uses VITE_BASE=/.
export default defineConfig({
  define: {
    __APP_BUILD__: JSON.stringify(Number(process.env.APP_BUILD ?? 0)),
    __APP_VERSION__: JSON.stringify((process.env.GITHUB_SHA ?? 'local').slice(0, 7)),
  },
  base: process.env.VITE_BASE ?? '/projects-dashboard/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      manifest: {
        name: 'Projects',
        short_name: 'Projects',
        description: 'Manage Claude agents across your projects',
        theme_color: '#eef0ec',
        background_color: '#eef0ec',
        display: 'standalone',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
      workbox: { navigateFallback: 'index.html', clientsClaim: true, skipWaiting: true },
    }),
  ],
})

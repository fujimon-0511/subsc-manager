import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: '/subsc-manager/',
  plugins: [react(), VitePWA({
    registerType: 'prompt',
    includeAssets: ['apple-touch-icon.png'],
    manifest: { name: 'サブスク管理', short_name: 'サブスク管理', lang: 'ja', start_url: '/subsc-manager/', scope: '/subsc-manager/', display: 'standalone', background_color: '#f5f4ef', theme_color: '#f5f4ef', icons: [
      { src: 'icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
    ] },
    workbox: { navigateFallback: 'index.html', runtimeCaching: [] },
  })],
});

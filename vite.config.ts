import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      injectRegister: false,
      registerType: 'prompt',
      manifest: false,
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,json,svg,png,woff2}'],
      },
    }),
  ],
  build: {
    target: ['es2020', 'safari14']
  },
  server: {
    port: 5173,
    strictPort: true,
    host: '127.0.0.1'
  },
  clearScreen: false
});

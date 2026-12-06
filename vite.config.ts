import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(() => {
  const rawBase = process.env.VITE_BASE_PATH || '/';
  const basePath = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;

  const isHmrDisabledEnv = process.env.DISABLE_HMR === 'true';
  let hmrDisabledResolved = isHmrDisabledEnv;

  return {
    base: basePath,
    plugins: [
      {
        name: 'pwa-dev-hmr-guard-pre',
        apply: 'serve' as const,
        enforce: 'pre' as const,
        configResolved(config: { server?: { hmr?: unknown } }) {
          if (config.server?.hmr === false || process.env.DISABLE_HMR === 'true') {
            hmrDisabledResolved = true;
          }
        },
        load(id: string) {
          if (hmrDisabledResolved && id.includes('pwa-entry-point-loaded')) {
            return 'export default function registerDevSW() {}';
          }
        },
      },
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'logo/shakesend-logo.png',
          'icons/apple-touch-icon.png',
          'icons/pwa-192x192.png',
          'icons/pwa-512x512.png',
          'icons/pwa-maskable-512x512.png',
        ],
        manifest: {
          id: basePath,
          name: 'ShakeSend',
          short_name: 'ShakeSend',
          description:
            'Local-first wireless peer-to-peer file sharing between Android and Windows over WebRTC.',
          theme_color: '#061109',
          background_color: '#061109',
          display: 'standalone',
          orientation: 'any',
          start_url: basePath,
          scope: basePath,
          categories: ['utilities', 'productivity'],
          icons: [
            {
              src: `${basePath}icons/pwa-192x192.png`,
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${basePath}icons/pwa-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${basePath}icons/pwa-maskable-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      {
        name: 'pwa-dev-hmr-guard-post',
        apply: 'serve' as const,
        enforce: 'post' as const,
        transformIndexHtml: {
          order: 'post' as const,
          handler(html: string) {
            if (!hmrDisabledResolved) return html;
            return html.replace(
              /<script id="vite-plugin-pwa:register-dev-sw"[\s\S]*?<\/script>\s*/g,
              '',
            );
          },
        },
      },
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});

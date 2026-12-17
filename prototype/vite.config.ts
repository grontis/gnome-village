import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
  description: string;
};

/** The browser itself enforces "no network requests except to its own origin". */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "img-src 'self' data:", // Vite inlines small SVGs as data: URLs
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

/** Build only: the dev server needs inline scripts for hot reload. */
function contentSecurityPolicy(): Plugin {
  return {
    name: 'content-security-policy',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: CONTENT_SECURITY_POLICY },
        injectTo: 'head-prepend',
      },
    ],
  };
}

/** Fontsource lists a .woff fallback that no supported browser needs. */
const dropWoffFallback = {
  postcssPlugin: 'drop-woff-fallback',
  Declaration: {
    src: (declaration: { value: string }) => {
      declaration.value = declaration.value.replace(/,\s*url\([^)]*\.woff\)\s*format\(['"]woff['"]\)/g, '');
    },
  },
};

export default defineConfig({
  base: './',
  plugins: [
    react(),
    contentSecurityPolicy(),
    VitePWA({
      // "prompt" never reloads the page. We show no prompt, so a new version
      // waits until every tab is closed and takes over on the next start.
      registerType: 'prompt',
      injectRegister: 'script-defer',
      includeManifestIcons: false, // globPatterns already covers them
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png,woff2}'] },
      manifest: {
        name: 'Gnome Village',
        short_name: 'Gnome Village',
        description: pkg.description,
        display: 'standalone',
        start_url: './',
        scope: './',
        theme_color: '#2f5a45', // --moss in src/app/global.css
        background_color: '#edf3ef', // --surface
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  css: { postcss: { plugins: [dropWoffFallback] } },
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
});

import { defineConfig } from 'vite';

/** `--mode solo` builds the practice version, which plays with bots in the browser and needs no server. */
export default defineConfig(({ mode }) => ({
  base: './',
  define: { __SOLO__: JSON.stringify(mode === 'solo') },
  build: { target: 'es2023', chunkSizeWarningLimit: 1200, assetsInlineLimit: 0 },
}));

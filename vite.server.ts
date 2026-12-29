import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    ssr: 'src/server/main.ts',
    outDir: 'dist-server',
    target: 'node22',
    rollupOptions: { output: { entryFileNames: 'server.mjs' } },
  },
  // One file without dependencies, so that the image needs no node_modules.
  ssr: { noExternal: true, external: ['bufferutil', 'utf-8-validate'] },
});

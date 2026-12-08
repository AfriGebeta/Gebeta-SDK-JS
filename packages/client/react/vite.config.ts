import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

export default defineConfig({
  plugins: [react()],
  build: {
    lib: {
      entry: {
        index: resolve(__dirname, 'src/index.ts'),
        clustering: resolve(__dirname, 'src/entries/clustering.ts'),
        landmarks: resolve(__dirname, 'src/entries/landmarks.ts'),
      },
      formats: ['es'],
    },
    rollupOptions: {
      external: [
        'react',
        'react/jsx-runtime',
        'maplibre-gl',
        '@gebeta/api',
        '@gebeta/core',
        // Optional peer, used only by the landmarks entry
        /^three($|\/)/,
      ],
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name]-[hash].js',
      },
    },
    outDir: 'dist',
  },
});

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig(() => ({
  // Relative base './' works on any GitHub Pages repo name (e.g. /vocab/, /vocabSystem/) and custom domains
  base: process.env.VITE_BASE_PATH || './',
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router-dom'],
          data: ['dexie', '@supabase/supabase-js', '@tanstack/react-query', 'zod', 'zustand'],
          charts: ['recharts'],
        },
      },
    },
  },
}));

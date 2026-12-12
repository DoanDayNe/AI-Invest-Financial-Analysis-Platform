import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vitest/config';

// The Gemini API key is read by server/index.ts only. Do not expose it here
// through `define`, or it ends up in the browser bundle.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  server: {
    hmr: process.env.DISABLE_HMR !== 'true',
  },
  test: {
    include: ['src/**/*.test.ts', 'bench/**/*.test.ts'],
  },
});

import { defineConfig } from 'vite';

// GitHub Pages serves this repository at https://rabinbk.com.np/german-vocab/
export default defineConfig({
  base: '/german-vocab/',
  server: { proxy: { '/api': 'http://localhost:8787' } },
});

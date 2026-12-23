import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true },
  // VITE_API_URL is blanked so tests always use the mock API.
  test: { environment: 'jsdom', include: ['tests/**/*.test.{ts,tsx}'], env: { VITE_API_URL: '' }, testTimeout: 20000 },
});

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Dev only: lets the page call the backend through its own origin
  // (set VITE_API_URL to the page's URL), e.g. behind Codespaces port forwarding.
  server: {
    proxy: { '/api': 'http://localhost:8000' },
  },
  // No define block needed — Vite auto-exposes all VITE_ vars from .env
});
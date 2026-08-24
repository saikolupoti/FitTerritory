import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev server on 5173. host:true binds all interfaces so a phone on the same
// Wi-Fi can reach it; the proxy forwards API calls to the local .NET API so the
// browser always talks to a single same-origin '/api' (matches production).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': 'http://localhost:5240',
    },
  },
});

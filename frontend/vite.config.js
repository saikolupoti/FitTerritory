import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev server runs on 5173 (allowed by the API CORS policy).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
  },
});

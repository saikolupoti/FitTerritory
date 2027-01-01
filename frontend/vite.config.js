import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev server on 5173. host:true binds all interfaces so a phone on the same
// Wi-Fi can reach it; the proxy forwards API calls to the local .NET API so the
// browser always talks to a single same-origin '/api' (matches production).
// Opening Map or Record directly: fetch the map code together with the app, not after it.
const mapPreload = {
  name: 'map-preload',
  transformIndexHtml: {
    order: 'post',
    handler(html, { bundle }) {
      if (!bundle) return html; // dev server
      const chunks = Object.values(bundle).filter((file) => file.type === 'chunk');
      const entry = chunks.find((file) => file.isEntry);
      const files = {};
      for (const [path, name] of [['/map', 'MapView'], ['/record', 'Record']]) {
        const page = chunks.find((file) => file.name === name);
        files[path] = [page, ...page.imports.map((id) => bundle[id])].filter((file) => file !== entry).map((file) => `/${file.fileName}`);
      }
      const script = `(${JSON.stringify(files)}[location.pathname]||[]).forEach(function(f){var l=document.createElement('link');l.rel='modulepreload';l.href=f;document.head.appendChild(l)})`;
      // Before the stylesheet: a script after it would wait for it.
      return html.replace('</title>', `</title>\n    <script>${script}</script>`);
    },
  },
};

export default defineConfig({
  plugins: [react(), mapPreload],
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': 'http://localhost:5240',
    },
  },
});

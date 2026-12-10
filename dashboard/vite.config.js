import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev server proxies API + websockets to the backend so the dashboard runs
// same-origin (no CORS headaches) — production serves the built dist.
export default defineConfig({
  plugins: [react()],
  // node_modules is a symlink to a native-fs store (/home/india/.argus-nm/...);
  // rollup resolves real paths that lack "node_modules", which would exclude
  // React's CJS from the commonjs transform. Include the store explicitly.
  build: {
    commonjsOptions: {
      include: [/node_modules/, /argus-nm/],
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://localhost:4000', changeOrigin: true },
      '/socket.io': { target: 'http://localhost:4000', ws: true },
    },
  },
});

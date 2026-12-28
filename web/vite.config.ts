import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// In development: "npx vite web", with the server running next to it.
// No "data:" URLs: the server's security policy refuses fonts embedded in the CSS.
export default defineConfig({ plugins: [react()], build: { assetsInlineLimit: 0 }, server: { proxy: { '/api': { target: 'http://127.0.0.1:8080', changeOrigin: false } } } });

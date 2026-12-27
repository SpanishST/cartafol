import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// En développement : « npx vite web », avec le serveur lancé à côté.
// Rien en « data: » : la politique de sécurité du serveur refuse les polices intégrées au CSS.
export default defineConfig({ plugins: [react()], build: { assetsInlineLimit: 0 }, server: { proxy: { '/api': { target: 'http://127.0.0.1:8080', changeOrigin: false } } } });

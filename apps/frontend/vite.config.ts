import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

/**
 * Адрес backend для dev-прокси.
 *
 * Прокси нужен, чтобы браузер обращался к API по same-origin: cross-origin
 * запросы потребуют CORS, а browser perimeter и CORS появятся на этапе 3.
 */
const backendUrl = process.env['MIG_BACKEND_URL'] ?? 'http://127.0.0.1:3210';

const apiProxy = {
  '/api': {
    target: backendUrl,
    changeOrigin: true,
  },
};

export default defineConfig({
  plugins: [vue()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: apiProxy,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
    proxy: apiProxy,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});

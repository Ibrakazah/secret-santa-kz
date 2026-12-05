import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

export default defineConfig({
  root: 'src/web',
  publicDir: 'public',
  plugins: [react(), tailwind()],
  build: { outDir: '../../dist', emptyOutDir: true },
  // changeOrigin: false — сохраняем Host браузера: иначе CSRF-проверка в app.ts видит Origin alia.localhost:5173 при Host localhost:8787
  // и отклоняет вход (README советует поддомены для нескольких аккаунтов). Короткая запись '/api': '…' в Vite включает changeOrigin.
  server: { port: 5173, proxy: { '/api': { target: 'http://localhost:8787', changeOrigin: false } } },
});

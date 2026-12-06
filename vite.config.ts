import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

// main.tsx грузит root.tsx динамически (после словаря языка), поэтому Vite не ставит его в <head>, и браузер узнаёт
// о главном чанке (~140 КБ gzip) только после загрузки и выполнения entry-чанка и стилей: лишний круг по сети, на 3G ~0.8 с.
// modulepreload только скачивает и разбирает модуль, а выполняется он по-прежнему через import() в main.tsx, после словаря.
function preloadRoot(): Plugin {
  return {
    name: 'preload-root-chunk',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const chunk = Object.values(ctx.bundle ?? {}).find(
          (c) => c.type === 'chunk' && !!c.facadeModuleId && /[\\/]src[\\/]web[\\/]root\.tsx$/.test(c.facadeModuleId),
        );
        if (!chunk) return;
        return [{ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: `/${chunk.fileName}` }, injectTo: 'head' }];
      },
    },
  };
}

export default defineConfig({
  root: 'src/web',
  publicDir: 'public',
  plugins: [react(), tailwind(), preloadRoot()],
  build: { outDir: '../../dist', emptyOutDir: true },
  // changeOrigin: false — сохраняем Host браузера: иначе CSRF-проверка в app.ts видит Origin alia.localhost:5173 при Host localhost:8787
  // и отклоняет вход (README советует поддомены для нескольких аккаунтов). Короткая запись '/api': '…' в Vite включает changeOrigin.
  server: { port: 5173, proxy: { '/api': { target: 'http://localhost:8787', changeOrigin: false } } },
});

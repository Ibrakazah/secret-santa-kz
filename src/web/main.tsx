import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import './styles.css';
import { App, Boundary } from './App';
import { queryClient } from './lib/queryClient';
import { ToastProvider } from './components/Toast';
import { TgAuthGate, TgBridge } from './components/TgBridge';

// после нового деплоя старые чанки пропадают: перезагружаем страницу один раз
window.addEventListener('vite:preloadError', (e) => {
  // без сети перезагрузка увела бы на страницу браузера «Нет интернета» — пусть ошибку покажет Boundary
  if (!navigator.onLine || sessionStorage.getItem('chunk-reload')) return;
  e.preventDefault();
  sessionStorage.setItem('chunk-reload', '1');
  location.reload();
});
setTimeout(() => sessionStorage.removeItem('chunk-reload'), 10_000);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Корневой предохранитель: сбой в шапке, снеге или мосте Telegram — не белый экран. */}
    <Boundary>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <BrowserRouter>
          <TgBridge />
          <TgAuthGate>
            <App />
          </TgAuthGate>
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
    </Boundary>
  </StrictMode>,
);

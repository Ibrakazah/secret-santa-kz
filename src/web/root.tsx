// Корень приложения. Импортируется из main.tsx после загрузки словаря: модули ниже зовут t() уже при загрузке.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { App, Boundary } from './App';
import { queryClient } from './lib/queryClient';
import { ToastProvider } from './components/Toast';
import { TgAuthGate, TgBridge } from './components/TgBridge';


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

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import './styles.css';
import { App } from './App';
import { queryClient } from './lib/queryClient';
import { ToastProvider } from './components/Toast';
import { TgAuthGate, TgBridge } from './components/TgBridge';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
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
  </StrictMode>,
);

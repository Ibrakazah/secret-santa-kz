import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';

type Kind = 'ok' | 'error' | 'info';
type Item = { id: number; text: string; kind: Kind };
type Fn = (text: string, kind?: Kind) => void;

const Ctx = createContext<Fn>(() => {});
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Item[]>([]);
  const seq = useRef(0);
  const push = useCallback<Fn>((text, kind = 'ok') => {
    const id = ++seq.current;
    setItems((l) => [...l.slice(-2), { id, text, kind }]);
    setTimeout(() => setItems((l) => l.filter((i) => i.id !== id)), kind === 'error' ? 6000 : 3200);
  }, []);
  const value = useMemo(() => push, [push]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="toasts" aria-live="polite" role="status">
        {items.map((i) => (
          <div key={i.id} className={`toast toast-${i.kind}`}>
            {i.text}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

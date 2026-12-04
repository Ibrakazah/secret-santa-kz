import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon';

type Kind = 'ok' | 'error' | 'info';
type Item = { id: number; text: string; kind: Kind };
type Fn = (text: string, kind?: Kind) => void;

const Ctx = createContext<Fn>(() => {});
export const useToast = () => useContext(Ctx);

const ICON: Record<Kind, string> = { ok: 'check', error: 'flag', info: 'bell' };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Item[]>([]);
  const seq = useRef(0);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const push = useCallback<Fn>((text, kind = 'ok') => {
    const id = ++seq.current;
    setItems((l) => [...l.slice(-2), { id, text, kind }]);
    const t = setTimeout(
      () => {
        timers.current.delete(t);
        setItems((l) => l.filter((i) => i.id !== id));
      },
      kind === 'error' ? 6000 : 3200,
    );
    timers.current.add(t);
  }, []);
  useEffect(() => {
    const set = timers.current;
    return () => set.forEach(clearTimeout);
  }, []);
  const value = useMemo(() => push, [push]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="toasts" aria-live="polite" role="status">
        {items.map((i) => (
          <div key={i.id} className={`toast toast-${i.kind}`} role={i.kind === 'error' ? 'alert' : undefined}>
            <span className="toast-ico" aria-hidden="true">
              <Icon name={ICON[i.kind]} size={16} />
            </span>
            <span>{i.text}</span>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

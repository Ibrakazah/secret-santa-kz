import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

function extractCode(raw: string) {
  const m = raw.match(/\/j\/([A-Za-z0-9]+)/);
  return (m ? m[1] : raw).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

export function CodeForm({ title = 'Есть код приглашения?' }: { title?: string }) {
  const nav = useNavigate();
  const [code, setCode] = useState('');
  const c = extractCode(code);
  return (
    <form
      className="hm-code"
      onSubmit={(e) => {
        e.preventDefault();
        if (c) nav(`/j/${c}`);
      }}
    >
      <label htmlFor="hm-code-input">{title}</label>
      <div className="hm-code-row">
        <input
          id="hm-code-input"
          className="hm-code-input"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Код или ссылка"
          autoCapitalize="characters"
          autoComplete="off"
        />
        <button className="btn btn-gold" disabled={!c}>
          Вступить
        </button>
      </div>
    </form>
  );
}

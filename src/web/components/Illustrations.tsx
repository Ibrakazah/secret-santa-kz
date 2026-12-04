// Иллюстрации пустых состояний: рисованные inline SVG.
const star = (x: number, y: number, s = 1) => (
  <path key={`${x}${y}`} d={`M${x} ${y - 5 * s}L${x + 1.5 * s} ${y - 1.5 * s}L${x + 5 * s} ${y}L${x + 1.5 * s} ${y + 1.5 * s}L${x} ${y + 5 * s}L${x - 1.5 * s} ${y + 1.5 * s}L${x - 5 * s} ${y}L${x - 1.5 * s} ${y - 1.5 * s}Z`} fill="#f2c14e" />
);

export function IlluHouse() {
  return (
    <svg viewBox="0 0 200 140" className="illu" role="img" aria-label="Уютный домик в снегу">
      <ellipse cx="100" cy="128" rx="90" ry="10" fill="#fff" opacity=".9" />
      <rect x="52" y="64" width="96" height="60" rx="4" fill="#c8344f" />
      <path d="M44 68L100 22L156 68Z" fill="#f8f0de" />
      <path d="M44 68L100 22L156 68" stroke="#e5d7b8" strokeWidth="4" fill="none" strokeLinejoin="round" />
      <rect x="88" y="88" width="24" height="36" rx="10" fill="#5b3a29" />
      <circle cx="107" cy="108" r="2" fill="#f2c14e" />
      <rect x="62" y="78" width="18" height="18" rx="3" fill="#ffd978" />
      <rect x="120" y="78" width="18" height="18" rx="3" fill="#ffd978" />
      <path d="M71 78V96M62 87H80M129 78V96M120 87H138" stroke="#a8742f" strokeWidth="2" />
      <rect x="124" y="34" width="14" height="24" fill="#8a5a35" />
      <rect x="121" y="30" width="20" height="7" rx="2" fill="#fff" />
      <circle cx="132" cy="20" r="5" fill="#fff" opacity=".7" />
      <circle cx="138" cy="10" r="4" fill="#fff" opacity=".5" />
      {star(20, 30)}
      {star(176, 40, 0.8)}
      {star(160, 14, 0.6)}
    </svg>
  );
}

export function IlluWishlist() {
  return (
    <svg viewBox="0 0 200 140" className="illu" role="img" aria-label="Открытка со списком желаний">
      <rect x="40" y="18" width="120" height="104" rx="8" fill="#fff" transform="rotate(-4 100 70)" stroke="#e5d7b8" strokeWidth="3" />
      <g transform="rotate(-4 100 70)" stroke="#d9c8a8" strokeWidth="3" strokeLinecap="round">
        <path d="M60 50H140M60 68H140M60 86H112" />
      </g>
      <g transform="rotate(-4 100 70)">
        <circle cx="54" cy="50" r="3" fill="#c8344f" />
        <circle cx="54" cy="68" r="3" fill="#2f8f5b" />
        <circle cx="54" cy="86" r="3" fill="#f2c14e" />
      </g>
      <path d="M150 96C150 86 164 86 164 96C164 106 157 112 157 112C157 112 150 106 150 96Z" fill="#e04a66" />
      {star(30, 26)}
      {star(176, 34, 0.8)}
    </svg>
  );
}

export function IlluEnvelope() {
  return (
    <svg viewBox="0 0 200 140" className="illu" role="img" aria-label="Письмо от Тайного Санты">
      <rect x="30" y="38" width="140" height="88" rx="8" fill="#f8f0de" stroke="#d9c8a8" strokeWidth="3" />
      <path d="M30 46L100 94L170 46" stroke="#d9c8a8" strokeWidth="3" fill="none" strokeLinejoin="round" />
      <path d="M30 120L82 78M170 120L118 78" stroke="#e5d7b8" strokeWidth="3" />
      <circle cx="100" cy="90" r="13" fill="#c8344f" />
      <path d="M100 82L102.600 88H108.500L103.800 91.600L105.500 97.500L100 94L94.500 97.500L96.200 91.600L91.500 88H97.400Z" fill="#f2c14e" />
      {star(40, 22)}
      {star(166, 26, 0.8)}
      {star(100, 16, 0.6)}
    </svg>
  );
}

export function IlluTree() {
  return (
    <svg viewBox="0 0 200 140" className="illu" role="img" aria-label="Ёлка с подарками">
      <ellipse cx="100" cy="128" rx="86" ry="9" fill="#fff" opacity=".9" />
      <rect x="93" y="104" width="14" height="20" fill="#8a5a35" />
      <path d="M100 14L130 56H114L142 92H122L152 112H48L78 92H58L86 56H70Z" fill="#2f8f5b" />
      <path d="M100 14L70 56H86L58 92H78L48 112H100Z" fill="#37a56a" opacity=".55" />
      <circle cx="92" cy="70" r="4" fill="#c8344f" />
      <circle cx="110" cy="88" r="4" fill="#f2c14e" />
      <circle cx="84" cy="100" r="4" fill="#e04a66" />
      <circle cx="120" cy="104" r="3.500" fill="#fff" />
      {star(100, 12, 1.2)}
      <rect x="130" y="108" width="20" height="16" rx="2" fill="#c8344f" />
      <rect x="138" y="108" width="4" height="16" fill="#f2c14e" />
      <rect x="52" y="112" width="16" height="12" rx="2" fill="#f2c14e" />
    </svg>
  );
}

export function IlluGiftBox() {
  return (
    <svg viewBox="0 0 200 140" className="illu" role="img" aria-label="Подарок">
      <ellipse cx="100" cy="128" rx="70" ry="8" fill="#fff" opacity=".9" />
      <rect x="54" y="68" width="92" height="56" rx="6" fill="#c8344f" />
      <rect x="46" y="50" width="108" height="24" rx="6" fill="#e04a66" />
      <rect x="92" y="50" width="16" height="74" fill="#f2c14e" />
      <path d="M100 50C84 18 58 26 68 42C74 52 94 50 100 50Z" fill="#f2c14e" />
      <path d="M100 50C116 18 142 26 132 42C126 52 106 50 100 50Z" fill="#f2c14e" />
      {star(36, 30)}
      {star(168, 36, 0.8)}
      {star(150, 12, 0.6)}
    </svg>
  );
}

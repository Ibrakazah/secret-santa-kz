import type { CSSProperties, ReactNode } from 'react';
import { IdeaIconInline, STAR_D } from './ideaIcons';

import { t } from '../i18n';
// Иллюстрации пустых состояний: рисованные inline SVG.
const star = (x: number, y: number, s = 1) => (
  <path key={`${x}${y}`} d={`M${x} ${y - 5 * s}L${x + 1.5 * s} ${y - 1.5 * s}L${x + 5 * s} ${y}L${x + 1.5 * s} ${y + 1.5 * s}L${x} ${y + 5 * s}L${x - 1.5 * s} ${y + 1.5 * s}L${x - 5 * s} ${y}L${x - 1.5 * s} ${y - 1.5 * s}Z`} fill="#f2c14e" />
);

export function IlluWishlist() {
  return (
    <svg viewBox="0 0 200 140" className="illu" role="img" aria-label={t('Открытка со списком желаний')}>
      <rect x="40" y="18" width="120" height="104" rx="8" fill="#fff" transform="rotate(-4 100 70)" stroke="#d5e2f1" strokeWidth="3" />
      <g transform="rotate(-4 100 70)" stroke="#c8d8ea" strokeWidth="3" strokeLinecap="round">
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
    <svg viewBox="0 0 200 140" className="illu" role="img" aria-label={t('Письмо от Тайного Санты')}>
      <rect x="30" y="38" width="140" height="88" rx="8" fill="#f6f9fd" stroke="#c8d8ea" strokeWidth="3" />
      <path d="M30 46L100 94L170 46" stroke="#c8d8ea" strokeWidth="3" fill="none" strokeLinejoin="round" />
      <path d="M30 120L82 78M170 120L118 78" stroke="#d5e2f1" strokeWidth="3" />
      <circle cx="100" cy="90" r="13" fill="#c8344f" />
      <path d="M100 82L102.600 88H108.500L103.800 91.600L105.500 97.500L100 94L94.500 97.500L96.200 91.600L91.500 88H97.400Z" fill="#f2c14e" />
      {star(40, 22)}
      {star(166, 26, 0.8)}
      {star(100, 16, 0.6)}
    </svg>
  );
}

export function IlluGiftBox() {
  return (
    <svg viewBox="0 0 200 140" className="illu" role="img" aria-label={t('Подарок')}>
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

/** Имена сцен — контракт между пакетами (DESIGN-BRIEF, 4.2). Имена и пропсы `<Illu>` после P0 не меняются. */
export type IlluName =
  | 'pair'
  | 'stage-open'
  | 'stage-drawn'
  | 'stage-revealed'
  | 'empty-groups'
  | 'santa-search'
  | 'gift-wrapped'
  | 'gift-open'
  | 'chat-empty'
  | 'seal-closed'
  | 'garland-broken'
  | 'return-to-sender'
  | 'lost-reindeer'
  | 'santa-bag'
  | 'empty-sleigh'
  | 'elf-curator'
  | 'quiz-1'
  | 'quiz-2'
  | 'quiz-3'
  | 'quiz-4'
  | 'santa-silhouette';

// ---------- «стикер»: палитра иллюстраций и общие детали (DESIGN-BRIEF, 4.1) ----------
const RED = '#b3263f', RED2 = '#c33452', RED3 = '#8f1c31', GOLD = '#f2c14e', GREEN = '#2f8f5b', SKY = '#7fb4ff';
const PAPER = '#f6f9fd', PAPER2 = '#ffffff', PAPER3 = '#e6eef8', EDGE = '#c8d8ea', INK = '#16233d';

const dim = (v: number): CSSProperties => ({ ['--d' as string]: v });
/** Тонкая внутренняя линия: в больших сценах бледнее обводки, в мелких — сплошная. */
const Ln = ({ d, dash, w = 2 }: { d: string; dash?: string; w?: number }) => (
  <path d={d} fill="none" strokeWidth={w} strokeDasharray={dash} style={{ strokeOpacity: 'var(--d)' }} />
);
const Sh = ({ x, y, rx, ry }: { x: number; y: number; rx: number; ry?: number }) => (
  <ellipse cx={x} cy={y} rx={rx} ry={ry ?? Math.max(3, rx / 7)} fill={INK} fillOpacity=".12" stroke="none" />
);
const Hi = ({ d, w = 3 }: { d: string; w?: number }) => <path d={d} fill="none" stroke="#fff" strokeOpacity=".6" strokeWidth={w} />;
const Dot = ({ x, y, r, f = INK }: { x: number; y: number; r: number; f?: string }) => <circle cx={x} cy={y} r={r} fill={f} stroke="none" />;
const Sp = ({ x, y, s = 1 }: { x: number; y: number; s?: number }) => (
  <path d={`M${x} ${y - 5 * s}L${x + 1.5 * s} ${y - 1.5 * s}L${x + 5 * s} ${y}L${x + 1.5 * s} ${y + 1.5 * s}L${x} ${y + 5 * s}L${x - 1.5 * s} ${y + 1.5 * s}L${x - 5 * s} ${y}L${x - 1.5 * s} ${y - 1.5 * s}Z`} fill={GOLD} />
);
const Star = ({ x, y, s }: { x: number; y: number; s: number }) => <path d={STAR_D} fill={GOLD} transform={`translate(${x} ${y}) scale(${s}) translate(-32 -34)`} />;
const Rect = ({ x, y, w, h, f, r = 0 }: { x: number; y: number; w: number; h: number; f: string; r?: number }) => <rect x={x} y={y} width={w} height={h} rx={r} fill={f} />;

/** Голова Деда Мороза в координатах аватара (100×100): та же, что у стикера-аватара. */
function SantaHead() {
  return (
    <>
      <circle cx="50" cy="58" r="24" fill={PAPER3} />
      <path d="M25 58Q27 94 50 96Q73 94 75 58Q63 72 50 70Q37 72 25 58Z" fill="#fff" />
      <path d="M27 50Q28 18 54 15Q72 14 74 34L73 50Z" fill={RED} />
      <rect x="23" y="44" width="54" height="13" rx="6.5" fill="#fff" />
      <circle cx="77" cy="30" r="7" fill="#fff" />
      <Dot x={41} y={55} r={2.6} />
      <Dot x={59} y={55} r={2.6} />
      <circle cx="50" cy="63" r="4" fill={RED} fillOpacity=".55" stroke="none" />
      <path d="M40 68Q50 74 60 68Q50 79 40 68Z" fill="#fff" />
    </>
  );
}

function ReindeerHead() {
  return (
    <>
      <path d="M32 40L24 16M24 16L14 22M24 16L30 8M68 40L76 16M76 16L86 22M76 16L70 8" stroke={GOLD} strokeOpacity="1" strokeWidth="5" fill="none" />
      <ellipse cx="22" cy="46" rx="9" ry="5" fill={EDGE} transform="rotate(-25 22 46)" />
      <ellipse cx="78" cy="46" rx="9" ry="5" fill={EDGE} transform="rotate(25 78 46)" />
      <path d="M28 44Q50 30 72 44L68 78Q50 92 32 78Z" fill={PAPER3} />
      <ellipse cx="50" cy="74" rx="15" ry="11" fill={PAPER} />
      <circle cx="50" cy="71" r="6" fill={RED} />
      <Dot x={41} y={55} r={2.6} />
      <Dot x={59} y={55} r={2.6} />
    </>
  );
}

function Envelope({ x, y, w, h, r = 7 }: { x: number; y: number; w: number; h: number; r?: number }) {
  const cx = x + w / 2;
  return (
    <>
      <rect x={x} y={y} width={w} height={h} rx={r} fill={PAPER} />
      <Ln d={`M${x + 2} ${y + 3}L${cx} ${y + h * 0.56}L${x + w - 2} ${y + 3}`} />
      <Ln d={`M${x + 2} ${y + h - 3}L${x + w * 0.38} ${y + h * 0.5}M${x + w - 2} ${y + h - 3}L${x + w * 0.62} ${y + h * 0.5}`} />
    </>
  );
}

function Seal({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <>
      <circle cx={x} cy={y} r={r} fill={RED} />
      <circle cx={x} cy={y} r={r * 0.72} fill="none" stroke={RED2} strokeOpacity=".9" strokeWidth={Math.max(1.5, r / 8)} />
      <Star x={x} y={y} s={r / 44} />
    </>
  );
}

function Bulb({ x, y, f }: { x: number; y: number; f: string }) {
  return (
    <>
      <rect x={x - 4} y={y - 1} width="8" height="7" rx="1.5" fill={EDGE} />
      <path d={`M${x - 6} ${y + 6}Q${x - 9} ${y + 22} ${x} ${y + 25}Q${x + 9} ${y + 22} ${x + 6} ${y + 6}Z`} fill={f} />
    </>
  );
}

const Silhouette = ({ x, y }: { x: number; y: number }) => (
  <g fill={PAPER3} fillOpacity=".55" stroke={INK} strokeOpacity=".35" strokeDasharray="5 4" strokeWidth="2">
    <circle cx={x} cy={y} r="11" />
    <path d={`M${x - 18} ${y + 46}Q${x - 18} ${y + 16} ${x} ${y + 16}Q${x + 18} ${y + 16} ${x + 18} ${y + 46}Z`} />
  </g>
);

// ---------- сцены ----------
type Scene = { w: number; h: number; big: boolean; art: ReactNode };

function avatarCircle(id: string, bg: string, tx: number, ty: number, body: ReactNode) {
  return (
    <g transform={`translate(${tx} ${ty}) scale(.8)`}>
      <clipPath id={id}><circle cx="50" cy="50" r="50" /></clipPath>
      <circle cx="50" cy="50" r="50" fill={bg} />
      <g clipPath={`url(#${id})`}>{body}</g>
    </g>
  );
}

const SCENES: Record<IlluName, Scene> = {
  pair: {
    w: 280, h: 160, big: true,
    art: (
      <>
        {avatarCircle('illu-pair-l', GREEN, 8, 48, <SantaHead />)}
        {avatarCircle('illu-pair-r', SKY, 192, 48, <ReindeerHead />)}
        <Sh x={140} y={146} rx={46} ry={5} />
        <g transform="rotate(-5 140 108)">
          <Envelope x={96} y={80} w={88} h={56} />
          <Seal x={140} y={114} r={10} />
        </g>
        <circle cx="140" cy="44" r="20" fill={GOLD} />
        <path d="M132 38Q132 29 140 29Q149 29 149 37Q149 43 140 46V50" fill="none" stroke={INK} strokeOpacity="1" strokeWidth="4" />
        <Dot x={140} y={58} r={2.8} />
        <Hi d="M127 40Q129 32 136 29" />
        <Sp x={96} y={34} s={1.1} />
        <Sp x={190} y={30} s={0.9} />
        <Sp x={140} y={12} s={0.7} />
        <Ln d="M92 86Q96 84 98 88" />
      </>
    ),
  },
  'stage-open': {
    w: 64, h: 64, big: false,
    art: (
      <>
        <Envelope x={6} y={12} w={52} h={44} r={6} />
        <Rect x={46} y={14} w={9} h={9} r={2} f={GREEN} />
        {[18, 32, 46].map((cx) => <circle key={cx} cx={cx} cy={45} r="5.5" fill={PAPER2} strokeDasharray="2.5 2.5" />)}
      </>
    ),
  },
  'stage-drawn': {
    w: 64, h: 64, big: false,
    art: (
      <>
        <Envelope x={6} y={12} w={52} h={44} r={6} />
        <Seal x={32} y={34} r={11} />
      </>
    ),
  },
  'stage-revealed': {
    w: 64, h: 64, big: false,
    art: (
      <>
        <Rect x={12} y={34} w={40} h={22} r={3} f={RED} />
        <Rect x={29} y={34} w={6} h={22} f={GOLD} />
        <g transform="rotate(-18 10 32)">
          <Rect x={10} y={22} w={44} h={10} r={3} f={RED2} />
          <Rect x={29} y={22} w={6} h={10} f={GOLD} />
        </g>
        <Sp x={24} y={14} s={1.1} />
        <Sp x={42} y={8} s={0.9} />
        <Sp x={52} y={20} s={0.7} />
        <Sp x={34} y={22} s={0.6} />
      </>
    ),
  },
  'empty-groups': {
    w: 160, h: 160, big: true,
    art: (
      <>
        <Silhouette x={34} y={42} />
        <Silhouette x={80} y={24} />
        <Silhouette x={126} y={42} />
        <Sh x={80} y={150} rx={56} ry={6} />
        <Envelope x={26} y={84} w={108} h={62} r={8} />
        <Seal x={80} y={118} r={9} />
        <Sp x={18} y={20} s={0.9} />
        <Sp x={144} y={16} s={0.7} />
      </>
    ),
  },
  'santa-search': {
    w: 140, h: 140, big: true,
    art: (
      <>
        <Sh x={62} y={134} rx={46} ry={5} />
        <path d="M18 138Q20 106 60 104Q100 106 102 138Z" fill={RED} />
        <g transform="translate(14 20) scale(.96)"><SantaHead /></g>
        <circle cx="106" cy="58" r="21" fill={SKY} fillOpacity=".45" />
        <path d="M121 73L134 90" stroke={GOLD} strokeOpacity="1" strokeWidth="9" fill="none" />
        <circle cx="106" cy="58" r="21" fill="none" stroke={GOLD} strokeOpacity="1" strokeWidth="6" />
        <Hi d="M94 52Q98 44 108 42" />
        <Sp x={20} y={30} s={1} />
        <Sp x={126} y={24} s={0.8} />
      </>
    ),
  },
  'gift-wrapped': {
    w: 140, h: 140, big: true,
    art: (
      <>
        <Sh x={70} y={130} rx={48} ry={6} />
        <Rect x={26} y={66} w={88} h={60} r={6} f={RED} />
        <Rect x={20} y={48} w={100} h={24} r={7} f={RED2} />
        <Rect x={63} y={48} w={14} h={78} f={GOLD} />
        <path d="M70 48Q44 12 36 30Q36 46 70 48Z" fill={GOLD} />
        <path d="M70 48Q96 12 104 30Q104 46 70 48Z" fill={GOLD} />
        <circle cx="70" cy="46" r="8" fill={GOLD} />
        <Ln d="M66 52L56 70M74 52L84 70" />
        <Hi d="M30 58H58" />
        <Sp x={18} y={28} s={1} />
        <Sp x={122} y={24} s={0.8} />
        <Sp x={126} y={96} s={0.6} />
      </>
    ),
  },
  'gift-open': {
    w: 140, h: 140, big: true,
    art: (
      <>
        <Sh x={70} y={130} rx={48} ry={6} />
        <Rect x={28} y={76} w={84} h={50} r={6} f={RED} />
        <ellipse cx="70" cy="76" rx="42" ry="8" fill={RED3} />
        <Rect x={63} y={78} w={14} h={48} f={GOLD} />
        <path d="M70 66V34M52 68L40 42M88 68L100 42" stroke={GOLD} strokeOpacity="1" strokeWidth="4" fill="none" />
        <circle cx="70" cy="58" r="11" fill={SKY} />
        <Hi d="M64 54Q66 49 72 48" w={2.5} />
        <g transform="rotate(-26 30 50)">
          <Rect x={8} y={30} w={90} h={22} r={7} f={RED2} />
          <Rect x={46} y={30} w={14} h={22} f={GOLD} />
        </g>
        <Sp x={70} y={22} s={1.4} />
        <Sp x={104} y={36} s={0.9} />
        <Sp x={124} y={70} s={0.7} />
      </>
    ),
  },
  'chat-empty': {
    w: 120, h: 120, big: true,
    art: (
      <>
        <Sh x={60} y={112} rx={40} ry={4} />
        <path d="M24 18H66Q82 18 82 34Q82 50 66 50H40L22 62L26 50Q10 48 10 34Q10 18 24 18Z" fill={PAPER} />
        <Ln d="M24 30H62M24 38H48" />
        <path d="M54 56H96Q110 56 110 72Q110 88 96 88H92L100 102L80 88H54Q40 88 40 72Q40 56 54 56Z" fill={RED} />
        <Dot x={62} y={72} r={4.2} f={PAPER} />
        <Dot x={76} y={72} r={4.2} f={PAPER} />
        <Dot x={90} y={72} r={4.2} f={PAPER} />
        <Sp x={104} y={22} s={0.8} />
      </>
    ),
  },
  'seal-closed': {
    w: 160, h: 160, big: true,
    art: (
      <>
        <Sh x={80} y={148} rx={62} ry={6} />
        <Envelope x={20} y={42} w={120} h={92} r={8} />
        <Rect x={112} y={50} w={20} h={24} r={2} f={GOLD} />
        <Ln d="M117 58H127M117 64H127M117 70H124" />
        <path d="M70 112Q68 128 74 126Q79 123 77 112Z" fill={RED} />
        <Seal x={80} y={94} r={22} />
        <Hi d="M66 86Q70 77 82 76" />
        <Sp x={26} y={26} s={1.1} />
        <Sp x={136} y={22} s={0.9} />
        <Sp x={82} y={16} s={0.7} />
      </>
    ),
  },
  'garland-broken': {
    w: 140, h: 140, big: true,
    art: (
      <>
        <g fill="none" stroke={GREEN} strokeOpacity="1" strokeWidth="3">
          <path d="M4 22Q30 54 62 50M62 50L68 45M62 50L69 53" />
          <path d="M136 18Q112 48 92 44M92 44L86 39M92 44L85 48" />
          <path d="M92 44Q98 66 90 82" strokeWidth="2.5" />
        </g>
        <Bulb x={17} y={36} f={RED} />
        <Bulb x={34} y={46} f={GOLD} />
        <Bulb x={117} y={37} f={RED} />
        <Bulb x={90} y={82} f={SKY} />
        <Sp x={77} y={47} s={1.1} />
        <Sp x={78} y={36} s={0.6} />
        <Hi d="M85 94Q85 98 89 100" w={2.5} />
        <Ln d="M20 120H120" dash="3 6" />
      </>
    ),
  },
  'return-to-sender': {
    w: 140, h: 140, big: true,
    art: (
      <>
        <Sh x={70} y={124} rx={48} ry={5} />
        <g transform="rotate(-7 70 78)">
          <Envelope x={22} y={46} w={96} h={64} />
          <rect x="28" y="52" width="84" height="52" rx="4" fill="none" strokeDasharray="4 3" style={{ strokeOpacity: 'var(--d)' }} strokeWidth="2" />
          <Ln d="M38 86H70M38 94H62" />
          <g fill="none" stroke={RED} strokeOpacity="1">
            <circle cx="100" cy="90" r="17" strokeWidth="3" />
            <circle cx="100" cy="90" r="12.500" strokeWidth="1.500" />
            <path d="M94 94H104Q110 94 110 88Q110 82 104 82H92M96 78L91 82L96 86" strokeWidth="2.500" />
          </g>
        </g>
        <Ln d="M8 128Q30 138 56 128" dash="3 5" />
        <Sp x={20} y={28} s={0.8} />
      </>
    ),
  },
  'lost-reindeer': {
    w: 160, h: 160, big: true,
    art: (
      <>
        <Sh x={80} y={156} rx={56} ry={5} />
        <path d="M58 40L46 12M46 12L32 20M46 12L48 2M102 40L114 12M114 12L128 20M114 12L112 2" stroke={GOLD} strokeOpacity="1" strokeWidth="6" fill="none" />
        <ellipse cx="46" cy="50" rx="10" ry="6" fill={EDGE} transform="rotate(-28 46 50)" />
        <ellipse cx="114" cy="50" rx="10" ry="6" fill={EDGE} transform="rotate(28 114 50)" />
        <path d="M48 52Q80 34 112 52L106 90Q80 112 54 90Z" fill={PAPER3} />
        <ellipse cx="80" cy="92" rx="19" ry="14" fill={PAPER} />
        <circle cx="80" cy="88" r="6.500" fill={RED} />
        <Dot x={64} y={68} r={3.400} />
        <Dot x={96} y={68} r={3.400} />
        <Ln d="M57 59L71 64M103 59L89 64" w={2.500} />
        <g transform="rotate(-4 80 128)">
          <path d="M34 108L64 102L96 108L126 102V150L96 156L64 150L34 156Z" fill={PAPER2} />
          <Ln d="M64 102V150M96 108V156" />
          <path d="M100 122L112 134M112 122L100 134" stroke={RED} strokeOpacity="1" strokeWidth="4" fill="none" />
          <Ln d="M42 144Q62 118 80 136T100 128" dash="3 4" />
        </g>
        <ellipse cx="44" cy="108" rx="9" ry="6.500" fill={EDGE} />
        <ellipse cx="118" cy="106" rx="9" ry="6.500" fill={EDGE} />
        <Sp x={24} y={50} s={0.9} />
        <Sp x={140} y={44} s={0.7} />
      </>
    ),
  },
  'santa-bag': {
    w: 160, h: 160, big: true,
    art: (
      <>
        <Sh x={80} y={154} rx={58} ry={6} />
        <IdeaIconInline name="mug" x={30} y={12} size={48} rotate={-14} />
        <IdeaIconInline name="book" x={62} y={2} size={52} rotate={4} />
        <IdeaIconInline name="gamepad" x={96} y={16} size={46} rotate={14} />
        <path d="M38 152Q16 118 32 84Q40 66 62 62H98Q120 66 128 84Q144 118 122 152Z" fill={RED} />
        <Rect x={54} y={56} w={52} h={13} r={6} f={GOLD} />
        <path d="M104 60Q118 50 124 62Q112 68 104 64Z" fill={GOLD} />
        <Hi d="M44 100Q42 120 52 138" />
        <Star x={82} y={114} s={0.8} />
        <Sp x={26} y={60} s={0.9} />
        <Sp x={140} y={50} s={0.8} />
      </>
    ),
  },
  'empty-sleigh': {
    w: 120, h: 120, big: true,
    art: (
      <>
        <Sh x={60} y={108} rx={50} ry={5} />
        <path d="M10 92Q30 102 100 98Q116 98 112 80" fill="none" stroke={INK} strokeWidth="9" />
        <path d="M10 92Q30 102 100 98Q116 98 112 80" fill="none" stroke={GOLD} strokeOpacity="1" strokeWidth="5" />
        <Ln d="M32 84V95M84 85V97" w={3} />
        <path d="M18 52H100Q106 70 92 84H30Q14 74 18 52Z" fill={RED} />
        <path d="M18 52Q58 40 100 52Q58 62 18 52Z" fill={RED3} />
        <path d="M100 52Q114 50 112 34" fill="none" stroke={INK} strokeWidth="8" />
        <path d="M100 52Q114 50 112 34" fill="none" stroke={GOLD} strokeOpacity="1" strokeWidth="4" />
        <Hi d="M26 66Q28 76 36 80" />
        <Sp x={60} y={26} s={0.9} />
      </>
    ),
  },
  'elf-curator': {
    w: 96, h: 96, big: false,
    art: (
      <>
        <path d="M22 96Q22 70 48 70Q74 70 74 96Z" fill={GREEN} />
        <path d="M32 71L40 80L48 72L56 80L64 71Z" fill={RED} />
        <path d="M30 50L15 41L30 60Z" fill={PAPER3} />
        <path d="M66 50L81 41L66 60Z" fill={PAPER3} />
        <circle cx="48" cy="52" r="19" fill={PAPER3} />
        <path d="M28 44Q30 18 54 10L62 20Q70 28 68 44Z" fill={GREEN} />
        <circle cx="58" cy="9" r="5.500" fill={GOLD} />
        <rect x="27" y="40" width="42" height="8" rx="4" fill={RED} />
        <Dot x={41} y={55} r={2.300} />
        <Dot x={55} y={55} r={2.300} />
        <path d="M42 61Q48 66 54 61" fill="none" />
        <g transform="rotate(30 76 74)">
          <rect x="72" y="52" width="8" height="26" rx="1.500" fill={GOLD} />
          <rect x="72" y="49" width="8" height="5" rx="1.500" fill={RED} />
          <path d="M72 78H80L76 88Z" fill={PAPER} />
          <path d="M74.500 84H77.500L76 88Z" fill={INK} stroke="none" />
        </g>
        <circle cx="72" cy="76" r="5" fill={PAPER3} />
      </>
    ),
  },
  'quiz-1': {
    w: 72, h: 72, big: false,
    art: (
      <>
        <Star x={36} y={40} s={0.95} />
        <Hi d="M19 33L29 31" w={2.500} />
        <Sp x={10} y={12} s={0.8} />
        <Sp x={62} y={14} s={0.6} />
      </>
    ),
  },
  'quiz-2': {
    w: 72, h: 72, big: false,
    art: (
      <g transform="rotate(-10 36 36)">
        <path d="M6 20H66V30Q58 36 66 42V54H6V42Q14 36 6 30Z" fill={GOLD} />
        <path d="M48 21V53" fill="none" strokeDasharray="2 3" />
        <Star x={26} y={37} s={0.38} />
        <path d="M53 30H61M53 37H61M53 44H59" fill="none" />
      </g>
    ),
  },
  'quiz-3': {
    w: 72, h: 72, big: false,
    art: (
      <>
        <Rect x={16} y={34} w={40} h={28} r={3} f={SKY} />
        <Rect x={12} y={26} w={48} h={11} r={3} f={GOLD} />
        <Rect x={33} y={26} w={6} h={36} f={RED} />
        <path d="M36 26Q26 12 22 20Q24 26 36 26Z" fill={RED} />
        <path d="M36 26Q46 12 50 20Q48 26 36 26Z" fill={RED} />
        <g fill="none" stroke={RED} strokeOpacity="1" strokeWidth="5">
          <circle cx="36" cy="38" r="29" />
          <path d="M15 59L57 17" />
        </g>
      </>
    ),
  },
  'quiz-4': {
    w: 72, h: 72, big: false,
    art: (
      <>
        <path d="M20 62V34Q20 14 36 14Q52 14 52 34V62Z" fill={RED} />
        <path d="M20 42Q6 42 9 28Q12 21 20 28Z" fill={RED} />
        <Rect x={18} y={54} w={36} h={12} r={4} f={PAPER} />
        <path d="M36 27L42 37L36 47L30 37Z" fill={GOLD} />
        <Hi d="M27 28Q28 22 34 19" w={2.500} />
        <Sp x={60} y={16} s={0.7} />
      </>
    ),
  },
  'santa-silhouette': {
    w: 100, h: 100, big: false,
    art: null, // рисуется отдельно (без обводки)
  },
};

function SilhouetteArt() {
  return (
    <>
      <circle cx="50" cy="50" r="48" fill="#17346a" stroke={GOLD} strokeWidth="3" strokeOpacity=".7" />
      <g fill="#0a1630">
        <path d="M27 50Q28 18 54 15Q72 14 74 34L73 50Z" />
        <rect x="23" y="44" width="54" height="13" rx="6.500" />
        <circle cx="77" cy="30" r="7" />
        <circle cx="50" cy="60" r="20" />
      </g>
      <path d="M28 66Q30 90 50 92Q70 90 72 66Q62 78 50 76Q38 78 28 66Z" fill="#2b5aa0" />
      <path d="M43 58Q43 50 50 50Q58 50 58 57Q58 62 50 65V69" fill="none" stroke={GOLD} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="50" cy="77" r="3.200" fill={GOLD} />
    </>
  );
}

/** Размеры по умолчанию (ширина × высота) — из таблицы 4.2. */
const DEFAULT_SIZE: Record<IlluName, number> = {
  pair: 280, 'stage-open': 64, 'stage-drawn': 64, 'stage-revealed': 64, 'empty-groups': 160, 'santa-search': 140, 'gift-wrapped': 140,
  'gift-open': 140, 'chat-empty': 120, 'seal-closed': 160, 'garland-broken': 140, 'return-to-sender': 140, 'lost-reindeer': 160,
  'santa-bag': 160, 'empty-sleigh': 120, 'elf-curator': 96, 'quiz-1': 72, 'quiz-2': 72, 'quiz-3': 72, 'quiz-4': 72, 'santa-silhouette': 36,
};

export const ILLU_NAMES = Object.keys(SCENES) as IlluName[];

/**
 * Единая точка входа для иллюстраций. `size`: число — ширина (высота по пропорции сцены) или `{ width, height }`.
 * `halo` — подложка-ореол 1,4× для тёмного фона (4.1). Всё `aria-hidden`: смысл передаётся текстом рядом.
 */
export function Illu({ name, size, halo }: { name: IlluName; size?: number | { width: number; height: number }; halo?: boolean }) {
  const sc = SCENES[name] ?? SCENES['stage-drawn'];
  const w = typeof size === 'number' ? size : size?.width ?? DEFAULT_SIZE[name];
  const h = typeof size === 'object' ? size.height : undefined;
  const style: CSSProperties = { display: 'block', position: 'relative', width: w, maxWidth: '100%', margin: '0 auto', lineHeight: 0, aspectRatio: `${sc.w} / ${sc.h}` };
  if (h) style.height = h;
  if (name === 'return-to-sender') { style.opacity = 0.85; style.filter = 'grayscale(.3)'; }
  const body = name === 'santa-silhouette'
    ? <SilhouetteArt />
    : (
      <g {...(sc.big ? { stroke: INK, strokeOpacity: 0.12, strokeWidth: 3 } : { stroke: INK, strokeOpacity: 1, strokeWidth: 2 })} strokeLinejoin="round" strokeLinecap="round" style={dim(sc.big ? 0.32 : 1)}>
        {sc.art}
      </g>
    );
  return (
    <span className="illu-slot" data-illu={name} aria-hidden="true" style={style}>
      {halo && <span style={{ position: 'absolute', inset: '-20%', background: 'radial-gradient(closest-side, rgba(242,193,78,.25), transparent)', pointerEvents: 'none' }} />}
      <svg viewBox={`0 0 ${sc.w} ${sc.h}`} width="100%" height="100%" focusable="false" style={{ position: 'relative', display: 'block' }}>{body}</svg>
    </span>
  );
}

// Витрина для dev: открыть любой экран с ?illu=all — поверх страницы рисуются все сцены и все значки идей.
if (import.meta.env?.DEV && typeof window !== 'undefined' && window.location.search.includes('illu=all')) {
  void import('./IlluGallery').then((m) => m.mountIlluGallery());
}

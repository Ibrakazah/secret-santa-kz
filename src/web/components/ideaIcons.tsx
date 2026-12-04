// Набор значков идей 64×64 в стиле «стикер» (DESIGN-BRIEF, 4.1 и 4.3): обводка 2px #2a1c18, заливки из палитры иллюстраций.
// Рисунки — фрагменты без собственной обводки: её задаёт обёртка (в больших сценах она тоньше и бледнее).
import type { CSSProperties, ReactNode } from 'react';
import { IDEA_ICON_KEYS, ideaBadgeBg, ideaLetter, ideaRotation, ideaTint, type IdeaIconKey, type IdeaIconPick } from '../lib/ideaIcon';

const R = '#b3263f', G = '#f2c14e', P = '#2f8f5b', B = '#7fb4ff', W = '#f8f0de', N = '#fffaf0', E = '#dcc9a3', Tn = '#efe3c6', D = '#8f1c31', K = '#8a5a1c', I = '#2a1c18';

/** Трубка: тёмный контур и цветная жила — для ручек, проводов, стеблей. */
const T = ({ d, c, w = 3 }: { d: string; c: string; w?: number }) => (
  <>
    <path d={d} fill="none" strokeWidth={w + 4} />
    <path d={d} fill="none" stroke={c} strokeOpacity="1" strokeWidth={w} />
  </>
);
/** Блик: белая дуга 60%. */
const H = ({ d }: { d: string }) => <path d={d} fill="none" stroke="#fff" strokeOpacity=".6" strokeWidth="2.5" />;
/** Тонкая внутренняя линия. */
const L = ({ d, w = 2 }: { d: string; w?: number }) => <path d={d} fill="none" strokeWidth={w} />;
const C = ({ x, y, r, f }: { x: number; y: number; r: number; f: string }) => <circle cx={x} cy={y} r={r} fill={f} />;
const Rc = ({ x, y, w, h, f, r = 0 }: { x: number; y: number; w: number; h: number; f: string; r?: number }) => <rect x={x} y={y} width={w} height={h} rx={r} fill={f} />;
const Pa = ({ d, f }: { d: string; f: string }) => <path d={d} fill={f} />;

/** Пятиконечная звезда с центром (32,34): общая для значков и сцен. */
export const STAR_D = 'M32 8L38.8 24.7L56.7 26L42.9 37.6L47.3 55L32 45.5L16.7 55L21.1 37.6L7.3 26L25.2 24.7Z';

const ART: Record<IdeaIconKey, ReactNode> = {
  mug: <><Pa d="M14 22H44V42Q44 54 32 54H26Q14 54 14 42Z" f={R} /><T d="M44 28H49Q55 28 55 36Q55 44 45 44" c={R} /><ellipse cx="29" cy="22" rx="15" ry="3" fill={K} /><H d="M19 30V42" /><L d="M23 6Q19 11 23 15M31 6Q27 11 31 15" /></>,
  teapot: <><T d="M13 32Q4 32 6 42Q8 48 14 46" c={G} /><Pa d="M45 34L56 26L58 30L47 42Z" f={P} /><ellipse cx="29" cy="38" rx="17" ry="14" fill={P} /><Pa d="M20 25Q29 16 38 25Z" f={G} /><C x={29} y={17} r={3} f={R} /><Rc x={18} y={50} w={22} h={5} r={2} f={G} /><H d="M18 34Q19 28 24 27" /></>,
  'coffee-beans': <><ellipse cx="24" cy="28" rx="13" ry="18" fill={K} transform="rotate(-35 24 28)" /><L d="M14 40Q26 28 34 16" /><ellipse cx="43" cy="42" rx="11" ry="15" fill={D} transform="rotate(25 43 42)" /><L d="M36 54Q44 44 48 30" /></>,
  'french-press': <><Rc x={16} y={18} w={26} h={34} r={4} f={B} /><Rc x={18} y={32} w={22} h={18} f={K} /><T d="M42 24Q54 24 54 34Q54 44 42 44" c={R} /><Rc x={14} y={13} w={30} h={6} r={3} f={R} /><L d="M29 4V13" /><C x={29} y={5} r={3} f={R} /><Rc x={14} y={50} w={30} h={5} r={2} f={R} /><H d="M20 24V30" /></>,
  book: <><Rc x={14} y={8} w={34} h={46} r={3} f={R} /><Rc x={14} y={8} w={7} h={46} f={D} /><Rc x={26} y={16} w={16} h={10} r={2} f={G} /><L d="M26 36H42M26 42H38" /><Rc x={16} y={54} w={34} h={4} r={1.5} f={W} /></>,
  'books-stack': <><Rc x={8} y={40} w={48} h={13} r={2} f={B} /><L d="M16 40V53M20 40V53" /><Rc x={12} y={27} w={42} h={13} r={2} f={G} /><L d="M20 27V40" /><Rc x={6} y={14} w={46} h={13} r={2} f={R} /><L d="M14 14V27M18 14V27" /></>,
  notebook: <><Rc x={14} y={8} w={36} h={48} r={4} f={G} /><Rc x={24} y={16} w={20} h={14} r={2} f={W} /><L d="M28 22H40M28 26H36" /><path d="M9 16H18M9 26H18M9 36H18M9 46H18" strokeWidth="3.5" fill="none" /></>,
  pen: <g transform="rotate(40 32 32)"><Rc x={26} y={4} w={12} h={34} r={4} f={R} /><Rc x={26} y={32} w={12} h={5} f={G} /><Pa d="M26 37H38L32 58Z" f={G} /><L d="M32 44V50" /></g>,
  brush: <g transform="rotate(38 32 32)"><Rc x={28} y={26} w={8} h={34} r={4} f={G} /><Rc x={27} y={18} w={10} h={10} f={E} /><Pa d="M27 18Q26 4 32 2Q38 4 37 18Z" f={B} /></g>,
  palette: <><Pa d="M32 8C16 8 6 20 6 32C6 46 18 56 30 56C36 56 36 50 34 46C32 42 36 38 42 40C54 44 58 36 58 30C58 18 46 8 32 8Z" f={W} /><C x={19} y={28} r={5} f={R} /><C x={29} y={18} r={5} f={G} /><C x={43} y={20} r={5} f={P} /><C x={49} y={32} r={4.5} f={B} /><ellipse cx="22" cy="44" rx="4" ry="3" fill={N} /></>,
  yarn: <><T d="M44 50Q54 54 56 44" c={R} w={2} /><C x={30} y={34} r={21} f={R} /><L d="M14 26Q30 40 46 22M11 38Q30 52 49 34M20 18Q34 30 44 17" /><H d="M18 24Q22 16 30 14" /></>,
  camera: <><Pa d="M20 18L24 10H40L44 18Z" f={E} /><Rc x={6} y={18} w={52} h={34} r={7} f={R} /><C x={32} y={35} r={13} f={W} /><C x={32} y={35} r={8} f={B} /><Rc x={46} y={22} w={8} h={5} r={1.5} f={G} /><H d="M28 32Q30 29 34 30" /></>,
  headphones: <><T d="M12 38V30C12 14 22 8 32 8C42 8 52 14 52 30V38" c={R} w={4} /><Rc x={8} y={36} w={12} h={18} r={5} f={G} /><Rc x={44} y={36} w={12} h={18} r={5} f={G} /></>,
  gamepad: <><Pa d="M16 22H48Q58 22 60 34L60 44Q58 52 52 50Q46 48 44 42H20Q18 48 12 50Q6 52 4 44L4 34Q6 22 16 22Z" f={R} /><path d="M18 30V38M14 34H22" stroke={W} strokeOpacity="1" strokeWidth="3" fill="none" /><C x={44} y={29} r={2.8} f={G} /><C x={50} y={34} r={2.8} f={W} /><C x={44} y={39} r={2.8} f={B} /></>,
  dice: <><rect x="8" y="10" width="34" height="34" rx="8" fill={W} transform="rotate(-12 25 27)" /><g transform="rotate(-12 25 27)"><C x={17} y={19} r={3} f={R} /><C x={25} y={27} r={3} f={R} /><C x={33} y={35} r={3} f={R} /></g><rect x="36" y="34" width="20" height="20" rx="6" fill={R} transform="rotate(14 46 44)" /><C x={42} y={40} r={2.3} f={W} /><C x={50} y={48} r={2.3} f={W} /></>,
  puzzle: <><C x={23} y={20} r={6} f={G} /><C x={40} y={39} r={6} f={G} /><Rc x={8} y={24} w={32} h={30} r={3} f={G} /><Rc x={17} y={21} w={12} h={6} f={G} /><Rc x={37} y={33} w={6} h={12} f={G} /><g transform="rotate(14 50 14)"><Rc x={40} y={6} w={18} h={18} r={3} f={B} /></g></>,
  speaker: <><Rc x={14} y={6} w={36} h={52} r={8} f={R} /><C x={32} y={20} r={6} f={W} /><C x={32} y={41} r={12} f={W} /><C x={32} y={41} r={6} f={D} /></>,
  powerbank: <><Rc x={16} y={8} w={32} h={48} r={7} f={B} /><C x={24} y={16} r={2} f={W} /><C x={32} y={16} r={2} f={W} /><C x={40} y={16} r={2} f={W} /><Pa d="M36 25L24 41H31L28 52L41 35H33Z" f={G} /></>,
  cable: <><T d="M8 52C8 36 24 44 24 28S44 36 44 16" c={R} w={4} /><Rc x={38} y={4} w={12} h={10} r={2} f={G} /><Rc x={2} y={50} w={12} h={9} r={2} f={G} /></>,
  lamp: <><T d="M24 52V34L40 20" c={P} w={3} /><Rc x={12} y={52} w={24} h={6} r={3} f={G} /><Pa d="M36 22L46 6L60 18Z" f={R} /><C x={47} y={24} r={3} f={G} /></>,
  candle: <><Pa d="M14 52H50L46 59H18Z" f={R} /><Rc x={22} y={26} w={20} h={28} r={3} f={W} /><Pa d="M32 5Q41 15 32 24Q23 15 32 5Z" f={G} /><L d="M32 24V27" /><H d="M26 32V46" /></>,
  blanket: <><Rc x={6} y={38} w={52} h={16} r={4} f={R} /><Rc x={10} y={25} w={44} h={14} r={4} f={G} /><Rc x={14} y={12} w={36} h={14} r={4} f={P} /><C x={16} y={46} r={1.8} f={W} /><C x={26} y={46} r={1.8} f={W} /><C x={36} y={46} r={1.8} f={W} /><C x={46} y={46} r={1.8} f={W} /></>,
  plant: <><Pa d="M32 36Q16 34 14 16Q30 16 32 36Z" f={P} /><Pa d="M32 36Q48 32 50 12Q34 14 32 36Z" f={P} /><Pa d="M32 36Q25 20 32 5Q39 20 32 36Z" f={P} /><Pa d="M18 38H46L42 57H22Z" f={R} /><Rc x={16} y={34} w={32} h={6} r={2} f={D} /></>,
  socks: <><Pa d="M22 6H40V32L52 40Q58 46 52 52Q46 57 40 52L22 40Z" f={R} /><Rc x={20} y={6} w={22} h={10} r={2} f={W} /><Pa d="M45 44Q51 42 53 47Q51 53 46 53Z" f={G} /><L d="M26 22H38M26 28H38" /></>,
  scarf: <><Rc x={34} y={22} w={14} h={34} r={3} f={R} /><path d="M34 36H48M34 44H48" stroke={G} strokeOpacity="1" strokeWidth="3" /><L d="M37 56V61M41 56V61M45 56V61" /><Rc x={8} y={12} w={48} h={14} r={7} f={R} /><L d="M20 14V24M28 14V24" /></>,
  mittens: <><Pa d="M16 56V30Q16 12 30 12Q44 12 44 30V56Z" f={R} /><Pa d="M16 36Q6 36 8 26Q10 21 16 25Z" f={R} /><Rc x={14} y={48} w={32} h={10} r={3} f={W} /><Pa d="M30 22L35 30L30 38L25 30Z" f={G} /></>,
  hat: <><Pa d="M12 40Q12 12 32 12Q52 12 52 40Z" f={R} /><Rc x={10} y={38} w={44} h={12} r={5} f={W} /><C x={32} y={10} r={7} f={W} /><L d="M24 16V36M32 14V36M40 16V36" /></>,
  perfume: <><Rc x={16} y={26} w={32} h={29} r={8} f={B} /><Rc x={26} y={18} w={12} h={10} f={E} /><Rc x={23} y={8} w={18} h={10} r={3} f={G} /><C x={32} y={41} r={6} f={W} /><H d="M21 34V46" /></>,
  cream: <><Rc x={10} y={30} w={44} h={25} r={6} f={W} /><Rc x={8} y={18} w={48} h={14} r={5} f={R} /><C x={32} y={43} r={6} f={P} /><H d="M14 38V48" /></>,
  soap: <><C x={50} y={14} r={7} f={B} /><C x={40} y={8} r={4} f={B} /><C x={57} y={26} r={3.5} f={B} /><rect x="6" y="24" width="44" height="26" rx="9" fill={P} transform="rotate(-8 28 37)" /><H d="M14 32Q18 28 26 28" /></>,
  chocolate: <><Rc x={10} y={10} w={44} h={44} r={4} f={K} /><L d="M10 24H54M10 38H54M25 10V54M40 10V54" /><Pa d="M10 38L18 34L26 38L34 34L42 38L50 34L54 38V54H10Z" f={R} /><path d="M10 46H54" stroke={G} strokeOpacity="1" strokeWidth="3" /></>,
  cookie: <><C x={32} y={32} r={23} f={G} /><C x={23} y={25} r={3.5} f={K} /><C x={39} y={22} r={3.5} f={K} /><C x={30} y={38} r={3.5} f={K} /><C x={43} y={40} r={3.5} f={K} /><C x={22} y={43} r={3} f={K} /><H d="M16 24Q19 16 27 12" /></>,
  honey: <><Rc x={14} y={20} w={36} h={36} r={9} f={G} /><Rc x={12} y={12} w={40} h={10} r={3} f={K} /><Rc x={20} y={30} w={24} h={16} r={3} f={W} /><Pa d="M32 33L36 35V39L32 41L28 39V35Z" f={G} /></>,
  'wine-glass': <><Pa d="M18 8H46Q48 26 32 32Q16 26 18 8Z" f={N} /><Pa d="M19 16H45Q45 26 32 30Q19 26 19 16Z" f={R} /><T d="M32 32V52" c={N} w={2} /><ellipse cx="32" cy="55" rx="11" ry="3.5" fill={N} /><H d="M22 12V18" /></>,
  ticket: <g transform="rotate(-8 32 32)"><Pa d="M6 20H58V28Q52 32 58 36V44H6V36Q12 32 6 28Z" f={G} /><path d="M42 21V43" strokeDasharray="2 3" fill="none" /><Pa d="M22 24L24 29L29 29.5L25 33L26 38L22 35.500L18 38L19 33L15 29.500L20 29Z" f={R} /></g>,
  'theater-mask': <><g transform="translate(14 10)"><Pa d="M16 8H44V30Q44 48 30 48Q16 48 16 30Z" f={R} /><C x={24} y={22} r={2.5} f={I} /><C x={36} y={22} r={2.5} f={I} /><L d="M23 40Q30 34 37 40" w={2.5} /></g><Pa d="M8 8H38V30Q38 48 23 48Q8 48 8 30Z" f={G} /><L d="M14 21Q18 17 22 21M24 21Q28 17 32 21" w={2.5} /><L d="M14 34Q23 43 32 34" w={2.5} /></>,
  map: <><Pa d="M6 14L22 8L42 14L58 8V50L42 56L22 50L6 56Z" f={W} /><Pa d="M22 8L42 14V56L22 50Z" f={Tn} /><L d="M22 8V50M42 14V56" /><path d="M12 44Q22 28 32 36T50 24" strokeDasharray="3 3" fill="none" /><path d="M46 20L54 28M54 20L46 28" stroke={R} strokeOpacity="1" strokeWidth="3" /></>,
  backpack: <><T d="M26 10Q32 1 38 10" c={R} w={3} /><Pa d="M14 22Q14 10 32 10Q50 10 50 22V54Q50 58 46 58H18Q14 58 14 54Z" f={G} /><Rc x={20} y={38} w={24} h={16} r={4} f={R} /><L d="M14 30Q32 38 50 30M20 45H44" /></>,
  watch: <><Rc x={24} y={3} w={16} h={58} r={4} f={R} /><C x={32} y={32} r={17} f={G} /><C x={32} y={32} r={12} f={N} /><L d="M32 32V23M32 32L39 36" w={2.5} /><C x={32} y={32} r={1.8} f={I} /></>,
  wallet: <><Rc x={8} y={16} w={48} h={38} r={7} f={R} /><L d="M8 26H56" /><Rc x={40} y={32} w={18} h={14} r={5} f={G} /><C x={47} y={39} r={2.5} f={N} /></>,
  keychain: <><Rc x={44} y={41} w={16} h={6} r={2} f={G} /><Rc x={52} y={47} w={3} h={5} f={G} /><C x={37} y={44} r={9} f={G} /><C x={37} y={44} r={3} f={N} /><T d="M10 24a13 13 0 1 0 26 0a13 13 0 1 0 -26 0" c={E} w={3} /><C x={23} y={24} r={3} f={R} /></>,
  frame: <><Rc x={8} y={8} w={48} h={48} r={3} f={G} /><Rc x={15} y={15} w={34} h={34} f={B} /><Pa d="M15 49L28 30L36 40L42 33L49 49Z" f={P} /><C x={41} y={24} r={4} f={W} /></>,
  vinyl: <><C x={38} y={32} r={22} f={I} /><circle cx="38" cy="32" r="15" fill="none" stroke={W} strokeOpacity=".3" /><C x={38} y={32} r={7} f={R} /><C x={38} y={32} r={2} f={N} /><Rc x={6} y={8} w={34} h={48} r={3} f={G} /><Rc x={12} y={16} w={22} h={14} r={2} f={R} /><L d="M12 40H30M12 46H26" /></>,
  star: <><Pa d={STAR_D} f={G} /><H d="M20 28L28 26" /></>,
  gift: <><Rc x={10} y={29} w={44} h={27} r={3} f={R} /><Rc x={6} y={21} w={52} h={12} r={3} f="#c33452" /><Rc x={28} y={21} w={8} h={35} f={G} /><Pa d="M32 21Q18 4 14 14Q14 22 32 21Z" f={G} /><Pa d="M32 21Q46 4 50 14Q50 22 32 21Z" f={G} /></>,
  // ----- дополнительные -----
  cd: <><C x={32} y={32} r={24} f={Tn} /><circle cx="32" cy="32" r="15" fill="none" stroke={G} strokeOpacity="1" strokeWidth="3" /><C x={32} y={32} r={5} f={N} /><H d="M14 24Q18 14 28 11" /></>,
  note: <><T d="M24 46V14L50 8V40" c={I} w={3} /><ellipse cx="18" cy="48" rx="9" ry="7" fill={R} /><ellipse cx="44" cy="42" rx="9" ry="7" fill={R} /><Pa d="M24 14L50 8V18L24 24Z" f={G} /></>,
  guitar: <g transform="rotate(-38 32 32)"><Rc x={29} y={2} w={6} h={28} r={1.5} f={K} /><Rc x={27} y={0} w={10} h={8} r={2} f={I} /><ellipse cx="32" cy="45" rx="16" ry="14" fill={R} /><ellipse cx="32" cy="28" rx="11" ry="10" fill={R} /><C x={32} y={40} r={5} f={I} /><L d="M32 18V46" w={1.5} /></g>,
  microphone: <><Pa d="M26 30L38 30L34 58H30Z" f={R} /><C x={32} y={20} r={13} f={N} /><L d="M22 16H42M21 24H43" /><Rc x={24} y={31} w={16} h={5} r={2} f={G} /></>,
  cezve: <><T d="M43 30L60 14" c={K} w={4} /><Pa d="M16 26H40L44 46Q44 52 38 52H18Q12 52 12 46Z" f={G} /><Pa d="M12 20H44L40 26H16Z" f={G} /><Pa d="M12 20L5 17L14 26Z" f={G} /><ellipse cx="28" cy="19" rx="14" ry="2.500" fill={K} /><H d="M18 32V44" /></>,
  box: <><Rc x={10} y={22} w={44} h={34} r={3} f={E} /><Rc x={8} y={14} w={48} h={11} r={2} f={K} /><Rc x={28} y={14} w={8} h={42} f={G} /><Rc x={14} y={38} w={11} h={8} r={1.5} f={N} /></>,
  leaf: <><Pa d="M8 56C6 28 24 8 56 8C58 38 42 58 8 56Z" f={P} /><L d="M8 56C22 40 34 28 48 16M26 38L26 26M36 30L44 36" /><H d="M18 30Q24 20 34 16" /></>,
  flower: <><T d="M32 40V60" c={P} w={3} /><C x={32} y={17} r={9} f={W} /><C x={45} y={27} r={9} f={W} /><C x={40} y={42} r={9} f={W} /><C x={24} y={42} r={9} f={W} /><C x={19} y={27} r={9} f={W} /><C x={32} y={32} r={8} f={G} /></>,
  joystick: <><Rc x={8} y={40} w={48} h={16} r={6} f={B} /><T d="M32 40V20" c={G} w={4} /><C x={32} y={16} r={10} f={R} /><C x={18} y={48} r={3} f={G} /><C x={46} y={48} r={3} f={W} /><H d="M28 12Q30 9 34 10" /></>,
  card: <><Rc x={6} y={14} w={52} h={36} r={6} f={B} /><Rc x={6} y={22} w={52} h={7} f={D} /><Rc x={13} y={36} w={13} h={8} r={2} f={G} /><L d="M32 38H50M32 44H44" /></>,
  mouse: <><Pa d="M32 6C20 6 14 14 14 26V38C14 50 22 58 32 58C42 58 50 50 50 38V26C50 14 44 6 32 6Z" f={W} /><L d="M14 28H50M32 6V28" /><Rc x={29} y={12} w={6} h={10} r={3} f={R} /></>,
  phone: <><Rc x={16} y={5} w={32} h={54} r={7} f={R} /><Rc x={20} y={12} w={24} h={36} r={3} f={N} /><Pa d="M32 20L34 26L40 26L35 30L37 36L32 32.500L27 36L29 30L24 26L30 26Z" f={G} /><C x={32} y={54} r={1.8} f={N} /></>,
  trophy: <><T d="M18 14H10Q10 26 20 28" c={G} w={3} /><T d="M46 14H54Q54 26 44 28" c={G} w={3} /><Pa d="M18 8H46V26Q46 40 32 42Q18 40 18 26Z" f={G} /><Rc x={28} y={42} w={8} h={8} f={G} /><Rc x={20} y={50} w={24} h={8} r={2} f={K} /><Pa d="M32 15L34 20L39 20L35 23L37 28L32 25L27 28L29 23L25 20L30 20Z" f={R} /></>,
  chess: <><Pa d="M16 8H22V14H28V8H36V14H42V8H48V24H44L46 46H18L20 24H16Z" f={R} /><Rc x={10} y={46} w={44} h={11} r={3} f={D} /><H d="M26 26L25 40" /></>,
  cube: <><Pa d="M32 6L56 18L32 30L8 18Z" f={G} /><Pa d="M8 18L32 30V58L8 46Z" f={R} /><Pa d="M56 18L32 30V58L56 46Z" f={B} /><L d="M20 12L44 24M44 12L20 24M16 24V52M24 28V56M40 28V56M48 24V52" /></>,
  medal: <><Pa d="M16 4H28L36 26H24Z" f={R} /><Pa d="M48 4H36L28 26H40Z" f={B} /><C x={32} y={41} r={16} f={G} /><circle cx="32" cy="41" r="10" fill="none" /><Pa d="M32 34L34 39L39 39L35 42L37 47L32 44L27 47L29 42L25 39L30 39Z" f={R} /></>,
  flag: <><Rc x={10} y={5} w={5} h={54} r={2.5} f={K} /><Rc x={15} y={8} w={40} h={28} f={N} /><Rc x={15} y={8} w={10} h={9.3} f={I} /><Rc x={35} y={8} w={10} h={9.3} f={I} /><Rc x={25} y={17.3} w={10} h={9.3} f={I} /><Rc x={45} y={17.3} w={10} h={9.3} f={I} /><Rc x={15} y={26.6} w={10} h={9.4} f={I} /><Rc x={35} y={26.6} w={10} h={9.4} f={I} /></>,
  bottle: <><Rc x={20} y={16} w={24} h={42} r={7} f={B} /><Rc x={24} y={5} w={16} h={11} r={3} f={R} /><L d="M20 28H28M20 36H28M20 44H28" /><H d="M38 24V40" /></>,
  lotus: <><Pa d="M32 46Q6 46 6 34Q20 30 32 46Z" f={W} /><Pa d="M32 46Q58 46 58 34Q44 30 32 46Z" f={W} /><Pa d="M32 46Q12 40 12 24Q28 26 32 46Z" f="#c33452" /><Pa d="M32 46Q52 40 52 24Q36 26 32 46Z" f="#c33452" /><Pa d="M32 46Q18 28 32 8Q46 28 32 46Z" f={R} /><L d="M10 53Q32 59 54 53" /></>,
  bicycle: <><T d="M4 42a10 10 0 1 0 20 0a10 10 0 1 0 -20 0" c={R} w={3} /><T d="M40 42a10 10 0 1 0 20 0a10 10 0 1 0 -20 0" c={R} w={3} /><T d="M14 42L28 42L36 24H46L50 42M28 42L22 24H36" c={G} w={3} /><L d="M17 22H27M42 20L48 24" w={3} /></>,
  goggles: <><T d="M10 29Q0 20 12 14H52Q64 20 54 29" c={G} w={3} /><ellipse cx="20" cy="34" rx="12" ry="10" fill={B} /><ellipse cx="44" cy="34" rx="12" ry="10" fill={B} /><L d="M32 34H32" w={4} /><H d="M13 31Q15 27 20 26M37 31Q39 27 44 26" /></>,
  snowflake: <><T d="M32 5V59M8.700 18.500L55.300 45.500M8.700 45.500L55.300 18.500" c={B} w={3} /><L d="M26 11L32 17L38 11M26 53L32 47L38 53" /><C x={32} y={32} r={6} f={W} /></>,
  flame: <><Pa d="M32 5C40 18 52 26 50 40C48 52 40 58 32 58C22 58 14 50 14 40C14 32 20 28 22 22C26 26 28 28 28 28C28 20 30 12 32 5Z" f={R} /><Pa d="M32 58C26 58 22 52 24 46C26 40 32 36 34 30C40 38 42 42 40 50C38 56 36 58 32 58Z" f={G} /></>,
  thermos: <><Rc x={20} y={14} w={24} h={44} r={8} f={P} /><Rc x={20} y={6} w={24} h={11} r={4} f={R} /><Rc x={20} y={30} w={24} h={8} f={G} /><H d="M25 20V28" /></>,
  pole: <><T d="M44 14L20 56" c={E} w={3} /><T d="M46 5L42 20" c={R} w={7} /><ellipse cx="22" cy="51" rx="9" ry="3.500" fill={G} /><L d="M50 8Q60 14 48 24" /></>,
  chalk: <><C x={52} y={14} r={5} f={N} /><C x={58} y={8} r={3} f={N} /><Pa d="M18 22Q8 38 14 54Q32 62 50 54Q56 38 46 22Z" f={N} /><Rc x={17} y={12} w={30} h={12} r={5} f={R} /><Pa d="M32 36L34 41L39 41L35 44L37 49L32 46L27 49L29 44L25 41L30 41Z" f={R} /></>,
  duffel: <><T d="M18 26Q18 12 32 12Q46 12 46 26" c={D} w={3} /><Rc x={6} y={24} w={52} h={30} r={13} f={R} /><Rc x={6} y={36} w={52} h={5} f={G} /><Rc x={48} y={30} w={11} h={18} r={5} f={D} /><L d="M12 30H44" /></>,
  target: <><C x={32} y={32} r={25} f={R} /><C x={32} y={32} r={18} f={N} /><C x={32} y={32} r={11} f={R} /><C x={32} y={32} r={4.500} f={G} /><T d="M34 30L56 8" c={K} w={3} /><L d="M56 8L52 6M56 8L58 12" /></>,
  spool: <><Rc x={14} y={7} w={36} h={9} r={3} f={K} /><Rc x={18} y={16} w={28} h={32} f={R} /><Rc x={14} y={48} w={36} h={9} r={3} f={K} /><L d="M18 24H46M18 32H46M18 40H46" /><path d="M46 36Q58 34 56 46" stroke={R} strokeOpacity="1" strokeWidth="2" fill="none" /></>,
  vase: <><path d="M28 10L22 2M36 10L42 3" stroke={P} strokeOpacity="1" strokeWidth="2.5" fill="none" /><C x={22} y={3} r={3} f={R} /><C x={42} y={4} r={3} f={G} /><Pa d="M24 10H40L38 22Q54 30 52 46Q50 58 32 58Q14 58 12 46Q10 30 26 22Z" f={B} /><L d="M13 44Q32 52 51 44" /><H d="M18 40Q19 34 24 30" /></>,
  quill: <><Pa d="M10 54C8 30 24 8 54 6C54 32 40 52 14 52Z" f={W} /><T d="M8 58L40 24" c={K} w={2} /><L d="M24 40L34 44M30 32L42 34M36 24L48 24" /><C x={52} y={56} r={4} f={I} /></>,
  scissors: <><Pa d="M30 36L50 6L54 10L38 40Z" f={E} /><Pa d="M34 36L14 6L10 10L26 40Z" f={E} /><circle cx="19" cy="49" r="7" fill="none" stroke={I} strokeWidth="6.500" /><circle cx="19" cy="49" r="7" fill="none" stroke={R} strokeOpacity="1" strokeWidth="3" /><circle cx="45" cy="49" r="7" fill="none" stroke={I} strokeWidth="6.500" /><circle cx="45" cy="49" r="7" fill="none" stroke={R} strokeOpacity="1" strokeWidth="3" /><C x={32} y={37} r={2.500} f={G} /></>,
  'film-roll': <><Rc x={42} y={26} w={16} h={28} f={I} /><Rc x={45} y={30} w={4} h={4} f={N} /><Rc x={45} y={38} w={4} h={4} f={N} /><Rc x={45} y={46} w={4} h={4} f={N} /><Rc x={18} y={12} w={20} h={9} r={3} f={E} /><Rc x={12} y={20} w={32} h={36} r={7} f={R} /><Rc x={19} y={30} w={18} h={11} r={2} f={G} /></>,
  tent: <><Pa d="M6 54L32 8L58 54Z" f={R} /><Pa d="M32 28L21 54H43Z" f={D} /><L d="M32 8V28" /><path d="M32 8V3L40 6L32 8" fill={G} /><L d="M2 54H62" /></>,
  wave: <><C x={46} y={16} r={8} f={G} /><Pa d="M4 40Q12 30 20 40T36 40T52 40T60 40V57H4Z" f={B} /><L d="M10 50Q18 46 26 50T42 50" /></>,
  car: <><Pa d="M6 40Q6 32 14 30L20 20Q22 18 26 18H40Q44 18 46 20L52 30Q58 32 58 40V47H6Z" f={R} /><Pa d="M22 22L18 30H30V22Z" f={B} /><Pa d="M34 22V30H48L43 22Z" f={B} /><C x={18} y={47} r={7} f={I} /><C x={46} y={47} r={7} f={I} /><C x={18} y={47} r={3} f={E} /><C x={46} y={47} r={3} f={E} /><C x={55} y={38} r={2.500} f={G} /></>,
  lunchbox: <><T d="M22 16Q32 4 42 16" c={G} w={3} /><Rc x={6} y={22} w={52} h={34} r={6} f={R} /><Rc x={6} y={14} w={52} h={12} r={5} f={D} /><Rc x={28} y={21} w={8} h={8} r={2} f={G} /><L d="M6 42H58" /></>,
  plug: <><Rc x={21} y={6} w={6} h={18} f={E} /><Rc x={37} y={6} w={6} h={18} f={E} /><Rc x={14} y={22} w={36} h={28} r={8} f={P} /><T d="M32 50V60" c={I} w={3} /><C x={32} y={36} r={5} f={N} /></>,
  passport: <><Rc x={14} y={5} w={36} h={54} r={4} f={B} /><circle cx="32" cy="26" r="9" fill="none" stroke={G} strokeOpacity="1" strokeWidth="3" /><L d="M23 26H41M32 17V35" /><path d="M22 46H42M24 51H40" stroke={G} strokeOpacity="1" strokeWidth="3" /></>,
  compass: <><C x={32} y={32} r={25} f={G} /><C x={32} y={32} r={19} f={N} /><g transform="rotate(45 32 32)"><Pa d="M32 12L39 32H25Z" f={R} /><Pa d="M32 52L39 32H25Z" f={B} /></g><L d="M32 7V12M32 52V57M7 32H12M52 32H57" /><C x={32} y={32} r={2.500} f={N} /></>,
  plane: <><Pa d="M6 30L58 8L36 40Z" f={N} /><Pa d="M58 8L36 40L42 56Z" f={B} /><L d="M6 30L36 40M36 40L30 54" /><path d="M4 56Q16 50 24 42" strokeDasharray="2 4" fill="none" /></>,
  pillow: <><Pa d="M8 14Q32 8 56 14Q50 32 56 50Q32 56 8 50Q14 32 8 14Z" f={G} /><L d="M32 32L14 19M32 32L50 19M32 32L14 45M32 32L50 45" /><C x={32} y={32} r={3.500} f={R} /></>,
  clock: <><C x={32} y={32} r={26} f={K} /><C x={32} y={32} r={21} f={N} /><L d="M32 32V16M32 32L44 38" w={3} /><C x={32} y={11} r={1.800} f={I} /><C x={53} y={32} r={1.800} f={I} /><C x={32} y={53} r={1.800} f={I} /><C x={11} y={32} r={1.800} f={I} /><C x={32} y={32} r={3} f={R} /></>,
  bulb: <><Pa d="M32 6C16 6 12 22 20 32C24 37 24 40 24 44H40C40 40 40 37 44 32C52 22 48 6 32 6Z" f={N} /><path d="M26 22L29 32L32 22L35 32L38 22" stroke={R} strokeOpacity="1" strokeWidth="2" fill="none" /><Rc x={24} y={44} w={16} h={6} r={2} f={E} /><Rc x={27} y={50} w={10} h={6} r={2} f={K} /><H d="M19 18Q21 12 27 10" /></>,
  crate: <><T d="M20 22V8" c={R} w={3} /><T d="M30 22V5" c={G} w={3} /><T d="M42 22V9" c={B} w={3} /><Rc x={8} y={22} w={48} h={34} r={3} f={E} /><L d="M8 33H56M8 45H56" /><Rc x={22} y={26} w={20} h={5} r={2.500} f={K} /></>,
  charger: <><ellipse cx="32" cy="46" rx="24" ry="9" fill={E} /><ellipse cx="32" cy="42" rx="24" ry="9" fill={R} /><Pa d="M36 6L24 26H32L28 38L42 18H33Z" f={G} /></>,
  socket: <><Rc x={8} y={8} w={48} h={48} r={11} f={N} /><C x={23} y={32} r={4.500} f={I} /><C x={41} y={32} r={4.500} f={I} /><Rc x={29} y={11} w={6} h={7} r={2} f={I} /><C x={32} y={47} r={2.800} f={P} /></>,
  hub: <><T d="M32 24V14Q32 7 39 7H50" c={R} w={3} /><Rc x={50} y={3} w={10} h={8} r={2} f={G} /><Rc x={5} y={24} w={54} h={24} r={7} f={B} /><Rc x={12} y={32} w={9} h={7} r={1.500} f={I} /><Rc x={27} y={32} w={9} h={7} r={1.500} f={I} /><Rc x={42} y={32} w={9} h={7} r={1.500} f={I} /></>,
  chili: <><Pa d="M18 16C8 22 12 44 36 56C46 60 56 56 56 56C44 48 40 32 36 22C34 16 28 12 18 16Z" f={R} /><Pa d="M18 16Q20 7 29 8L26 14Z" f={P} /><H d="M18 24Q18 34 28 46" /></>,
  skewer: <><T d="M5 54L59 10" c={E} w={2} /><g transform="translate(18 43) rotate(-39)"><Rc x={-6} y={-8} w={12} h={16} r={4} f={R} /></g><g transform="translate(28 34) rotate(-39)"><Rc x={-6} y={-7} w={12} h={14} r={4} f={P} /></g><g transform="translate(38 26) rotate(-39)"><Rc x={-6} y={-8} w={12} h={16} r={4} f={G} /></g><g transform="translate(48 18) rotate(-39)"><Rc x={-5} y={-7} w={10} h={14} r={4} f={R} /></g></>,
  noodles: <><T d="M44 3L56 28" c={K} w={2} /><T d="M52 4L60 24" c={K} w={2} /><T d="M14 32Q18 14 24 22Q28 30 32 14Q36 8 40 22Q44 30 50 16" c={G} w={3} /><Pa d="M6 30H58Q58 54 32 56Q6 54 6 30Z" f={R} /><L d="M8 38H56" /></>,
  'chef-hat': <><Pa d="M14 36C4 34 4 14 20 16C22 6 42 6 44 16C60 14 60 34 50 36V50H14Z" f={N} /><L d="M24 36V48M32 36V48M40 36V48" /><Rc x={14} y={46} w={36} h={9} r={2} f={R} /></>,
  shovel: <><Rc x={28} y={4} w={8} h={20} r={4} f={R} /><L d="M32 24V30" /><Pa d="M22 30Q22 52 32 60Q42 52 42 30Z" f={E} /><H d="M27 34V46" /></>,
  drop: <><Pa d="M32 5C24 20 14 30 14 40C14 52 22 58 32 58C42 58 50 52 50 40C50 30 40 20 32 5Z" f={B} /><H d="M22 42Q22 50 29 53" /></>,
  orange: <><C x={32} y={37} r={21} f={G} /><Pa d="M32 17Q44 4 54 10Q48 22 32 17Z" f={P} /><C x={32} y={17} r={2.500} f={K} /><L d="M22 36Q22 46 30 50" /><H d="M20 30Q22 24 28 22" /></>,
  pine: <><T d="M8 58L54 8" c={K} w={2} /><T d="M18 47L8 44M18 47L16 57" c={P} w={3} /><T d="M27 37L17 34M27 37L25 47" c={P} w={3} /><T d="M36 27L26 24M36 27L34 37" c={P} w={3} /><T d="M45 17L35 14M45 17L43 27" c={P} w={3} /><C x={52} y={46} r={7} f={K} /><L d="M48 42L56 50M48 50L56 42" /></>,
  grinder: <><Rc x={14} y={22} w={36} h={34} r={5} f={K} /><Pa d="M12 22H52L46 10H18Z" f={E} /><T d="M32 10V4H46" c={G} w={3} /><C x={46} y={4} r={3} f={G} /><Rc x={28} y={44} w={8} h={7} r={2} f={G} /></>,
  dripper: <><Pa d="M6 14H58L40 40H24Z" f={W} /><Pa d="M24 40H40V46H24Z" f={E} /><T d="M58 16Q64 20 58 26" c={W} w={2} /><Rc x={20} y={46} w={24} h={11} r={2} f={B} /><L d="M14 22H50" /><C x={32} y={51} r={2} f={K} /></>,
  scales: <><Rc x={8} y={34} w={48} h={22} r={6} f={G} /><Pa d="M18 34Q18 8 32 8Q46 8 46 34Z" f={W} /><L d="M32 14V24" /><Rc x={20} y={42} w={24} h={8} r={3} f={N} /></>,
  mortarboard: <><Pa d="M32 10L60 24L32 38L4 24Z" f={I} /><Pa d="M16 32V44Q32 54 48 44V32L32 40Z" f={R} /><T d="M56 27V42" c={G} w={2} /><C x={56} y={44} r={3} f={G} /></>,
  'book-open': <><Pa d="M32 16Q20 8 6 12V50Q20 46 32 54Z" f={W} /><Pa d="M32 16Q44 8 58 12V50Q44 46 32 54Z" f={N} /><L d="M32 16V54M12 22Q20 21 26 24M12 30Q20 29 26 32M38 24Q44 21 52 22M38 32Q44 29 52 30" /><Pa d="M42 8V22L46 19L50 22V8Z" f={R} /></>,
  tablet: <><Rc x={10} y={6} w={44} h={52} r={7} f={I} /><Rc x={15} y={12} w={34} h={40} r={2} f={N} /><L d="M21 22H43M21 29H43M21 36H35" /></>,
  bookmark: <><Pa d="M16 6H48V58L32 46L16 58Z" f={R} /><Pa d="M32 16L34 22L40 22L35 26L37 32L32 28.500L27 32L29 26L24 22L30 22Z" f={G} /></>,
  cards: <><g transform="rotate(-16 24 36)"><Rc x={8} y={12} w={32} h={44} r={4} f={B} /></g><g transform="rotate(14 40 36)"><Rc x={26} y={10} w={32} h={44} r={4} f={N} /><Pa d="M42 40Q30 30 34 24Q38 20 42 26Q46 20 50 24Q54 30 42 40Z" f={R} /></g></>,
  brick: <><Rc x={8} y={22} w={48} h={32} r={3} f={R} /><Rc x={13} y={14} w={12} h={9} r={2} f={R} /><Rc x={31} y={14} w={12} h={9} r={2} f={R} /><H d="M12 30V46" /></>,
  key: <g transform="rotate(45 32 32)"><C x={32} y={14} r={10} f={G} /><C x={32} y={14} r={3.5} f={N} /><Rc x={29} y={22} w={6} h={34} f={G} /><Rc x={35} y={44} w={7} h={4} f={G} /><Rc x={35} y={51} w={5} h={4} f={G} /></g>,
  band: <><T d="M10 32a22 14 0 1 0 44 0a22 14 0 1 0 -44 0" c={R} w={5} /><T d="M18 34a14 8 0 1 0 28 0a14 8 0 1 0 -28 0" c={G} w={4} /></>,
  rope: <><T d="M16 8Q4 30 16 52M48 8Q60 30 48 52" c={R} w={3} /><T d="M16 52Q32 62 48 52" c={R} w={3} /><Rc x={10} y={4} w={12} h={14} r={5} f={G} /><Rc x={42} y={4} w={12} h={14} r={5} f={G} /></>,
  suitcase: <><T d="M24 18V12Q24 8 28 8H36Q40 8 40 12V18" c={K} w={3} /><Rc x={8} y={18} w={48} h={36} r={6} f={R} /><L d="M20 18V54M44 18V54" /><Rc x={26} y={32} w={12} h={7} r={2} f={G} /></>,
  headlamp: <><T d="M4 24Q32 -2 60 24" c={R} w={4} /><Rc x={22} y={22} w={20} h={16} r={6} f={G} /><C x={32} y={30} r={5} f={N} /><L d="M24 46L18 54M32 46V56M40 46L46 54" /></>,
  tag: <><Pa d="M8 34L34 8H56V30L30 56Z" f={G} /><C x={46} y={18} r={4} f={N} /><T d="M46 18Q60 4 62 14" c={E} w={2} /></>,
  mountain: <><C x={48} y={14} r={7} f={G} /><Pa d="M2 56L22 18L34 38L44 26L62 56Z" f={P} /><Pa d="M22 18L16 30L22 28L26 32L28 28Z" f={N} /></>,
  moon: <><Pa d="M42 6C26 8 16 22 20 38C24 52 40 60 54 52C38 52 30 36 36 24C38 18 42 12 42 6Z" f={G} /><C x={50} y={14} r={2.500} f={N} /><C x={56} y={30} r={2} f={N} /></>,
  garland: <><T d="M2 12Q32 44 62 12" c={P} w={2} /><C x={13} y={26} r={5} f={R} /><C x={26} y={34} r={5} f={G} /><C x={40} y={33} r={5} f={B} /><C x={52} y={25} r={5} f={R} /><Rc x={11} y={20} w={4} h={4} f={E} /><Rc x={24} y={28} w={4} h={4} f={E} /><Rc x={38} y={27} w={4} h={4} f={E} /><Rc x={50} y={19} w={4} h={4} f={E} /></>,
  towel: <><C x={32} y={8} r={4} f={G} /><Pa d="M14 12H50V54Q40 58 32 54Q24 58 14 54Z" f={W} /><Rc x={14} y={24} w={36} h={6} f={R} /><Rc x={14} y={34} w={36} h={6} f={G} /></>,
  pencil: <g transform="rotate(40 32 32)"><Rc x={25} y={4} w={14} h={10} r={4} f={R} /><Rc x={25} y={13} w={14} h={5} f={E} /><Rc x={25} y={18} w={14} h={30} f={G} /><Pa d="M25 48H39L32 62Z" f={W} /><Pa d="M29 56H35L32 62Z" f={I} /></g>,
  laptop: <><Rc x={12} y={10} w={40} h={30} r={4} f={I} /><Rc x={16} y={14} w={32} h={22} r={1} f={B} /><Pa d="M4 42H60L56 52Q56 54 52 54H12Q8 54 8 52Z" f={E} /><L d="M26 48H38" /></>,
  cheese: <><Pa d="M6 30L58 22V46H6Z" f={G} /><Pa d="M6 30L58 22L32 10Z" f={W} /><C x={20} y={38} r={4} f={K} /><C x={38} y={34} r={3.500} f={K} /><C x={48} y={42} r={3} f={K} /></>,
  nuts: <><ellipse cx="22" cy="34" rx="15" ry="19" fill={K} transform="rotate(-20 22 34)" /><L d="M14 24Q22 32 12 46M26 18Q20 32 30 48" /><ellipse cx="44" cy="30" rx="12" ry="15" fill={E} transform="rotate(24 44 30)" /><L d="M44 16V44" /></>,
  candy: <><Pa d="M4 20L18 30L18 38L4 48Z" f={R} /><Pa d="M60 20L46 30L46 38L60 48Z" f={R} /><C x={32} y={34} r={15} f={G} /><path d="M22 28Q30 22 40 32" stroke={R} strokeOpacity="1" strokeWidth="3" fill="none" /><H d="M24 26Q27 22 32 21" /></>,
  knife: <><Rc x={10} y={36} w={24} h={11} r={5} f={R} /><Pa d="M34 36H58Q58 44 34 44Z" f={E} /><Pa d="M34 36V24Q50 24 58 30L58 36Z" f={E} /><L d="M16 42H28" /></>,
  cactus: <><Pa d="M22 56V18Q22 8 32 8Q42 8 42 18V56Z" f={P} /><T d="M22 36H14V24" c={P} w={5} /><T d="M42 30H50V20" c={P} w={5} /><L d="M32 14V52M26 22V50M38 22V50" /><Rc x={16} y={50} w={32} h={9} r={3} f={R} /></>,
  sun: <><C x={32} y={32} r={13} f={G} /><path d="M32 5V13M32 51V59M5 32H13M51 32H59M13 13L19 19M45 45L51 51M13 51L19 45M45 19L51 13" strokeWidth="3.500" fill="none" /><H d="M25 28Q27 24 32 23" /></>,
  jar: <><Rc x={14} y={14} w={36} h={44} r={9} f={B} /><Rc x={18} y={6} w={28} h={10} r={3} f={K} /><Pa d="M32 50Q22 44 24 36Q30 38 32 50Z" f={P} /><Pa d="M32 50Q42 42 40 32Q34 36 32 50Z" f={P} /><H d="M20 24V40" /></>,
  tripod: <><Rc x={22} y={6} w={20} h={12} r={4} f={R} /><T d="M32 18V30M32 30L14 58M32 30L32 58M32 30L50 58" c={I} w={3} /><C x={14} y={58} r={2} f={G} /></>,
  lens: <><Rc x={10} y={12} w={44} h={42} r={7} f={I} /><C x={32} y={33} r={17} f={E} /><C x={32} y={33} r={11} f={B} /><C x={32} y={33} r={5} f={D} /><H d="M23 28Q25 24 30 23" /></>,
  sdcard: <><Pa d="M14 4H40L52 16V58H14Z" f={B} /><Rc x={20} y={8} w={4} h={10} f={G} /><Rc x={28} y={8} w={4} h={10} f={G} /><Rc x={36} y={8} w={4} h={10} f={G} /><Rc x={20} y={34} w={24} h={14} r={2} f={N} /><L d="M24 41H40" /></>,
  roller: <><Rc x={6} y={22} w={52} h={22} r={10} f={P} /><L d="M20 22V44M32 22V44M44 22V44" /><H d="M12 28Q12 26 16 26" /><L d="M10 52H54" /></>,
};

export function IdeaIcon({ name, size = 64, style, title }: { name: IdeaIconKey | string; size?: number; style?: CSSProperties; title?: string }) {
  const art = ART[name as IdeaIconKey] ?? ART.gift;
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} focusable="false" aria-hidden={title ? undefined : true} role={title ? 'img' : undefined} aria-label={title} style={style}>
      <g stroke={I} strokeOpacity={1} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round">{art}</g>
    </svg>
  );
}

/** Вставка значка в большую сцену: наследует обводку сцены (тоньше и бледнее). `size` — сторона в единицах сцены. */
export function IdeaIconInline({ name, x, y, size, rotate = 0 }: { name: IdeaIconKey; x: number; y: number; size: number; rotate?: number }) {
  const s = size / 64;
  return <g transform={`translate(${x} ${y}) rotate(${rotate} ${size / 2} ${size / 2}) scale(${s})`}>{ART[name]}</g>;
}

/** Буква-марка: квадрат с зубчатым краем почтовой марки; запасной вариант и заглушка битого фото. */
export function LetterStamp({ title, size = 64 }: { title: string; size?: number }) {
  const id = `stamp-${size}`;
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} focusable="false" aria-hidden="true">
      <defs>
        <mask id={id}>
          <rect width="64" height="64" fill="#fff" />
          {Array.from({ length: 8 }, (_, i) => (
            <g key={i} fill="#000">
              <circle cx={4 + i * 8} cy="0" r="2.6" />
              <circle cx={4 + i * 8} cy="64" r="2.6" />
              <circle cx="0" cy={4 + i * 8} r="2.6" />
              <circle cx="64" cy={4 + i * 8} r="2.6" />
            </g>
          ))}
        </mask>
      </defs>
      <rect width="64" height="64" fill={ideaBadgeBg(title)} mask={`url(#${id})`} />
      <text x="32" y="43" textAnchor="middle" fontFamily="Unbounded, Manrope, sans-serif" fontWeight="700" fontSize="22.4" fill={I}>{ideaLetter(title)}</text>
    </svg>
  );
}

/**
 * Значок идеи на подложке: хеш-тинт по названию (пастель на бумаге), поворот −4…4°, закруглённый квадрат.
 * `pick` — результат `pickIdeaIcon`; `letter` рисует букву-марку.
 */
export function GiftBadge({ title, pick, size = 64, className }: { title: string; pick: IdeaIconPick; size?: number; className?: string }) {
  if (pick === 'letter') {
    return (
      <span className={className} aria-hidden="true" style={{ display: 'inline-block', width: size, height: size, lineHeight: 0, flex: 'none', transform: `rotate(${ideaRotation(title)}deg)`, ['--tint' as string]: ideaTint(title) }}>
        <LetterStamp title={title} size={size} />
      </span>
    );
  }
  return (
    <span
      className={className}
      aria-hidden="true"
      style={{
        display: 'grid', placeItems: 'center', flex: 'none', width: size, height: size, borderRadius: size >= 96 ? '50%' : 16,
        background: ideaBadgeBg(title), transform: `rotate(${ideaRotation(title)}deg)`, ['--tint' as string]: ideaTint(title),
      }}
    >
      <IdeaIcon name={pick} size={Math.round(size * 0.75)} />
    </span>
  );
}

/** Для проверок: все ключи отрисованы. */
export const RENDERED_ICON_KEYS = Object.keys(ART) as IdeaIconKey[];
export { IDEA_ICON_KEYS };

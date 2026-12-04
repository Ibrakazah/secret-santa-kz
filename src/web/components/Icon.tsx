const P: Record<string, string> = {
  bell: 'M12 3a6 6 0 0 0-6 6v3.5L4.5 16h15L18 12.5V9a6 6 0 0 0-6-6zm-2 15a2 2 0 0 0 4 0',
  music: 'M9 17V5.500l11-2.500v12M9 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 15a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  'music-off': 'M9 17V5.500l11-2.500v12M9 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 15a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM3 3l18 18',
  copy: 'M9 9h10v11H9zM5 15V4h10',
  share: 'M12 15V4m0 0L8 8m4-4 4 4M5 12v7h14v-7',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  plus: 'M12 5v14M5 12h14',
  x: 'M6 6l12 12M18 6L6 18',
  send: 'M4 12l16-8-6 16-3-7-7-1z',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  trash: 'M5 7h14M10 7V4h4v3m-7 0 1 13h8l1-13',
  edit: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
  back: 'M15 5l-7 7 7 7',
  gift: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7C9 3 6 4 7.5 6.5M12 7c3-4 6-3 4.5-.5',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
  users: 'M16 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-4A3.5 3.5 0 0 0 5 17.5V19M10.5 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19 19v-1a3 3 0 0 0-2-2.8M15.5 5.2a3 3 0 0 1 0 5.6',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1.5-2-3.5-2.3.8a7 7 0 0 0-1.7-1L14.5 4h-4l-.5 2.8a7 7 0 0 0-1.7 1L6 7 4 10.500 6 12a7 7 0 0 0 0 2l-2 1.500L6 19l2.300-.8a7 7 0 0 0 1.700 1l.5 2.800h4l.5-2.800a7 7 0 0 0 1.700-1L19 19l2-3.500-2-1.500a7 7 0 0 0 0-2z',
  chat: 'M4 5h16v11H9l-5 4z',
  flag: 'M6 21V4m0 0h11l-2 4 2 4H6',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  crown: 'M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z',
  dice: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8.500 8.500h.01M15.500 8.500h.01M12 12h.01M8.500 15.500h.01M15.500 15.500h.01',
  envelope: 'M3 6h18v12H3zM3 7l9 7 9-7',
  external: 'M14 4h6v6M20 4l-9 9M18 14v5H5V6h5',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  star: 'M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.800 6.600 19.700l1.100-6.100L3.200 9.400l6.100-.8z',
  telegram: 'M21 4L3 11l6 2.200M21 4l-3 15-6.500-4.800M21 4L9 13.200l.5 5.300 2.500-3.300',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.500v2.500H14zM19 14h1v1M14 19h1M17.500 18H20v2h-2.500z',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
};

export function Icon({ name, size = 20 }: { name: keyof typeof P | string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={P[name] ?? ''} />
    </svg>
  );
}

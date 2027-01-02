const paths = {
  road: 'M8 21 11 3m5 18L13 3m-1 14v2m0-7v1m0-6v1',
  gate: 'M4 21V9l8-6 8 6v12M9 21v-7h6v7',
  'gps-weak': 'M5 20v-4m5 4v-8m5 8v-4m5 4v-2M3 3l18 18',
  cloud: 'M7 18a4 4 0 0 1 0-8 6 6 0 0 1 11-1 4.5 4.5 0 0 1 0 9Zm5-2v-5m-2 2 2-2 2 2',
  trash: 'M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V3h6v4',
  lock: 'M5 11h14v10H5Zm3 0V8a4 4 0 0 1 8 0v3',
  home: 'm3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z',
  map: 'm3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2Zm6-2v16m6-14v16',
  record: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 5a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  bases: 'M3 21V8h4V4h4v4h2V4h4v4h4v13Zm7 0v-6h4v6M3 12h18',
  user: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a8 8 0 0 1 16 0v2',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4',
  sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  moon: 'M21 13a9 9 0 1 1-10-10 7 7 0 0 0 10 10Z',
  auto: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 0v18m0-14 5 5-5 5',
  walk: 'M15 4a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0ZM7 12l3-4h4l3 4h3M12 8l-2 7-4 6m4-6 5 2 1 4',
  run: 'M17 4a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0ZM5 10l4-3 4 2 3 4h4m-7-4-3 6 4 2-1 4m-3-6-3 2H3',
  'arrow-right': 'M4 12h16m-6-6 6 6-6 6',
  'arrow-left': 'M20 12H4m6-6-6 6 6 6',
  check: 'm5 12 4 4L19 6',
  close: 'm6 6 12 12M6 18 18 6',
  location: 'M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 0 1 16 0Zm-5 0a3 3 0 1 0-6 0 3 3 0 0 0 6 0Z',
  refresh: 'M20 7v5h-5M4 17v-5h5M5 7a8 8 0 0 1 13-2l2 3M4 16l2 3a8 8 0 0 0 13-2',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
  distance: 'm3 16 13-13 5 5L8 21Zm8-8 2 2m-6 2 2 2m6-10 2 2',
  trophy: 'M7 3h10v5a5 5 0 0 1-10 0Zm0 2H3v3a4 4 0 0 0 4 4m10-7h4v3a4 4 0 0 1-4 4m-5 1v5m-4 3h8m-6-3h4v3',
  settings: 'M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1Zm6 9a3 3 0 1 0-6 0 3 3 0 0 0 6 0Z',
  logout: 'M9 3H4v18h5m5-14 5 5-5 5m-5-5h10',
  shield: 'm12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Zm-4 9 3 3 5-6',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 11v6m0-10v.01',
  activity: 'M2 12h5l3-8 4 16 3-8h5',
  'chevron-right': 'm9 5 7 7-7 7',
  stop: 'M6 6h12v12H6Z',
  pause: 'M8 5v14m8-14v14',
  play: 'm7 4 13 8-13 8Z',
  edit: 'm15 4 5 5M4 20l5-1L21 7l-4-4L5 15ZM4 20l1-5',
  route: 'M7 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm14 14a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM9 5h7a4 4 0 0 1 0 8H8a3 3 0 0 0 0 6h7',
  share: 'M12 15V3m-4 4 4-4 4 4M5 11v9h14v-9',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm13 0a3 3 0 1 0-6 0 3 3 0 0 0 6 0Z',
  'eye-off': 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm13 0a3 3 0 1 0-6 0 3 3 0 0 0 6 0ZM4 3l16 18',
  loop: 'M20 12a8 8 0 1 1-3-6.2M17 2v4h4',
  flame: 'M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-2 1-4 2-5 .5 1.5 1.5 2 2 2 0-3 0-5 2-8Z',
  plus: 'M12 5v14M5 12h14',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1m2 4a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  users: 'M13 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM2 21v-2a7 7 0 0 1 14 0v2M16 4a4 4 0 0 1 0 8m2 2a7 7 0 0 1 4 5v2',
  sound: 'M4 10v4h4l5 4V6L8 10Zm13-2a6 6 0 0 1 0 8m2-11a10 10 0 0 1 0 14',
  alert: 'm12 3 10 18H2Zm0 6v5m0 3v.01',
};

export default function Icon({ name, size = 20, className = '', ...props }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true" focusable="false" className={`icon ${className}`} {...props}>
      <path d={paths[name] || paths.info} />
    </svg>
  );
}

/** Simple line icons. They are only decoration: the text beside them says the same. */
const PATHS = {
  detection: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M15.5 15.5 20 20',
  eligibility: 'M12 3.5 5 6v5.5c0 4.3 2.9 7.6 7 9 4.1-1.4 7-4.7 7-9V6zM9 12l2.2 2.2L15.3 10',
  liability: 'M12 4v16M7.5 20h9M5 7h14M5 7l-2.5 6.5a2.7 2.7 0 0 0 5 0zM19 7l-2.5 6.5a2.7 2.7 0 0 0 5 0z',
  valuation: 'M8 5h9M8 9h9M8 5h3a4 4 0 0 1 0 8H8l6.5 6.5',
  negotiation: 'M3.5 6h17v12h-17zM4 6.5l8 6.5 8-6.5',
  payment: 'M4 10h16M4 7h16v11H4zM7.5 14.5h4',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M15.5 15.5 20 20',
  warn: 'M12 4 2.8 19.5h18.4zM12 10v4.5M12 17v.3',
  clock: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17M12 7.5V12l3 2',
  hand: 'M8.5 12.5V6a1.5 1.5 0 0 1 3 0v5M11.5 10.5V4.7a1.5 1.5 0 0 1 3 0v6M14.5 11V6.5a1.5 1.5 0 0 1 3 0V14c0 4-2.3 6.5-6 6.5-3 0-4.4-1.5-5.6-3.8L4 13a1.5 1.5 0 0 1 2.6-1.4l1.9 2.4',
  open: 'M4 7.5h6l2 2.5h8v9H4zM4 7.5V5h6l1.5 2',
  file: 'M6 3.5h8l4 4v13H6zM14 3.5v4h4M9 12h6M9 15.5h6',
  upload: 'M12 16V5M7.5 9.5 12 5l4.5 4.5M4.5 16v3.5h15V16',
  same: 'M8.5 6.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11M15.5 6.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11',
  injury: 'M9.5 4h5v5.5H20v5h-5.5V20h-5v-5.5H4v-5h5.5z',
  copy: 'M8.5 8.5h11v11h-11zM5 15.5v-11h11',
  differ: 'M5 9h14M5 15h14M15.5 5l-7 14',
  play: 'M8 5.5v13l10.5-6.5z',
  pause: 'M8.5 5.5v13M15.5 5.5v13',
  again: 'M19 12a7 7 0 1 1-2.2-5.1M19 4v4.5h-4.5',
  lock: 'M6.5 11h11v8.5h-11zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  person: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8M4.5 20c.6-4 3.6-6 7.5-6s6.9 2 7.5 6',
  close: 'M6 6l12 12M18 6 6 18',
  bell: 'M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.8 1.8H4.7zM10 20.5a2 2 0 0 0 4 0M12 5.5V3.8',
  home: 'M4 11.5 12 4.5l8 7M6.5 9.5v10h11v-10M10 19.5v-5.5h4v5.5',
  chat: 'M4.5 5.5h15v10.5h-8L7 20v-4H4.5zM8.5 9.5h7M8.5 12.5h4.5',
  arrow: 'M5 12h14M13 6l6 6-6 6',
} as const;
export type IconName = keyof typeof PATHS;

export const Icon = ({ name, size = 22 }: { name: IconName; size?: number }) =>
  <svg className="icon" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"><path d={PATHS[name]} /></svg>;

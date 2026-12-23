/** The few drawings the app needs, as plain SVG so nothing is fetched. */
import type { ReactNode } from "react";

const svg = (children: ReactNode, size = 22) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);

export const Icon = {
  back: () => svg(<path d="M15 5l-7 7 7 7" />),
  chevron: () => svg(<path d="M9 6l6 6-6 6" />, 18),
  plus: () => svg(<path d="M12 5v14M5 12h14" />),
  search: () => svg(<><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></>),
  more: () => svg(<><circle cx="5" cy="12" r="1.3" fill="currentColor" /><circle cx="12" cy="12" r="1.3" fill="currentColor" /><circle cx="19" cy="12" r="1.3" fill="currentColor" /></>),
  folder: () => svg(<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />),
  note: () => svg(<><path d="M6.5 3.5h7.5l4 4v12a1 1 0 0 1-1 1h-10.5a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z" /><path d="M14 3.5v4h4M9 12.5h6M9 16h4" /></>),
  file: () => svg(<><path d="M6.5 3.5h7.5l4 4v12a1 1 0 0 1-1 1h-10.5a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z" /><path d="M14 3.5v4h4" /></>),
  image: () => svg(<><rect x="3.5" y="5" width="17" height="14" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="M4 17l5-4.5 3.5 3 3-2.5 4.5 4" /></>),
  board: () => svg(<><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M9 4.5v15M15 4.5v15" /></>),
  star: (filled = false) => <svg width="20" height="20" viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z" /></svg>,
  pin: () => svg(<path d="M9 4h6l-1 6 3 3H7l3-3zM12 13v7" />, 18),
  sync: () => svg(<><path d="M4.5 12a7.5 7.5 0 0 1 13-5.1L19.5 9" /><path d="M19.5 4.5V9H15" /><path d="M19.5 12a7.5 7.5 0 0 1-13 5.1L4.5 15" /><path d="M4.5 19.5V15H9" /></>),
  settings: () => svg(<><path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="12" r="2" /><circle cx="17" cy="17" r="2" /></>),
  edit: () => svg(<><path d="M4.5 19.5l1-4.5L16 4.5l3.5 3.5L9 18.5z" /><path d="M13.5 7l3.5 3.5" /></>),
  check: () => svg(<path d="M5 12.5l4.5 4.5L19 7.5" />),
  close: () => svg(<path d="M6 6l12 12M18 6L6 18" />),
  workspace: () => svg(<><path d="M4 8.5l8-4.5 8 4.5-8 4.5z" /><path d="M4 12.5l8 4.5 8-4.5M4 16.5l8 4.5 8-4.5" /></>),
  device: () => svg(<><rect x="3.5" y="5" width="17" height="11" rx="1.5" /><path d="M9 20h6M12 16v4" /></>),
  phone: () => svg(<><rect x="7" y="3" width="10" height="18" rx="2" /><path d="M11 18h2" /></>),
};

/** The drawings of the app's parts and of what the newer pages need. */
export const More = {
  workspaces: () => svg(<><path d="M3.5 8a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2v7.3a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" /><path d="M3.5 11.5h17" /></>),
  tree: () => svg(<><rect x="4" y="3.5" width="7" height="5" rx="1.4" /><rect x="13" y="10" width="7" height="5" rx="1.4" /><rect x="13" y="16.5" width="7" height="4" rx="1.4" /><path d="M7.5 8.5v10h5.5M7.5 12.5h5.5" /></>),
  brain: () => svg(<><circle cx="12" cy="12" r="2.6" /><circle cx="5" cy="6" r="1.8" /><circle cx="19" cy="6.5" r="1.8" /><circle cx="6" cy="18.5" r="1.8" /><circle cx="18.5" cy="18" r="1.8" /><path d="M10 10.2L6.3 7.3M14.2 10.4l3.4-2.8M10.2 14l-3 3.2M14 14l3.2 2.8" /></>),
  list: () => svg(<path d="M8.5 7h11M8.5 12h11M8.5 17h11M4.5 7h.01M4.5 12h.01M4.5 17h.01" />),
  bold: () => svg(<path d="M7.5 5h5.2a3.4 3.4 0 0 1 0 6.8H7.5zM7.5 11.8h6a3.6 3.6 0 0 1 0 7.2h-6z" strokeWidth="2.2" />),
  italic: () => svg(<path d="M10.5 5h7M6.5 19h7M14 5l-4 14" />),
  heading: () => svg(<path d="M6 5v14M18 5v14M6 12h12" />),
  bullets: () => svg(<><path d="M9.5 7h10M9.5 12h10M9.5 17h10" /><circle cx="5" cy="7" r="1.2" fill="currentColor" /><circle cx="5" cy="12" r="1.2" fill="currentColor" /><circle cx="5" cy="17" r="1.2" fill="currentColor" /></>),
  size: () => svg(<><path d="M3.5 18.5l4.5-12 4.5 12M5.2 14.5h5.6" /><path d="M14 18.5l3-8 3 8M15.2 15.8h3.6" /></>),
  colour: () => svg(<><path d="M12 3.5c3.2 3.6 5.5 6.6 5.5 9.4a5.5 5.5 0 0 1-11 0c0-2.800 2.300-5.800 5.500-9.400z" /></>),
  marker: () => svg(<><path d="M14.500 4.500l5 5-8.500 8.500H6v-5z" /><path d="M4 20.5h16" /></>),
  undo: () => svg(<><path d="M8.500 5.500L4 10l4.500 4.500" /><path d="M4 10h10a5.500 5.500 0 0 1 0 11h-3" /></>),
  redo: () => svg(<><path d="M15.500 5.500L20 10l-4.500 4.500" /><path d="M20 10H10a5.500 5.500 0 0 0 0 11h3" /></>),
  strike: () => svg(<><path d="M4 12h16" /><path d="M16.500 7.500c-.700-1.500-2.300-2.500-4.500-2.500-2.500 0-4.300 1.300-4.300 3.200 0 1.500 1 2.400 2.800 3M7.500 16c.600 1.800 2.300 3 4.700 3 2.600 0 4.500-1.300 4.500-3.400 0-.600-.150-1.150-.450-1.600" /></>),
  centre: () => svg(<><circle cx="12" cy="12" r="3" /><path d="M12 3.500v3M12 17.500v3M3.500 12h3M17.500 12h3" /></>),
  code: () => svg(<><path d="M8 7.5L3.5 12 8 16.5M16 7.5l4.5 4.5L16 16.5M13.5 5l-3 14" /></>),
  table: () => svg(<><rect x="3.5" y="5" width="17" height="14" rx="1.5" /><path d="M3.5 9.5h17M9.5 5v14M15 5v14M3.5 14.5h17" /></>),
  divider: () => svg(<><path d="M3.5 12h17" /><circle cx="6" cy="12" r="1" fill="currentColor" /><circle cx="12" cy="12" r="1" fill="currentColor" /><circle cx="18" cy="12" r="1" fill="currentColor" /></>),
  link: () => svg(<><path d="M10 14.5a4 4 0 0 0 5.7 0l3-3a4 4 0 1 0-5.7-5.7l-1.5 1.5" /><path d="M14 9.5a4 4 0 0 0-5.7 0l-3 3a4 4 0 1 0 5.7 5.7l1.5-1.5" /></>),
  eye: () => svg(<><path d="M2.500 12s3.500-6.500 9.500-6.500 9.500 6.500 9.500 6.500-3.500 6.500-9.500 6.500S2.500 12 2.500 12z" /><circle cx="12" cy="12" r="2.800" /></>),
  home: () => svg(<><path d="M4 11l8-6.5 8 6.5" /><path d="M6 10v9.5h12V10" /><path d="M10 19.5v-5h4v5" /></>),
  feeds: () => svg(<><path d="M5 5a14 14 0 0 1 14 14" /><path d="M5 11.5a7.5 7.5 0 0 1 7.5 7.5" /><circle cx="6" cy="18" r="1.4" fill="currentColor" /></>),
  calendar: () => svg(<><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>),
  tools: () => svg(<><rect x="4" y="4" width="6.5" height="6.5" rx="1.6" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6" /></>),
  menu: () => svg(<path d="M4 7h16M4 12h16M4 17h16" />),
  calculator: () => svg(<><rect x="5" y="3" width="14" height="18" rx="2.5" /><path d="M8.5 7.5h7" /><path d="M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 16h.01M12 16h.01M15.5 16h.01" strokeWidth="2.4" /></>),
  percent: () => svg(<><path d="M18.5 5.5l-13 13" /><circle cx="7.5" cy="7.5" r="2.5" /><circle cx="16.5" cy="16.5" r="2.5" /></>),
  ruler: () => svg(<><path d="M4 15.5L15.5 4l4.5 4.5L8.5 20z" /><path d="M8 11.5l2 2M11 8.5l2 2M14 5.5l2 2" /></>),
  card: () => svg(<><rect x="3" y="5.5" width="18" height="13" rx="2.5" /><path d="M3 10h18M7 15h3" /></>),
  refresh: () => svg(<><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" /><path d="M19.5 4.5v4h-4" /></>),
  bookmark: (filled = false) => <svg width="22" height="22" viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z" /></svg>,
  inbox: () => svg(<><path d="M4 13l2.5-7.5h11L20 13v5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18z" /><path d="M4 13h4.5l1 2.5h5l1-2.5H20" /></>),
  swap: () => svg(<><path d="M7 4v15M7 19l-3.5-3.5M7 19l3.5-3.5" /><path d="M17 20V5M17 5l-3.5 3.5M17 5l3.5 3.5" /></>),
  erase: () => svg(<><path d="M9 6h10.5a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5.5-6z" /><path d="M12 9.5l5 5M17 9.5l-5 5" /></>),
  todo: () => svg(<><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M8 12.5l2.8 2.8L16 9.5" /></>),
};

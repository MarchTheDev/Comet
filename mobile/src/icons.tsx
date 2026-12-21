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

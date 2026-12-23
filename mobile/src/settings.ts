/**
 * What the person chose about how Comet Mobile looks and behaves. It is kept
 * on this device only (a phone and a computer need not look alike), and a
 * setting that can't be read falls back to what the app starts with.
 */
export const THEMES = [
  { id: "system", label: "Like the system", hint: "Light by day, dark by night", dark: null },
  { id: "light", label: "Light", hint: "A brighter space", dark: false },
  { id: "dark", label: "Dark", hint: "Easy on the eyes", dark: true },
  { id: "emerald", label: "Emerald", hint: "A forest glow", dark: true },
  { id: "rubellite", label: "Rubellite", hint: "A warm rose glow", dark: true },
  { id: "navy", label: "Navy", hint: "A midnight blue", dark: true },
  { id: "0807-light", label: "Light (coral)", hint: "Soft paper and coral", dark: false },
  { id: "0807-dark", label: "Blue", hint: "Slate and coral", dark: true },
  { id: "sakura", label: "Sakura", hint: "Cherry blossom", dark: false },
  { id: "matcha", label: "Matcha", hint: "Soft green tea", dark: false },
  { id: "ember", label: "Ember", hint: "A warm glow", dark: true },
  { id: "gothic", label: "Gothic", hint: "Plum and rose", dark: true },
  { id: "frog", label: "Frog", hint: "Moss and gold", dark: true },
  { id: "nightjar", label: "Nightjar", hint: "Midnight and sky", dark: true },
  { id: "onyx", label: "Onyx", hint: "Deep charcoal", dark: true },
] as const;
export type ThemeId = (typeof THEMES)[number]["id"];
export type StartPart = "home" | "notes" | "feeds" | "calendar" | "tools";
export const NOTE_SIZES = [15, 17, 19, 22] as const;

export interface Settings {
  theme: ThemeId;
  /** The Matterhorn at the top of Home. */
  mountain: boolean;
  /** The size of a note's text, in pixels. */
  noteSize: (typeof NOTE_SIZES)[number];
  /** A note opens ready to be written in, rather than to be read. */
  writeFirst: boolean;
  /** The part the app opens in. */
  start: StartPart;
  /** The icons of websites are asked for from the web (the site's name is told to an icon service). */
  iconsOnline: boolean;
  /** Swiping from the left edge goes back. */
  swipeBack: boolean;
  /**
   * A back button is drawn on a phone. Off by default there: the system's own
   * back (button or gesture on Android, edge swipe on iPhone/iPad) goes back,
   * the way it does in every other app. A tablet keeps the button either way,
   * for a mouse or a keyboard.
   */
  showBackButton: boolean;
  /** Pages, sheets and lists move when they appear. Off leaves the reduced-motion behaviour for everyone. */
  animations: boolean;
}
export const DEFAULTS: Settings = { theme: "system", mountain: true, noteSize: 17, writeFirst: false, start: "home", iconsOnline: true, swipeBack: true, showBackButton: false, animations: true };

const KEY = "comet-mobile:settings";
/** Where version 0.2 kept the one thing it let be chosen. */
const OLD_THEME = "comet-mobile:theme";
type Store = Pick<Storage, "getItem" | "setItem">;
const storage = (): Store | undefined => { try { return typeof localStorage === "undefined" ? undefined : localStorage; } catch { return undefined; } };

const oneOf = <T,>(allowed: readonly T[], value: unknown, otherwise: T): T => (allowed.includes(value as T) ? value as T : otherwise);
const flag = (value: unknown, otherwise: boolean) => (typeof value === "boolean" ? value : otherwise);

export function readSettings(store: Store | undefined = storage()): Settings {
  let kept: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(store?.getItem(KEY) ?? "null");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) kept = parsed as Record<string, unknown>;
    else { const old = store?.getItem(OLD_THEME); if (old === "light" || old === "dark") kept = { theme: old }; }
  } catch { /* what can't be read is not used */ }
  return {
    theme: oneOf(THEMES.map((theme) => theme.id), kept.theme, DEFAULTS.theme),
    mountain: flag(kept.mountain, DEFAULTS.mountain),
    noteSize: oneOf(NOTE_SIZES, kept.noteSize, DEFAULTS.noteSize),
    writeFirst: flag(kept.writeFirst, DEFAULTS.writeFirst),
    start: oneOf(["home", "notes", "feeds", "calendar", "tools"] as const, kept.start, DEFAULTS.start),
    iconsOnline: flag(kept.iconsOnline, DEFAULTS.iconsOnline),
    swipeBack: flag(kept.swipeBack, DEFAULTS.swipeBack),
    showBackButton: flag(kept.showBackButton, DEFAULTS.showBackButton),
    animations: flag(kept.animations, DEFAULTS.animations),
  };
}
/** Says whether it could be kept; if not, the choice lasts until the app is closed. */
export function saveSettings(settings: Settings, store: Store | undefined = storage()): boolean {
  try { if (!store) return false; store.setItem(KEY, JSON.stringify(settings)); return true; } catch { return false; }
}

/** Is this theme a dark one, given what the system prefers? */
export function isDark(theme: ThemeId, systemDark: boolean): boolean {
  const dark = THEMES.find((item) => item.id === theme)?.dark;
  return dark ?? systemDark;
}
const systemDark = () => typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;

/** Put the look on the page: light or dark, the palette, and the size of a note's text. */
export function applySettings(settings: Settings): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.theme = isDark(settings.theme, systemDark()) ? "dark" : "light";
  root.dataset.palette = settings.theme === "system" || settings.theme === "light" || settings.theme === "dark" ? "" : settings.theme;
  root.dataset.animations = settings.animations ? "on" : "off";
  root.style.setProperty("--note-size", `${settings.noteSize}px`);
}
/** Follow the system's light and dark while the person has not chosen one. */
export function followSystem(): void {
  applySettings(readSettings());
  if (typeof matchMedia === "function") matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => applySettings(readSettings()));
}

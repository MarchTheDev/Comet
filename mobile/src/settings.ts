/**
 * What the person chose about how Comet Mobile looks and behaves. It is kept
 * on this device only (a phone and a computer need not look alike), and a
 * setting that can't be read falls back to what the app starts with.
 */
import { rememberPlaces } from "../../shared/ts/lastPlace";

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
export type StartPart = "last" | "home" | "feeds" | "calendar" | "tools";
export const NOTE_SIZES = [15, 17, 19, 22] as const;

export interface Settings {
  theme: ThemeId;
  /** The Matterhorn at the top of Home. */
  mountain: boolean;
  /** The size of a note's text, in pixels. */
  noteSize: (typeof NOTE_SIZES)[number];
  /** What the app opens on: the pages that were open last, or one part of it. */
  start: StartPart;
  /** The icons of websites are asked for from the web (the site's name is told to an icon service). */
  iconsOnline: boolean;
  /** Pages, sheets and lists move when they appear. Off leaves the reduced-motion behaviour for everyone. */
  animations: boolean;
  /** A document opens where it was last looked at. */
  rememberPlace: boolean;
}
export const DEFAULTS: Settings = { theme: "system", mountain: true, noteSize: 17, start: "last", iconsOnline: true, animations: true, rememberPlace: true };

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
    start: oneOf(["last", "home", "feeds", "calendar", "tools"] as const, kept.start, DEFAULTS.start),
    iconsOnline: flag(kept.iconsOnline, DEFAULTS.iconsOnline),
    animations: flag(kept.animations, DEFAULTS.animations),
    rememberPlace: flag(kept.rememberPlace, DEFAULTS.rememberPlace),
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

/** Say whether places are remembered, and put the look on the page: light or dark, the palette, and the size of a note's text. */
export function applySettings(settings: Settings): void {
  rememberPlaces(settings.rememberPlace);
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.theme = isDark(settings.theme, systemDark()) ? "dark" : "light";
  root.dataset.palette = settings.theme === "system" || settings.theme === "light" || settings.theme === "dark" ? "" : settings.theme;
  root.dataset.animations = settings.animations ? "on" : "off";
  root.style.setProperty("--note-size", `${settings.noteSize}px`);
}
/** May things move? The setting says so, and the system's wish for less movement wins over it. */
export const moves = () => document.documentElement.dataset.animations !== "off" && !(typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
/** Follow the system's light and dark while the person has not chosen one. */
export function followSystem(): void {
  applySettings(readSettings());
  if (typeof matchMedia === "function") matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => applySettings(readSettings()));
}

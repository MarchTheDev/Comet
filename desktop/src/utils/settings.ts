import { dataBus } from "./dataBus";
import { storedObjectReadable } from "../../../shared/ts/portable";
import { readSpellLanguages, readSpellWords, systemLanguages, type SpellLanguage } from "./spelling";
import { DEFAULT_SHORTCUTS, readShortcuts, type Shortcuts } from "./shortcuts";

export type ThemePreference = "dark" | "light" | "system" | "emerald" | "rubellite" | "navy" | "0807-light" | "0807-dark" | "sakura" | "matcha" | "ember" | "gothic" | "frog" | "nightjar" | "onyx";
export type EditorFontSize = 14 | 16 | 18;

/** What the sidebar can show between All files and the folders, in the order it starts with. */
export const SIDEBAR_ITEMS = { favorites: "Favorites", calendar: "Calendar", subscriptions: "Subscriptions", rss: "RSS", tools: "Tools", templates: "Templates", tags: "Manage tags" } as const;
export type SidebarItemId = keyof typeof SIDEBAR_ITEMS;
export interface SidebarItem { id: SidebarItemId; shown: boolean }

/** Unknown entries are dropped, and entries the saved list doesn't have yet are added at the end. */
export function readSidebar(value: unknown): SidebarItem[] {
  const items: SidebarItem[] = [];
  const add = (id: unknown, shown: boolean) => {
    if (typeof id === "string" && Object.keys(SIDEBAR_ITEMS).includes(id) && !items.some((item) => item.id === id)) items.push({ id: id as SidebarItemId, shown });
  };
  if (Array.isArray(value)) for (const item of value) add(item?.id, item?.shown !== false);
  for (const id of Object.keys(SIDEBAR_ITEMS)) add(id, true);
  return items;
}

export interface Settings {
  sidebar: SidebarItem[];
  theme: ThemePreference;
  shortcuts: Shortcuts;
  editorFontSize: EditorFontSize;
  interfaceScale: number;
  textScale: number;
  todoArrowheads: boolean;
  autoCoverArt: boolean;
  spellcheck: boolean;
  /** A word is right when any of these languages knows it. */
  spellLanguages: SpellLanguage[];
  /** Words added to the dictionary from the right-click menu. */
  spellWords: string[];
  /** Letters settle in over a tenth of a second while typing, so fast writing reads as one motion. */
  reopenWorkspace: boolean;
  /** A document opens where it was last looked at. */
  rememberPlace: boolean;
  startInTray: boolean;
  closeToTray: boolean;
  /** Show the payments of the Subscriptions tool on the calendar. */
  subscriptionsOnCalendar: boolean;
  /** Ask an icon service for the icon of a subscription Comet has no mark for (the host name is sent). */
  subscriptionIconsOnline: boolean;
}

export const SETTINGS_KEY = "comet:settings:v1";
export const DEFAULT_SETTINGS: Settings = {
  theme: "system",
  sidebar: readSidebar(null),
  shortcuts: { ...DEFAULT_SHORTCUTS },
  editorFontSize: 16,
  interfaceScale: 100,
  textScale: 100,
  todoArrowheads: false,
  autoCoverArt: true,
  spellcheck: true,
  spellLanguages: systemLanguages(),
  spellWords: [],
  reopenWorkspace: true,
  rememberPlace: true,
  startInTray: false,
  closeToTray: false,
  subscriptionsOnCalendar: false,
  subscriptionIconsOnline: true,
};

type SettingsStorage = Pick<Storage, "getItem" | "setItem">;

function storage(): SettingsStorage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

/** Preferences are optional; invalid or unavailable storage must never block notes. */
export function readSettings(store: SettingsStorage | undefined = storage()): Settings {
  try {
    const raw = store?.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { ...DEFAULT_SETTINGS };
    const value = parsed as Partial<Settings> & { scaleVersion?: number };
    // Before v2, 120% was the new 100%. Preserve deliberately chosen
    // non-default sizes approximately; the old default adopts the new one.
    const oldTextScale = typeof value.textScale === "number" && Number.isFinite(value.textScale) && value.textScale >= 80 && value.textScale <= 140 ? value.textScale : 100;
    const textScale = value.scaleVersion === 2
      ? (typeof value.textScale === "number" && Number.isFinite(value.textScale) && value.textScale >= 65 && value.textScale <= 140 ? value.textScale : 100)
      : oldTextScale === 100 ? 100 : Math.max(65, Math.min(140, Math.round(oldTextScale / 1.2 / 5) * 5));
    return {
      theme: (["light", "system", "dark", "emerald", "rubellite", "navy", "0807-light", "0807-dark", "sakura", "matcha", "ember", "gothic", "frog", "nightjar", "onyx"] as unknown[]).includes(value.theme) ? value.theme as ThemePreference : DEFAULT_SETTINGS.theme,
      sidebar: readSidebar(value.sidebar),
      shortcuts: readShortcuts(value.shortcuts),
      editorFontSize: value.editorFontSize === 14 || value.editorFontSize === 16 || value.editorFontSize === 18 ? value.editorFontSize : DEFAULT_SETTINGS.editorFontSize,
      interfaceScale: typeof value.interfaceScale === "number" && Number.isFinite(value.interfaceScale) && value.interfaceScale >= 75 && value.interfaceScale <= 150 ? value.interfaceScale : DEFAULT_SETTINGS.interfaceScale,
      textScale,
      todoArrowheads: typeof value.todoArrowheads === "boolean" ? value.todoArrowheads : DEFAULT_SETTINGS.todoArrowheads,
      autoCoverArt: typeof value.autoCoverArt === "boolean" ? value.autoCoverArt : DEFAULT_SETTINGS.autoCoverArt,
      spellcheck: typeof value.spellcheck === "boolean" ? value.spellcheck : DEFAULT_SETTINGS.spellcheck,
      spellLanguages: readSpellLanguages(value.spellLanguages),
      spellWords: readSpellWords(value.spellWords),
      reopenWorkspace: typeof value.reopenWorkspace === "boolean" ? value.reopenWorkspace : DEFAULT_SETTINGS.reopenWorkspace,
      rememberPlace: typeof value.rememberPlace === "boolean" ? value.rememberPlace : DEFAULT_SETTINGS.rememberPlace,
      startInTray: typeof value.startInTray === "boolean" ? value.startInTray : DEFAULT_SETTINGS.startInTray,
      closeToTray: typeof value.closeToTray === "boolean" ? value.closeToTray : DEFAULT_SETTINGS.closeToTray,
      subscriptionsOnCalendar: typeof value.subscriptionsOnCalendar === "boolean" ? value.subscriptionsOnCalendar : DEFAULT_SETTINGS.subscriptionsOnCalendar,
      subscriptionIconsOnline: typeof value.subscriptionIconsOnline === "boolean" ? value.subscriptionIconsOnline : DEFAULT_SETTINGS.subscriptionIconsOnline,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** False when settings are stored but can't be read: the shortcuts in them must not be taken for "never changed". */
export function settingsReadable(store: SettingsStorage | undefined = storage()): boolean {
  try { return !!store && storedObjectReadable(store.getItem(SETTINGS_KEY)); } catch { return false; }
}

/** Returns whether preferences could be saved, so the UI can describe temporary settings. */
export function saveSettings(settings: Settings, store: SettingsStorage | undefined = storage()): boolean {
  try {
    if (!store) return false;
    store.setItem(SETTINGS_KEY, JSON.stringify({ ...settings, scaleVersion: 2 }));
    dataBus.touched("shortcuts");
    return true;
  } catch {
    return false;
  }
}

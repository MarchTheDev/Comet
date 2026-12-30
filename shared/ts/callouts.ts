/**
 * The callouts a note can hold: which types there are, how each looks, and
 * where they are used. How they are written and drawn in a note is in
 * `calloutBlocks.ts`; the pages where they are made are each app's own.
 *
 * A type is written in the file as `[!idea]`, the way Obsidian and GitHub do,
 * and can stand in three places:
 *
 *   > [!idea] Title        a block, `[!idea]-` closed and `[!idea]+` open
 *   ## [!idea] Title       a heading
 *   an [!idea]{word} here  inside a sentence
 *
 * The last two are how Callout Studio for Obsidian writes them
 * (github.com/Callout-Studio/obsidian); no code of it is used here.
 *
 * The types belong to the person, not to one workspace. They travel the way
 * the keyboard shortcuts do, in `.comet/callouts.json` (see `workspaceData.ts`).
 */
import { CALLOUT_ICONS, CALLOUT_ICON_WORDS } from "./calloutIcons";
import type { Json, Records } from "./portable";
import { DATA_FILE_NAMES, type DataKindSpec } from "./workspaceData";

export interface CalloutType {
  /** The word in the file. It never changes, so notes keep their callouts when the name does. */
  id: string;
  name: string;
  /** Other words that mean the same type. */
  also: string[];
  color: string;
  icon: string;
}
export const CALLOUT_LOOKS = { filled: "Filled", line: "Side line", outline: "Outline" } as const;
export type CalloutLook = keyof typeof CALLOUT_LOOKS;

const type = (id: string, name: string, color: string, icon: string, ...also: string[]): CalloutType => ({ id, name, color, icon, also });
/** The types Obsidian starts with, under the same words, so a note reads the same in both. */
export const BUILT_IN_CALLOUTS: readonly CalloutType[] = [
  type("note", "Note", "#3f7fd6", "pencil"),
  type("abstract", "Summary", "#1f9aa8", "clipboard-list", "summary", "tldr"),
  type("info", "Info", "#2b8fc4", "info"),
  type("todo", "To-do", "#5b74d8", "circle-check"),
  type("tip", "Tip", "#17977f", "flame", "hint", "important"),
  type("success", "Success", "#3a9a51", "check", "check", "done"),
  type("question", "Question", "#c98a12", "circle-question-mark", "help", "faq"),
  type("warning", "Warning", "#dd7a26", "triangle-alert", "caution", "attention"),
  type("failure", "Failure", "#d9534f", "x", "fail", "missing"),
  type("danger", "Danger", "#d63b5c", "zap", "error"),
  type("bug", "Bug", "#c2476f", "bug"),
  type("example", "Example", "#8461d1", "list"),
  type("quote", "Quote", "#7c8791", "quote", "cite"),
];
export const isBuiltIn = (id: string) => BUILT_IN_CALLOUTS.some((item) => item.id === id);

// --- words ---------------------------------------------------------------------------------------------------------------
/** The word a type is found by: `[!Idea|wide]` is `idea`. */
export const calloutWord = (kind: string) => kind.split("|")[0].trim().toLowerCase();
/** A name as a word that can stand between the brackets. */
export const wordOf = (name: string) => name.trim().toLowerCase().replace(/\s+/g, "-").replace(/[^\p{L}\p{N}_-]/gu, "").slice(0, 40);
const validWord = (word: unknown): word is string => typeof word === "string" && !!word && word === wordOf(word);
const titled = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

// --- the store --------------------------------------------------------------------------------------------------------------
const KEY = "comet:callouts:v1", PREFIX = "callout:";
export const MAX_CALLOUTS = 200;
type Store = Pick<Storage, "getItem" | "setItem">;
const browserStore = (): Store | undefined => { try { return typeof localStorage === "undefined" ? undefined : localStorage; } catch { return undefined; } };
/** Only what was made or changed here; the rest is as Comet starts with it. */
export interface CalloutSettings { types: CalloutType[]; look: CalloutLook }

/** One type as it was stored or as another device sent it, or null when it makes no sense: it ends up in a style sheet. */
function readType(id: string, value: unknown): CalloutType | null {
  if (!validWord(id) || !value || typeof value !== "object") return null;
  const { name, also, color, icon } = value as Record<string, unknown>;
  if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color)) return null;
  return {
    id, color: color.toLowerCase(),
    name: typeof name === "string" && name.trim() ? name.trim().slice(0, 60) : titled(id),
    also: Array.isArray(also) ? [...new Set(also.filter(validWord))].filter((word) => word !== id).slice(0, 20) : [],
    icon: typeof icon === "string" && Object.keys(CALLOUT_ICONS).includes(icon) ? icon : "pencil",
  };
}
function fromRecords(records: Record<string, unknown>): CalloutSettings {
  const types = Object.entries(records).flatMap(([key, value]) => (key.startsWith(PREFIX) ? readType(key.slice(PREFIX.length), value) ?? [] : []));
  const look = records.look;
  return { types: types.slice(0, MAX_CALLOUTS), look: typeof look === "string" && Object.keys(CALLOUT_LOOKS).includes(look) ? look as CalloutLook : "filled" };
}
function toRecords({ types, look }: CalloutSettings): Records {
  const records: Records = Object.fromEntries(types.map(({ id, ...rest }) => [PREFIX + id, rest as unknown as Json]));
  if (look !== "filled") records.look = look;
  return records;
}
/** Null when they can't be read just now, which is never taken for "none". */
function readRecords(store: Store | undefined): Records | null {
  if (!store) return null;
  try {
    const raw = store.getItem(KEY);
    if (raw === null) return {};
    const kept: unknown = JSON.parse(raw);
    return kept && typeof kept === "object" && !Array.isArray(kept) ? toRecords(fromRecords(kept as Record<string, unknown>)) : null;
  } catch { return null; }
}

let held: CalloutSettings | null = null;
const listeners = new Set<() => void>();
export const readCallouts = (store: Store | undefined = browserStore()): CalloutSettings => fromRecords(readRecords(store) ?? {});
const settings = () => (held ??= readCallouts());
export function saveCallouts(next: CalloutSettings, store: Store | undefined = browserStore()): boolean {
  try { if (!store) return false; store.setItem(KEY, JSON.stringify(toRecords(next))); } catch { return false; }
  held = null; styled = "";
  if (typeof document !== "undefined") styleCallouts(document);
  for (const listener of [...listeners]) listener();
  return true;
}
/** Told when a type was changed, here or by another device. */
export function onCalloutsChanged(listener: () => void): () => void { listeners.add(listener); return () => { listeners.delete(listener); }; }
/** How the keeper of the `.comet` files reads and writes them. */
export const calloutsKind = (store?: Store): DataKindSpec => ({
  id: "callouts", file: DATA_FILE_NAMES.callouts, shared: true,
  read: () => readRecords(store ?? browserStore()),
  write: (_vault, records) => saveCallouts(fromRecords(records), store ?? browserStore()),
});

// --- looking one up ------------------------------------------------------------------------------------------------------------
/** Every type: the person's own by name, then the ones Comet starts with, as they were changed. */
export function calloutTypes({ types }: CalloutSettings = settings()): CalloutType[] {
  const own = types.filter((item) => !isBuiltIn(item.id)).sort((a, b) => a.name.localeCompare(b.name));
  return [...own, ...BUILT_IN_CALLOUTS.map((item) => types.find((changed) => changed.id === item.id) ?? item)];
}
/** The type a word means. A type's own word comes before another's second one. */
export function calloutOf(kind: string, types: CalloutType[] = calloutTypes()): CalloutType | undefined {
  const word = calloutWord(kind);
  return types.find((item) => item.id === word) ?? types.find((item) => item.also.includes(word));
}
/** What a callout without a title of its own is called. */
export const calloutName = (kind: string) => calloutOf(kind)?.name ?? titled(kind.split("|")[0].trim());

// --- how they look ----------------------------------------------------------------------------------------------------------------
export const calloutIcon = (icon: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${CALLOUT_ICONS[icon] ?? CALLOUT_ICONS.pencil}</svg>`;
/** The icon as a shape for the style sheet to fill. */
export const calloutMask = (icon: string) => `url("data:image/svg+xml,${encodeURIComponent(calloutIcon(icon).replace("currentColor", "#000"))}")`;
export const cssText = (text: string) => `"${text.replace(/["\\\n\r<]/g, (sign) => `\\${sign.codePointAt(0)!.toString(16)} `)}"`;

/** One rule for each type: the same style sheet serves every note that is open, so a changed colour shows in all of them at once. */
export function calloutStyles(types: CalloutType[] = calloutTypes()): string {
  const rules = types.map((item) => {
    const words = [item.id, ...item.also].filter((word) => calloutOf(word, types) === item);
    return `${words.map((word) => `[data-callout=${cssText(word)}]`).join(",")}{--callout:${item.color};--callout-icon:${calloutMask(item.icon)};--callout-name:${cssText(item.name)}}`;
  });
  // A type nobody described: it is grey, and called by its word.
  return [`[data-callout]{--callout:#7c8791;--callout-icon:${calloutMask("pencil")};--callout-name:initial}`, ...rules].join("\n");
}
let styled = "";
/** Put the rules on the page. */
export function styleCallouts(page: Document): void {
  let sheet = page.getElementById("comet-callouts");
  if (sheet && styled) return;
  if (!sheet) { sheet = page.createElement("style"); sheet.id = "comet-callouts"; page.head.appendChild(sheet); }
  sheet.textContent = styled = calloutStyles();
  page.documentElement.dataset.calloutLook = settings().look;
}

// --- the studio -------------------------------------------------------------------------------------------------------------------------
let studio: ((id: string) => void) | null = null, kept: (() => void) | undefined;
/** The app says how its page for the types is opened, and what to do when a type was made in a note. */
export function onCalloutStudio(open: ((id: string) => void) | null, made?: () => void): void { studio = open; kept = made; }
export const calloutStudio = () => studio;

/** The callouts in a note's text, each with the line it is on, counted from 0. Code is left out. */
export function findCallouts(markdown: string): { word: string; line: number }[] {
  const found: { word: string; line: number }[] = [];
  let fence = "";
  markdown.split("\n").forEach((text, line) => {
    const mark = /^[\s>]*(`{3,}|~{3,})/.exec(text)?.[1];
    if (mark && (!fence || (mark[0] === fence[0] && mark.length >= fence.length))) { fence = fence ? "" : mark; return; }
    if (fence || !text.includes("[!")) return;
    const head = /^(?:\s{0,3}>[\s>]*|#{1,6}[ \t]+)\\?\[!([^\]\\[]+)\\?\]/.exec(text);
    if (head) found.push({ word: calloutWord(head[1]), line });
    for (const [, kind, after] of text.slice(head?.[0].length ?? 0).replace(/`[^`]*`/g, "").matchAll(/(?<!\\)\[!([^\]\\[]+)\](.?)/g))
      if (after === "{" || (!/[([:]/.test(after) && calloutOf(kind))) found.push({ word: calloutWord(kind), line });
  });
  return found.filter(({ word }) => word);
}

// --- for the pages where types are made ---------------------------------------------------------------------------------------------
/** Mid tones: each can still be read as a title on a light and on a dark page. */
export const CALLOUT_COLORS = ["#3f7fd6", "#2b8fc4", "#1f9aa8", "#17977f", "#3a9a51", "#7f9a2b", "#c98a12", "#dd7a26", "#d9534f", "#d63b5c", "#c2476f", "#b04fb8", "#8461d1", "#5b74d8", "#7c8791", "#96705a"];
/** The type of a word, to change; or a new one for it. */
export function calloutDraft(word: string, types: CalloutType[]): { draft: CalloutType; fresh: boolean } {
  const known = calloutOf(word, types);
  return known ? { draft: known, fresh: false } : { draft: { id: word, name: titled(word).replace(/-/g, " "), also: [], ...calloutGuess(word) }, fresh: true };
}
/** Words without accents, capitals and endings: "Recipes" is "recipe". */
const stems = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((word) => (word.length > 3 ? word.replace(/(?<!s)s$/, "") : word));
let known: Array<{ icon: string; own: string[]; more: string[] }> | null = null;
/** The icons these words speak of, the closest first. */
export function calloutIconsFor(text: string): string[] {
  known ??= Object.keys(CALLOUT_ICONS).map((icon) => { const [own, more = ""] = (CALLOUT_ICON_WORDS[icon] ?? "").split(" | "); return { icon, own: [...stems(icon), ...stems(own)], more: stems(more) }; });
  const words = stems(text).filter((word) => word.length > 1);
  const worth = (word: string, list: string[]) => (list.includes(word) ? 4 + 1 / (list.indexOf(word) + 1) : word.length > 2 && list.some((other) => other.startsWith(word)) ? 2 : list.some((other) => other.length > 3 && word.startsWith(other)) ? 1 : 0);
  return known.map(({ icon, own, more }, at) => ({ icon, at, score: words.reduce((sum, word, place) => sum + Math.max(worth(word, own) * 2, worth(word, more)) * (place ? 1 : 1.1), 0) }))
    .filter(({ score }) => score).sort((a, b) => b.score - a.score || a.at - b.at).map(({ icon }) => icon);
}
/** Where a thing has a colour of its own. */
const TINTS: Record<string, string> = {
  "#3a9a51": "leaf tree-pine sprout check thumbs-up recycle banknote apple",
  "#17977f": "wallet coins piggy-bank chart-line heart-pulse stethoscope hand-heart",
  "#1f9aa8": "map globe compass plane map-pin tent mountain",
  "#2b8fc4": "waves fish glass-water cloud snowflake umbrella ship",
  "#c98a12": "lightbulb star sun trophy crown key medal bell cookie beer",
  "#dd7a26": "chef-hat utensils soup pizza carrot flame triangle-alert",
  "#96705a": "coffee dog paw-print briefcase hammer landmark",
  "#d63b5c": "heart cake wine gift siren",
  "#c2476f": "flower party-popper music",
  "#d9534f": "octagon-alert circle-alert ban hand clapperboard",
  "#8461d1": "sparkles wand-sparkles brain gamepad-2 dices moon ghost",
  "#5b74d8": "book-open graduation-cap code terminal calendar",
};
/** An icon and a colour for a type by its name, for when nobody chose others. */
export function calloutGuess(name: string): { icon: string; color: string } {
  const icon = calloutIconsFor(name)[0] ?? "message-circle";
  let sum = 0;
  for (const char of name.toLowerCase()) sum = (sum * 31 + char.codePointAt(0)!) % 9973;
  return { icon, color: Object.keys(TINTS).find((color) => TINTS[color].split(" ").includes(icon)) ?? CALLOUT_COLORS[sum % CALLOUT_COLORS.length] };
}
/** A type made from a word written in a note, kept at once. */
export function createCallout(word: string): boolean {
  const now = settings(), id = wordOf(word);
  if (!id || calloutOf(id) || now.types.length >= MAX_CALLOUTS || !saveCallouts({ ...now, types: [...now.types, calloutDraft(id, []).draft] })) return false;
  kept?.();
  return true;
}
/** Where each word is used: how often in which notes. */
export type CalloutUses = Map<string, Map<string, number>>;
/** `paths` are the notes a search for "[!" named, so only those are read. */
export async function calloutUses(paths: string[], read: (path: string) => Promise<string | null>): Promise<CalloutUses> {
  const uses: CalloutUses = new Map();
  await Promise.all([...new Set(paths)].map(async (path) => {
    try {
      for (const { word } of findCallouts(await read(path) ?? "")) {
        if (!uses.has(word)) uses.set(word, new Map());
        uses.get(word)!.set(path, (uses.get(word)!.get(path) ?? 0) + 1);
      }
    } catch { /* gone or unreadable: it holds none */ }
  }));
  return uses;
}
/** The notes that use a type, by any of its words. */
export function notesWith(type: CalloutType, uses: CalloutUses | null, types: CalloutType[]): Array<[path: string, count: number]> {
  const notes = new Map<string, number>(), name = (path: string) => path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
  for (const [word, places] of uses ?? []) if (calloutOf(word, types)?.id === type.id) for (const [path, count] of places) notes.set(path, (notes.get(path) ?? 0) + count);
  return [...notes].sort(([a], [b]) => name(a).localeCompare(name(b), undefined, { numeric: true }));
}
/** The words in the notes that no type has. */
export const unknownWords = (uses: CalloutUses | null, types: CalloutType[]) => [...(uses ?? [])].filter(([word]) => !calloutOf(word, types) && wordOf(word) === word).sort(([a], [b]) => a.localeCompare(b));
/** The icons for a picker: what was searched, or all of them with the ones that fit the name first. */
export function calloutIconList(search: string, name: string): string[] {
  if (search.trim()) return calloutIconsFor(search);
  return [...new Set([...calloutIconsFor(name).slice(0, 6), ...Object.keys(CALLOUT_ICONS)])];
}
/** How each form is written in the file. */
export const calloutWays = (word: string) => ({ block: `> [!${word}] Title`, heading: `## [!${word}] Heading`, word: `[!${word}]{words}` });

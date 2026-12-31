/**
 * Spell check: finds the wrong words in what is being written and draws a line
 * under them.
 *
 * The dictionaries are read by the app itself (src-tauri/src/spelling.rs), the
 * same on every system. The line is drawn with the CSS Custom Highlight API,
 * which marks words without touching the page, so the editor never sees it and
 * nothing of it can reach a file. Notes, their tables, mind maps and edgeless
 * cards are all covered from here.
 *
 * Fields that show their words themselves (a calendar note, the Markdown view)
 * can't be marked this way and keep the system's own line. Their right-click
 * menu still corrects words with these dictionaries.
 */
import { invoke, isTauri } from "@tauri-apps/api/core";

export const SPELL_LANGUAGES = { en: "English (US)", "en-gb": "English (UK)", it: "Italiano", es: "Español", fr: "Français", de: "Deutsch" } as const;
export type SpellLanguage = keyof typeof SPELL_LANGUAGES;

/** The languages this computer is set to, and English. */
export function systemLanguages(tags: readonly string[] = typeof navigator === "undefined" ? [] : navigator.languages ?? []): SpellLanguage[] {
  const found = new Set<SpellLanguage>();
  for (const tag of tags) {
    const [language, region] = tag.toLowerCase().split("-");
    if (language === "en") found.add(!region || region === "us" ? "en" : "en-gb");
    else if (Object.keys(SPELL_LANGUAGES).includes(language)) found.add(language as SpellLanguage);
  }
  if (!found.has("en-gb")) found.add("en");
  return [...found];
}

export const readSpellLanguages = (value: unknown): SpellLanguage[] =>
  Array.isArray(value) ? [...new Set(value)].filter((item): item is SpellLanguage => typeof item === "string" && Object.keys(SPELL_LANGUAGES).includes(item)) : systemLanguages();

export const readSpellWords = (value: unknown): string[] =>
  Array.isArray(value) ? [...new Set(value)].filter((item): item is string => typeof item === "string" && item.length > 0 && item.length <= 64).slice(0, 5000) : [];

export interface SpellWord { word: string; start: number; end: number }

const WORD = /[\p{Script=Latin}\p{M}]+(?:['’][\p{Script=Latin}\p{M}]+)*/gu;
/** Addresses, file names, tags, code and anything with a digit are not words. */
const NOT_WORDS = /[\d_@\\#<>{}=]|:\/\/|[\p{L}]\.[\p{L}]{2}/u;

/** The words of a text that a dictionary can judge, and where they stand. */
export function spellWords(text: string): SpellWord[] {
  const words: SpellWord[] = [];
  // The number of a footnote ends the word it stands behind, and is not a part of it.
  text = text.replace(/\[\^[^\]\s]+\]/g, (ref) => "\0".repeat(ref.length));
  for (const chunk of text.matchAll(/[^\s\0]+/g)) {
    if (NOT_WORDS.test(chunk[0])) continue;
    for (const found of chunk[0].matchAll(WORD)) {
      const word = found[0];
      // One letter, NATO, iPhone: not mistakes.
      if (word.length < 2 || /\p{L}\p{Lu}/u.test(word)) continue;
      const start = chunk.index + found.index;
      words.push({ word, start, end: start + word.length });
    }
  }
  return words;
}

/** The word a place in the text touches. */
export const wordAt = (text: string, at: number): SpellWord | null => spellWords(text).find((word) => word.start <= at && at <= word.end) ?? null;

// --- asking the dictionaries ------------------------------------------------

let options: { enabled: boolean; languages: SpellLanguage[]; words: string[] } = { enabled: false, languages: [], words: [] };
let own = new Set<string>();
/** What the dictionaries said about each word: true is wrong. */
let judged = new Map<string, boolean>();

const plain = (word: string) => word.replace(/’/g, "'");
const isWrong = (word: string) => judged.get(plain(word)) === true && !own.has(plain(word).toLowerCase());

async function judge(words: string[]): Promise<void> {
  const known = judged;
  const unknown = [...new Set(words.map(plain))].filter((word) => !known.has(word));
  if (!unknown.length) return;
  const wrong = new Set(await invoke<string[]>("spell_check", { words: unknown, languages: options.languages }));
  for (const word of unknown) known.set(word, wrong.has(word));
}

/** What a word may have been, or null when nothing is wrong with it. */
export async function correctionsFor(word: string): Promise<string[] | null> {
  if (!options.enabled || !isTauri()) return null;
  try {
    await judge([word]);
    if (!isWrong(word)) return null;
    const list = await invoke<string[]>("spell_suggest", { word: plain(word), languages: options.languages });
    return word.includes("’") ? list.map((item) => item.replace(/'/g, "’")) : list;
  } catch {
    return null;
  }
}

// --- drawing the line ---------------------------------------------------------

const EDITORS = ".ProseMirror[contenteditable='true']";
/** Where the words are on the page. Those of the cards of mind maps and flowcharts, and of to-dos, lie under a text field that shows the same words while it is written in. */
const PLACES = `${EDITORS}, ${EDITORS} :is(.comet-mindmap-text, .comet-mindmap-note-text, .comet-mindmap-footnotes .comet-footnote-body), .whiteboard-todo-shown:not(.is-empty)`;
export const MARKED_FIELDS = ".comet-mindmap-field, .whiteboard-todo-input";
const SKIP = "code, pre, a, button, [contenteditable='false']";
const BLOCK = "p, h1, h2, h3, h4, h5, h6, li, td, th, div, summary, .comet-mindmap-text, .comet-mindmap-note-text";

interface Run { text: string; parts: { node: Text; start: number }[] }

/** The text of each block, whatever marks it is cut up by. */
function runsOf(root: Element): Run[] {
  const runs: Run[] = [];
  let block: Element | null = null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) =>
    node instanceof Element && node !== root && node.matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node instanceof Element) { if (node.tagName === "BR" && runs.length) runs[runs.length - 1].text += "\n"; continue; }
    const around = node.parentElement!.closest(BLOCK);
    if (around !== block || !runs.length) { runs.push({ text: "", parts: [] }); block = around; }
    const run = runs[runs.length - 1], before = run.parts[run.parts.length - 1];
    // Something that is not text stood between the two: code, a link, a picture.
    if (before && before.node.parentNode === node.parentNode && before.node.nextSibling !== node) run.text += "\0";
    run.parts.push({ node: node as Text, start: run.text.length });
    run.text += (node as Text).data;
  }
  return runs;
}

function rangeOf(run: Run, start: number, end: number): Range {
  const at = (offset: number, first: boolean) => run.parts.filter((part) => first ? part.start <= offset : part.start < offset).pop()!;
  const from = at(start, true), to = at(end, false), range = new Range();
  range.setStart(from.node, start - from.start);
  range.setEnd(to.node, end - to.start);
  return range;
}

/** A word is left alone until it is finished: the caret stands at its end, and it was just typed. */
let typing = false;
function beingTyped(run: Run, word: SpellWord): boolean {
  if (!typing) return false;
  const field = document.activeElement;
  if (field instanceof HTMLTextAreaElement) return Boolean(field.parentElement?.contains(run.parts[0].node)) && field.selectionStart === word.end;
  const { focusNode, focusOffset } = getSelection() ?? {};
  const part = run.parts.find(({ node }) => node === focusNode);
  return Boolean(part) && part!.start + focusOffset! === word.end;
}

let round = 0;
async function mark(): Promise<void> {
  const mine = ++round;
  if (!options.enabled) { CSS.highlights.delete("comet-spelling"); return; }
  // ponytail: every open text is read again after a pause in the writing. Judged words are remembered,
  // so it is quick; read only the changed block if a very long note ever makes it felt.
  const read = () => [...document.querySelectorAll(PLACES)].flatMap(runsOf).flatMap((run) => spellWords(run.text).map((word) => ({ run, word })));
  let found = read();
  if (found.some(({ word }) => !judged.has(plain(word.word)))) {
    try { await judge(found.map(({ word }) => word.word)); } catch { return; }
    if (mine !== round) return;
    found = read();
  }
  CSS.highlights.set("comet-spelling", new Highlight(...found.filter(({ run, word }) => isWrong(word.word) && !beingTyped(run, word)).map(({ run, word }) => rangeOf(run, word.start, word.end))));
}

let timer = 0;
const later = () => { clearTimeout(timer); timer = window.setTimeout(() => void mark(), 250); };
let started = false;

function start(): void {
  started = true;
  const places = `${PLACES}, ${MARKED_FIELDS}`;
  new MutationObserver((changes) => {
    if (changes.some(({ target, addedNodes }) => (target instanceof Element ? target : target.parentElement)?.closest(places)
      || [...addedNodes].some((node) => node instanceof Element && (node.matches(places) || node.querySelector(places))))) later();
  }).observe(document.body, { childList: true, characterData: true, subtree: true });
  document.addEventListener("input", () => { typing = true; }, true);
  for (const type of ["pointerdown", "keydown", "focusout"] as const) document.addEventListener(type, (event) => {
    if (!typing || (event instanceof KeyboardEvent && !/^(Arrow|Home|End|Page)/.test(event.key))) return;
    typing = false;
    later();
  }, true);
  // The system's own line would be a second one.
  document.addEventListener("focusin", (event) => {
    if (event.target instanceof HTMLElement && event.target.matches(`${EDITORS}, ${MARKED_FIELDS}`)) event.target.spellcheck = false;
  }, true);
}

/** Take what the settings say, now and whenever they change. */
export function setSpelling(next: typeof options): void {
  if (next.languages.join() !== options.languages.join()) judged = new Map();
  options = next;
  own = new Set(next.words.map((word) => plain(word).toLowerCase()));
  document.documentElement.spellcheck = next.enabled;
  if (!isTauri() || typeof CSS === "undefined" || !CSS.highlights) return;
  if (!started) start();
  later();
}

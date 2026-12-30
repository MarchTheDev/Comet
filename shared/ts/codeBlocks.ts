/**
 * Code in a note: the bar over it (language, copy, close, caption, more), the
 * numbers beside its lines and the colours of its words.
 *
 * All of it is kept in the first line of the fence, after the language, where
 * other readers of Markdown look for nothing:
 * ` ```js caption="How it starts" lines=off closed `. A block left as it is
 * stays a bare ` ```js `, and what another app wrote there is written back.
 */
import { Extension, type JSONContent } from "@tiptap/core";
import CodeBlock from "@tiptap/extension-code-block";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { blockIcon } from "./blockIcons";
import { closePopMenu, popMenu } from "./popMenu";

// --- languages ---------------------------------------------------------------------------------------------------------------
/** What the file calls it, its name, and the other words people write for it. */
const LANGUAGES: Array<[id: string, name: string, ...also: string[]]> = [
  ["", "Plain text", "text", "txt", "plaintext"], ["bash", "Bash", "sh", "zsh", "shell", "console"], ["c", "C", "h"], ["cpp", "C++", "c++", "cc", "hpp"], ["csharp", "C#", "cs", "c#"], ["css", "CSS"],
  ["dart", "Dart"], ["diff", "Diff", "patch"], ["dockerfile", "Dockerfile", "docker"], ["math", "Equation (LaTeX)", "latex", "tex"], ["go", "Go", "golang"], ["graphql", "GraphQL", "gql"],
  ["haskell", "Haskell", "hs"], ["html", "HTML", "xhtml"], ["ini", "INI, TOML", "toml"], ["java", "Java"], ["javascript", "JavaScript", "js", "jsx", "mjs", "cjs"], ["json", "JSON", "jsonc", "json5"],
  ["kotlin", "Kotlin", "kt"], ["less", "Less"], ["lua", "Lua"], ["makefile", "Makefile", "make", "mk"], ["markdown", "Markdown", "md"], ["objectivec", "Objective-C", "objc", "obj-c", "mm"], ["perl", "Perl", "pl"],
  ["php", "PHP"], ["powershell", "PowerShell", "ps1", "pwsh", "ps"], ["python", "Python", "py"], ["r", "R"], ["ruby", "Ruby", "rb"], ["rust", "Rust", "rs"], ["scala", "Scala"],
  ["scss", "SCSS"], ["sql", "SQL"], ["swift", "Swift"], ["typescript", "TypeScript", "ts", "tsx", "mts"], ["vbnet", "Visual Basic", "vb"], ["wasm", "WebAssembly", "wat"], ["xml", "XML", "svg", "rss", "plist"], ["yaml", "YAML", "yml"],
];
const languageOf = (word: string) => LANGUAGES.find(([id, , ...also]) => id === word.toLowerCase() || also.includes(word.toLowerCase()));
/** One nobody here knows keeps the name it has in the file. */
const languageName = (word: string) => languageOf(word)?.[1] ?? word;

// --- in the file -------------------------------------------------------------------------------------------------------------
interface CodeAttributes { language: string | null; caption: string; lineNumbers: boolean; collapsed: boolean; info: string }
const attributesOf = (node: { attrs?: Record<string, unknown> }) => node.attrs as unknown as CodeAttributes;

/** The words after ` ``` `. */
export function readCodeInfo(text: string): CodeAttributes {
  const [, language, after] = /^(\S*)([^]*)$/.exec(text.trim())!;
  let caption = "", lineNumbers = true, collapsed = false;
  const info = after
    .replace(/(^|\s)caption="([^"]*)"(?=\s|$)/, (_all, _space, words: string) => { caption = words.replace(/&#(\d+);/g, (_code, number: string) => String.fromCodePoint(Number(number))); return ""; })
    .replace(/\slines=off(?=\s|$)/, () => { lineNumbers = false; return ""; })
    .replace(/\sclosed(?=\s|$)/, () => { collapsed = true; return ""; })
    .trim();
  return { language: language || null, caption, lineNumbers, collapsed, info };
}

export function writeCode(attributes: CodeAttributes, code: string): string {
  const { language, caption, lineNumbers, collapsed, info } = attributes;
  const more = [info, caption && `caption="${caption.replace(/[&"`\\\n]/g, (sign) => `&#${sign.charCodeAt(0)};`)}"`, !lineNumbers && "lines=off", collapsed && "closed"].filter(Boolean).join(" ");
  // The first word is always read as the language, so with more to say plain text says that it is.
  const head = [language || (more && "text"), more].filter(Boolean).join(" ");
  // Code that holds a fence itself stands between signs it doesn't use.
  const sign = head.includes("`") || /^\s*```/m.test(code) ? "~" : "`";
  const longest = Math.max(2, ...[...code.matchAll(sign === "~" ? /^\s*(~+)/gm : /^\s*(`+)/gm)].map(([, run]) => run.length));
  const fence = sign.repeat(longest + 1);
  return `${fence}${head}\n${code}\n${fence}`;
}

// --- colours -------------------------------------------------------------------------------------------------------------------
type Paint = typeof import("./codeHighlight");
let paint: Paint | null = null, asked: Promise<Paint> | null = null;
const painted = new WeakMap<ProseMirrorNode, ReturnType<Paint["colorCode"]>>();
const colors = new PluginKey<DecorationSet>("cometCodeColors");
/** Code longer than this stays in one colour: it is read again at every letter typed. */
const LONGEST = 40_000;
const inColor = (node: ProseMirrorNode) => node.type.name === "codeBlock" && !!node.attrs.language && node.content.size > 0 && node.content.size < LONGEST;

/** Only a block that changed is read again. */
function recolor(set: DecorationSet, doc: ProseMirrorNode): DecorationSet {
  if (!paint) return set;
  doc.descendants((node, pos) => {
    if (node.type.name !== "codeBlock") return !node.isTextblock;
    const known = painted.get(node), start = pos + 1, old = set.find(start, pos + node.nodeSize - 1);
    if (known && known.length === old.length) return false;
    const pieces = known ?? (inColor(node) ? paint!.colorCode(node.textContent, String(node.attrs.language)) : []);
    painted.set(node, pieces);
    set = set.remove(old).add(doc, pieces.map(([from, to, kind]) => Decoration.inline(start + from, start + to, { class: `code-${kind}` })));
    return false;
  });
  return set;
}

const codeColors = () => new Plugin<DecorationSet>({
  key: colors,
  state: {
    init: (_config, { doc }) => recolor(DecorationSet.empty, doc),
    apply: (tr, set) => (tr.docChanged || tr.getMeta(colors) ? recolor(set.map(tr.mapping, tr.doc), tr.doc) : set),
  },
  props: { decorations: (state) => colors.getState(state) },
  view: (view) => {
    let gone = false;
    const ask = () => {
      if (paint) return;
      let any = false;
      view.state.doc.descendants((node) => { any ||= inColor(node); return !any && !node.isTextblock; });
      // Without its colours code still reads, so a piece that didn't load is asked for again at the next change.
      if (any) void (asked ??= import("./codeHighlight")).then((loaded) => { paint = loaded; if (!gone) view.dispatch(view.state.tr.setMeta(colors, true).setMeta("addToHistory", false)); }, () => { asked = null; });
    };
    ask();
    return { update: (_view, before) => { if (before.doc !== view.state.doc) ask(); }, destroy: () => { gone = true; closePopMenu(); } };
  },
});

// --- closed code ---------------------------------------------------------------------------------------------------------------
/** The closed block the caret is in, where nothing it does can be seen. */
function closedAt({ selection: { $head } }: EditorState): number | null {
  return $head.parent.type.name === "codeBlock" && $head.parent.attrs.collapsed ? $head.before() : null;
}
/** Open or close it. It is no step of the writing, so undo passes it by. */
const setClosed = (tr: Transaction, pos: number, closed: boolean) => tr.setNodeAttribute(pos, "collapsed", closed).setMeta("addToHistory", false);

function toggleClosed(view: EditorView, pos: number): void {
  const node = view.state.doc.nodeAt(pos);
  if (!node) return;
  const close = !node.attrs.collapsed, tr = setClosed(view.state.tr, pos, close), end = pos + node.nodeSize, { from, to } = tr.selection;
  // The caret goes on to the text under it, or above it.
  if (close && from < end && to > pos) {
    const near = Selection.findFrom(tr.doc.resolve(end), 1, true) ?? Selection.findFrom(tr.doc.resolve(pos), -1, true);
    if (near) tr.setSelection(near);
  }
  view.dispatch(tr);
}

const closedCode = () => new Plugin({
  key: new PluginKey("cometClosedCode"),
  view: () => ({
    // Walked into with the arrows, or gone to: it opens. A note that only opens with its caret there is left as it is.
    update: (view, before) => {
      const pos = view.hasFocus() && before.doc === view.state.doc && !before.selection.eq(view.state.selection) ? closedAt(view.state) : null;
      if (pos !== null) view.dispatch(setClosed(view.state.tr, pos, false));
    },
  }),
  props: {
    handleKeyDown: (view, event) => {
      const pos = event.key.length === 1 || /^(Enter|Backspace|Delete|Tab)$/.test(event.key) ? closedAt(view.state) : null;
      if (pos !== null) view.dispatch(setClosed(view.state.tr, pos, false));
      return false;
    },
  },
});

// --- the bar --------------------------------------------------------------------------------------------------------------------------
const svg = (body: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const SIGNS = {
  down: svg('<path d="m7 10 5 5 5-5"/>'),
  copy: blockIcon("copy"),
  copied: svg('<path d="m5.5 12.5 4.2 4.2 8.8-9.4"/>'),
  close: svg('<path d="m7.5 4.5 4.5 4.5 4.5-4.500M7.5 19.5 12 15l4.5 4.5"/>'),
  open: svg('<path d="m7.5 9 4.5-4.500L16.5 9M7.5 15l4.5 4.5 4.5-4.5"/>'),
  caption: svg('<rect x="4" y="4.5" width="16" height="9.5" rx="2"/><path d="M7.5 18.800h9"/>'),
  more: svg('<path d="M12 5.500v.01M12 12v.01M12 18.500v.01" stroke-width="2.6"/>'),
  numbers: blockIcon("numbered"), markdown: blockIcon("code"), duplicate: blockIcon("duplicate"), remove: blockIcon("trash"),
};

function button(page: Document, className: string, icon: string, label: string, run: () => void): HTMLButtonElement {
  const made = page.createElement("button");
  made.type = "button"; made.className = className; made.innerHTML = icon; made.title = label; made.setAttribute("aria-label", label);
  made.addEventListener("mousedown", (event) => event.preventDefault());
  made.addEventListener("click", (event) => { event.stopPropagation(); run(); });
  return made;
}

function menuRow(page: Document, label: string, role: string, run: () => void, icon = ""): HTMLButtonElement {
  const row = button(page, "", icon, label, () => { closePopMenu(); run(); }), words = page.createElement("span");
  words.textContent = label; row.append(words); row.removeAttribute("title"); row.setAttribute("role", role);
  return row;
}

function languageMenu(view: EditorView, anchor: HTMLElement, current: string, choose: (id: string) => void): void {
  const page = view.dom.ownerDocument, menu = page.createElement("div"), search = page.createElement("input"), list = page.createElement("div");
  menu.className = "comet-code-menu is-languages"; list.className = "comet-code-languages"; list.setAttribute("role", "menu"); list.setAttribute("aria-label", "Language");
  search.type = "text"; search.placeholder = "Find a language"; search.spellcheck = false; search.setAttribute("aria-label", "Find a language");
  const show = () => {
    const wanted = search.value.trim().toLowerCase(), now = languageOf(current);
    // Those that begin with what was typed come first.
    const rank = ([id, ...names]: string[]) => { const words = [id, ...names].map((word) => word.toLowerCase()); return words.includes(wanted) ? 0 : words.some((word) => word.startsWith(wanted)) ? 1 : words.some((word) => word.includes(wanted)) ? 2 : 3; };
    const found = wanted ? LANGUAGES.map((item) => [rank(item), item] as const).filter(([order]) => order < 3).sort((a, b) => a[0] - b[0]).map(([, item]) => item) : LANGUAGES;
    list.replaceChildren(...found.map((item) => { const row = menuRow(page, item[1], "menuitemradio", () => choose(item[0])); row.setAttribute("aria-checked", String(item === now)); return row; }));
    if (!found.length) list.textContent = "No language with that name";
  };
  search.addEventListener("input", show);
  search.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); list.querySelector("button")?.click(); } });
  show(); menu.append(search, list);
  const box = anchor.getBoundingClientRect();
  popMenu(view, menu, { x: box.left, top: box.top, bottom: box.bottom });
  // On a phone this would bring the keyboard over the list.
  if (!page.defaultView?.matchMedia?.("(pointer: coarse)").matches) search.focus({ preventScroll: true });
}

export const CodeBlockTools = CodeBlock.extend({
  addAttributes() {
    const kept = (name: string, initial: unknown, read: (value: string) => unknown) => ({
      default: initial,
      parseHTML: (element: HTMLElement) => { const value = element.getAttribute(name); return value === null ? initial : read(value); },
    });
    return {
      ...this.parent?.(),
      caption: { ...kept("data-caption", "", String), renderHTML: ({ caption }) => (caption ? { "data-caption": caption } : {}) },
      lineNumbers: { ...kept("data-lines", true, (value) => value !== "off"), renderHTML: ({ lineNumbers }) => (lineNumbers ? {} : { "data-lines": "off" }) },
      collapsed: { ...kept("data-closed", false, () => true), renderHTML: ({ collapsed }) => (collapsed ? { "data-closed": "" } : {}) },
      info: { ...kept("data-info", "", String), renderHTML: ({ info }) => (info ? { "data-info": info } : {}) },
    };
  },
  parseMarkdown(token, helpers) {
    // A fence may stand up to three spaces in. The base took one that did for something else and left it out of the note.
    const node = this.parent!(token.codeBlockStyle === "indented" ? token : { ...token, raw: token.raw?.trimStart() }, helpers) as JSONContent;
    return Array.isArray(node) ? node : { ...node, attrs: { ...node.attrs, ...readCodeInfo(token.lang ?? "") } };
  },
  renderMarkdown: (node) => writeCode(attributesOf(node), (node.content ?? []).map((part: JSONContent) => part.text ?? "").join("")),
  addNodeView() {
    return ({ node: first, view, getPos }) => {
      const page = view.dom.ownerDocument, make = (tag: string, className: string) => { const element = page.createElement(tag); element.className = className; return element; };
      let node = first, captioning = false, lines = 0, copied: ReturnType<typeof setTimeout> | undefined;
      const dom = make("div", "comet-code"), bar = make("div", "comet-code-bar"), body = make("div", "comet-code-body"), numbers = make("div", "comet-code-numbers");
      const pre = make("pre", "comet-code-text"), contentDOM = make("code", ""), caption = make("textarea", "comet-code-caption") as HTMLTextAreaElement, count = make("span", "comet-code-count");
      const change = (make: (tr: Transaction, pos: number) => Transaction, focus = true) => { const pos = getPos(); if (pos === undefined || !view.editable) return; view.dispatch(closeHistory(make(view.state.tr, pos))); if (focus) view.focus(); };
      const write = (text: string, on: HTMLButtonElement) => {
        void navigator.clipboard?.writeText(text).then(() => {
          on.innerHTML = SIGNS.copied; on.title = "Copied"; on.classList.add("is-done");
          clearTimeout(copied);
          copied = setTimeout(() => { on.innerHTML = SIGNS.copy; on.title = "Copy"; on.classList.remove("is-done"); }, 1400);
        });
      };

      const language = button(page, "comet-code-language", "", "Language", () => { if (view.editable) languageMenu(view, language, String(node.attrs.language ?? ""), (id) => change((tr, pos) => tr.setNodeAttribute(pos, "language", id || null))); });
      const copy = button(page, "", SIGNS.copy, "Copy", () => write(node.textContent, copy));
      const fold = button(page, "", SIGNS.close, "Collapse", () => { const pos = getPos(); if (pos !== undefined) toggleClosed(view, pos); });
      const addCaption = button(page, "is-writing", SIGNS.caption, "Caption", () => { captioning = !captioning || !!node.attrs.caption; show(); if (captioning) caption.focus(); else view.focus(); });
      const more = button(page, "is-writing", SIGNS.more, "More", () => {
        const menu = make("div", "comet-code-menu"), box = more.getBoundingClientRect(), row = (label: string, icon: string, run: () => void, role = "menuitem") => { const made = menuRow(page, label, role, run, icon); menu.append(made); return made; };
        menu.setAttribute("role", "menu"); menu.setAttribute("aria-label", "Code block");
        // An equation has no lines to count, and on a board long lines wrap, so there are no numbers beside them.
        if (node.attrs.language !== "math" && !dom.closest(".whiteboard-prose")) row("Line numbers", SIGNS.numbers, () => change((tr, pos) => tr.setNodeAttribute(pos, "lineNumbers", !node.attrs.lineNumbers)), "menuitemcheckbox").setAttribute("aria-checked", String(node.attrs.lineNumbers));
        row("Copy as Markdown", SIGNS.markdown, () => write(writeCode(attributesOf(node), node.textContent), copy));
        row("Duplicate", SIGNS.duplicate, () => change((tr, pos) => tr.insert(pos + node.nodeSize, node.copy(node.content)).setSelection(TextSelection.create(tr.doc, pos + node.nodeSize + 1)).scrollIntoView()));
        row("Delete", SIGNS.remove, () => change((tr, pos) => {
          const $pos = tr.doc.resolve(pos), end = pos + node.nodeSize;
          if ($pos.parent.canReplace($pos.index(), $pos.index() + 1)) tr.delete(pos, end); else tr.replaceWith(pos, end, tr.doc.type.schema.nodes.paragraph.create());
          return tr.setSelection(Selection.near(tr.doc.resolve(Math.min(pos, tr.doc.content.size))));
        })).classList.add("is-danger");
        popMenu(view, menu, { x: box.right - 200, top: box.top, bottom: box.bottom });
      });
      const gap = make("span", "comet-code-gap");
      bar.append(language, count, gap, copy, fold, addCaption, more);
      for (const element of [bar, numbers, caption]) element.contentEditable = "false";
      numbers.setAttribute("aria-hidden", "true");
      caption.rows = 1; caption.placeholder = "Write a caption"; caption.setAttribute("aria-label", "Caption");
      const fit = () => { caption.style.height = "auto"; if (caption.scrollHeight) caption.style.height = `${caption.scrollHeight}px`; };
      caption.addEventListener("input", () => { fit(); const words = caption.value.replace(/\n/g, " "), pos = getPos(); if (pos !== undefined) view.dispatch(view.state.tr.setNodeAttribute(pos, "caption", words)); });
      caption.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === "Escape") { event.preventDefault(); caption.blur(); view.focus(); } });
      caption.addEventListener("blur", () => { captioning = false; show(); });
      pre.append(contentDOM); body.append(numbers, pre); dom.append(bar, body, caption);

      function show(): void {
        const { language: word, caption: words, lineNumbers, collapsed } = attributesOf(node), text = node.textContent;
        dom.classList.toggle("is-closed", collapsed);
        dom.classList.toggle("has-numbers", lineNumbers && word !== "math");
        language.innerHTML = SIGNS.down; language.prepend(languageName(word ?? ""));
        language.setAttribute("aria-label", `Language: ${languageName(word ?? "")}`);
        fold.innerHTML = collapsed ? SIGNS.open : SIGNS.close; fold.title = collapsed ? "Expand" : "Collapse";
        fold.setAttribute("aria-label", fold.title); fold.setAttribute("aria-expanded", String(!collapsed));
        const now = text.split("\n").length;
        if (now !== lines) { lines = now; numbers.textContent = Array.from({ length: now }, (_line, index) => index + 1).join("\n"); count.textContent = now === 1 ? "1 line" : `${now} lines`; }
        caption.hidden = !words && !captioning; caption.readOnly = !view.editable;
        if (caption.value !== words) caption.value = words;
        if (!caption.hidden) fit();
      }
      show();
      // Only on the page can it be told how tall a long caption is.
      if (node.attrs.caption) page.defaultView?.requestAnimationFrame(fit);
      return {
        dom, contentDOM,
        update: (next) => { if (next.type !== node.type) return false; node = next; show(); return true; },
        stopEvent: (event) => event.target instanceof Element && (bar.contains(event.target) || caption.contains(event.target)),
        ignoreMutation: (change) => change.type !== "selection" && !contentDOM.contains(change.target),
        destroy: () => clearTimeout(copied),
      };
    };
  },
});

/** Beside the block and not in it: noteExtensions.ts adds its keys to the block, and what stands there would then be added twice. */
export const CodeBlockPlugins = Extension.create({ name: "codeBlockPlugins", addProseMirrorPlugins: () => [codeColors(), closedCode()] });

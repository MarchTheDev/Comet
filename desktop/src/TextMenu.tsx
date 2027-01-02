import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { BetweenHorizontalStart, BetweenVerticalStart, BookPlus, ClipboardPaste, ClipboardType, Copy, ExternalLink, ImageIcon, Link2, Pencil, Plus, Scissors, Superscript, TextSelect, Trash2 } from "lucide-react";
import { openExternalWebUrl } from "./utils/linkEmbeds";
import { blockMarkdown, copyWhole } from "../../shared/ts/copyBlocks";
import { closeFootnoteCard } from "../../shared/ts/footnoteCard";
import { correctionsFor, MARKED_FIELDS, spellWords, wordAt } from "./utils/spelling";
import { caretSpot, deleteLine, insertLine, tableAt } from "./utils/tableActions";

interface Item { label: string; icon?: ReactNode; keys?: string; danger?: boolean; correction?: boolean; run?: () => void }
interface Menu { x: number; y: number; groups: Item[][] }
/** What was pressed: the word there and how to put another in its place, and what else can be done with it. */
interface Target { word?: string; replace?: (word: string) => void; groups: Item[][] }

const mac = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);
const keys = (key: string) => (mac ? `⌘${key}` : `Ctrl+${key}`);
const SIZE = 16;
const TEXT_INPUTS = "textarea, input:not([type]), input[type=text], input[type=search], input[type=url], input[type=email], input[type=tel], input[type=number], input[type=password]";

/** Paste as the keyboard does: the page gets the same event, so pictures, tables and links land the way they always do. */
async function paste(into: HTMLElement, plain: boolean): Promise<void> {
  into.focus({ preventScroll: true });
  // Where the system allows it this is the real thing (WebKit on Linux).
  if (!plain && document.execCommand("paste")) return;
  const data = new DataTransfer();
  try {
    if (plain) data.setData("text/plain", await navigator.clipboard.readText());
    else for (const item of await navigator.clipboard.read()) for (const type of item.types) {
      const blob = await item.getType(type);
      if (type.startsWith("text/")) data.setData(type, await blob.text());
      else if (type.startsWith("image/")) data.items.add(new File([blob], `image.${type.slice(6)}`, { type }));
    }
  } catch {
    window.dispatchEvent(new CustomEvent("comet:notice", { detail: `Couldn't read the clipboard. ${keys("V")} still pastes.` }));
    return;
  }
  const event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
  if (into.dispatchEvent(event)) document.execCommand("insertText", false, data.getData("text/plain"));
}

const command = (on: HTMLElement, name: "cut" | "copy") => () => { on.focus({ preventScroll: true }); document.execCommand(name); };
const copyItem = (on: HTMLElement): Item => ({ label: "Copy", icon: <Copy size={SIZE} />, keys: keys("C"), run: command(on, "copy") });
const cutItem = (on: HTMLElement): Item => ({ label: "Cut", icon: <Scissors size={SIZE} />, keys: keys("X"), run: command(on, "cut") });
const pasteItem = (on: HTMLElement): Item => ({ label: "Paste", icon: <ClipboardPaste size={SIZE} />, keys: keys("V"), run: () => void paste(on, false) });
const allItem = (run: () => void): Item => ({ label: "Select all", icon: <TextSelect size={SIZE} />, keys: keys("A"), run });

function caretAt(x: number, y: number): { node: Node; offset: number } | null {
  const place = document.caretPositionFromPoint?.(x, y);
  if (place) return { node: place.offsetNode, offset: place.offset };
  const range = document.caretRangeFromPoint?.(x, y);
  return range ? { node: range.startContainer, offset: range.startOffset } : null;
}

function writeIn(field: HTMLInputElement | HTMLTextAreaElement, start: number, end: number, word: string): void {
  field.focus({ preventScroll: true });
  field.setSelectionRange(start, end);
  document.execCommand("insertText", false, word);
}

function fieldTarget(field: HTMLInputElement | HTMLTextAreaElement, event: MouseEvent): Target {
  const { selectionStart: from, selectionEnd: to } = field;
  const selected = from !== to, writable = !field.readOnly && !field.disabled;
  const caret = caretAt(event.clientX, event.clientY);
  const at = selected || caret?.node !== field ? from : caret.offset;
  // A field that says it holds no prose (an address, a code) is not corrected.
  const prose = field.type !== "password" && (field.getAttribute("spellcheck") !== "false" || field.matches(MARKED_FIELDS));
  const found = writable && prose && at !== null ? wordAt(field.value, at) : null;
  return {
    word: found?.word,
    replace: found ? (word) => writeIn(field, found.start, found.end, word) : undefined,
    groups: [[...(selected && writable ? [cutItem(field)] : []), ...(selected ? [copyItem(field)] : []), ...(writable ? [pasteItem(field)] : [])], field.value ? [allItem(() => { field.focus(); field.select(); })] : []],
  };
}

function editorTarget(editor: Editor, event: MouseEvent): Target {
  const { view } = editor, dom = view.dom;
  const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
  const { from, to, empty } = view.state.selection;
  // As in every editor, a press outside the selection moves the caret there first.
  if (pos !== undefined && (empty || pos < from || pos > to) && view.state.doc.resolve(pos).parent.isTextblock) view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
  view.focus();
  const { selection, doc } = view.state;
  const target: Target = { groups: [] };
  const $pos = pos === undefined ? null : doc.resolve(pos);
  if ($pos?.parent.isTextblock && !$pos.parent.type.spec.code) {
    const found = wordAt($pos.parent.textBetween(0, $pos.parent.content.size, undefined, "\0"), $pos.parentOffset);
    if (found) {
      target.word = found.word;
      target.replace = (word) => { view.dispatch(view.state.tr.insertText(word, $pos.start() + found.start, $pos.start() + found.end)); view.focus(); };
    }
  }
  target.groups.push([
    ...(selection.empty ? [] : [cutItem(dom), copyItem(dom)]), pasteItem(dom),
    { label: "Paste as plain text", icon: <ClipboardType size={SIZE} />, keys: mac ? "⇧⌘V" : "Ctrl+Shift+V", run: () => void paste(dom, true) },
  ]);
  const spot = caretSpot(editor);
  const table = spot && tableAt(editor, spot.pos);
  if (spot && table) target.groups.push([
    { label: "Copy table", icon: <Copy size={SIZE} />, run: () => void copyWhole(blockMarkdown(editor, table)) },
    { label: "Insert row below", icon: <BetweenHorizontalStart size={SIZE} />, run: () => insertLine(editor, spot, "row", spot.row + 1) },
    { label: "Insert column right", icon: <BetweenVerticalStart size={SIZE} />, run: () => insertLine(editor, spot, "col", spot.col + 1) },
    { label: "Delete row", icon: <Trash2 size={SIZE} />, danger: true, run: () => deleteLine(editor, spot, "row") },
    { label: "Delete column", icon: <Trash2 size={SIZE} />, danger: true, run: () => deleteLine(editor, spot, "col") },
  ]);
  target.groups.push([allItem(() => { editor.commands.focus(); editor.commands.selectAll(); })]);
  return target;
}

/** A box of a mind map or a flowchart, or the words on an arrow, that isn't being written. Its own keys and buttons do the work, so the map stays the only one that changes itself. */
function cardTarget(card: HTMLElement, event: MouseEvent): Target {
  card.focus({ preventScroll: true });
  const press = (key: string, ctrlKey = false) => card.dispatchEvent(new KeyboardEvent("keydown", { key, ctrlKey, bubbles: true, cancelable: true }));
  const caret = caretAt(event.clientX, event.clientY);
  const note = card.querySelector(".comet-mindmap-note-text"), inNote = Boolean(caret && note?.contains(caret.node));
  const field = () => { if (inNote) press("Enter", true); else press("F2"); return card.querySelector("textarea"); };
  const words = inNote ? note : card.querySelector(".comet-mindmap-text");
  // Counted from the first of the words: a footnote's number stands between them as a piece of its own.
  const before = words && caret && words.contains(caret.node) ? document.createRange() : null;
  if (before) { before.setStart(words!, 0); before.setEnd(caret!.node, caret!.offset); }
  const found = before ? wordAt(words!.textContent ?? "", before.toString().length) : null;
  const flow = Boolean(card.closest(".is-flow")), arrow = card.matches(".comet-flow-word");
  const more = card.querySelector<HTMLButtonElement>(".comet-mindmap-more");
  return {
    word: found?.word,
    replace: found ? (word) => { const open = field(); if (open) { writeIn(open, found.start, found.end, word); open.blur(); card.focus({ preventScroll: true }); } } : undefined,
    groups: [
      [...(more ? [{ label: flow ? "Add next step" : "Add branch", icon: <Plus size={SIZE} />, run: () => more.click() }] : []), { label: inNote ? "Edit note" : arrow ? "Edit words" : "Rename", icon: <Pencil size={SIZE} />, run: () => void field() }, ...(card.closest(".is-read-only") ? [] : [{ label: "Add footnote", icon: <Superscript size={SIZE} />, run: () => { card.focus({ preventScroll: true }); card.dispatchEvent(new KeyboardEvent("keydown", { key: "f", code: "KeyF", ctrlKey: true, altKey: true, bubbles: true, cancelable: true })); } }])],
      [...(card.classList.contains("is-root") ? [] : [copyItem(card)]), { label: flow ? "Copy flowchart" : "Copy mind map", icon: <Copy size={SIZE} />, run: () => card.closest(".comet-mindmap")?.querySelector<HTMLButtonElement>(".comet-mindmap-copy")?.click() }, pasteItem(card)],
      card.classList.contains("is-root") ? [] : [{ label: arrow ? "Delete arrow" : flow ? "Delete step" : "Delete branch", icon: <Trash2 size={SIZE} />, keys: "Del", danger: true, run: () => { card.focus({ preventScroll: true }); press("Delete"); } }],
    ],
  };
}

/** A footnote in the list under a map or a flowchart. It is written in the card its press opens, so that card makes the correction. */
function footnoteTarget(note: HTMLElement, event: MouseEvent): Target {
  const body = note.querySelector(".comet-footnote-body"), caret = caretAt(event.clientX, event.clientY);
  if (!body || !caret || !body.contains(caret.node)) return { groups: [] };
  const before = document.createRange(), text = body.textContent ?? "";
  before.setStart(body, 0); before.setEnd(caret.node, caret.offset);
  const found = wordAt(text, before.toString().length);
  // Bold and links are written with signs the list doesn't show, so the word is found by its turn among its likes.
  const alike = (within: string) => spellWords(within).filter((word) => word.word === found?.word);
  const turn = found ? alike(text).findIndex((word) => word.start === found.start) : -1;
  return { groups: [], word: found?.word, replace: (word) => {
    note.click();
    document.querySelector<HTMLButtonElement>(".comet-footnote-card [aria-label='Edit']")?.click();
    const field = document.querySelector<HTMLTextAreaElement>(".comet-footnote-card textarea"), at = field && alike(field.value)[turn];
    if (at) writeIn(field, at.start, at.end, word);
    closeFootnoteCard();
  } };
}

async function copyPicture(image: HTMLImageElement): Promise<void> {
  const png = async () => {
    const bitmap = await createImageBitmap(await (await fetch(image.currentSrc || image.src)).blob());
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
    return new Promise<Blob>((done, fail) => canvas.toBlob((blob) => blob ? done(blob) : fail(new Error("empty picture")), "image/png"));
  };
  try { await navigator.clipboard.write([new ClipboardItem({ "image/png": png() })]); }
  catch { window.dispatchEvent(new CustomEvent("comet:notice", { detail: "Couldn't copy this picture." })); }
}

function targetOf(event: MouseEvent): Target | null {
  const on = event.target instanceof Element ? event.target : null;
  if (!on) return null;
  const field = on.closest<HTMLInputElement | HTMLTextAreaElement>(TEXT_INPUTS);
  if (field) return fieldTarget(field, event);
  // The words on a short arrow lie under the buttons of the step beside them.
  const map = ".comet-mindmap:not(.is-read-only)", grow = on.closest(`${map} .comet-mindmap-grow`);
  const word = grow && document.elementsFromPoint(event.clientX, event.clientY).find((element) => element.matches(".comet-flow-word"));
  const card = (word ?? on).closest<HTMLElement>(`${map} [data-mindmap-card]`);
  if (card) return cardTarget(card, event);
  const footnote = on.closest<HTMLElement>(`${map} .comet-mindmap-footnotes .comet-footnote`);
  if (footnote) return footnoteTarget(footnote, event);
  const picture = on.closest("img");
  const link = on.closest<HTMLAnchorElement>("a[href^='http']");
  const groups: Item[][] = [];
  if (picture) groups.push([{ label: "Copy picture", icon: <ImageIcon size={SIZE} />, run: () => void copyPicture(picture) }]);
  if (link) groups.push([
    { label: "Open link", icon: <ExternalLink size={SIZE} />, run: () => openExternalWebUrl(link.href) },
    { label: "Copy link address", icon: <Link2 size={SIZE} />, run: () => void navigator.clipboard?.writeText(link.href).catch(() => undefined) },
  ]);
  const dom = on.closest<HTMLElement & { editor?: Editor }>(".ProseMirror");
  if (dom?.editor?.isEditable && !on.closest("[contenteditable='false']")) {
    const target = editorTarget(dom.editor, event);
    return { ...target, groups: [...groups, ...target.groups] };
  }
  const selection = getSelection();
  if (selection && !selection.isCollapsed && selection.containsNode(on, true)) groups.push([{ label: "Copy", icon: <Copy size={SIZE} />, keys: keys("C"), run: () => void document.execCommand("copy") }]);
  return { groups };
}

/**
 * The right-click menu of everything that has none of its own: text in notes,
 * tables, mind maps, cards and fields, with corrections for a wrong word on
 * top. It takes the place of the system's menu everywhere in the app.
 */
export function TextMenu({ onLearn }: { onLearn: (word: string) => void }) {
  const [menu, setMenu] = useState<Menu | null>(null);
  const [active, setActive] = useState(-1);
  const ref = useRef<HTMLDivElement>(null);
  const learn = useRef(onLearn);
  learn.current = onLearn;

  useEffect(() => {
    let latest = 0;
    const open = async (event: MouseEvent) => {
      const mine = ++latest;
      setMenu(null);
      // Another part of the app has opened its own menu, or wants none.
      if (event.defaultPrevented) return;
      event.preventDefault();
      const target = targetOf(event);
      if (!target) return;
      const { word, replace } = target;
      const corrections = word && replace ? await correctionsFor(word) : null;
      if (mine !== latest) return;
      const groups = [...target.groups];
      if (corrections) groups.unshift([
        ...(corrections.length ? corrections.map((label) => ({ label, correction: true, run: () => replace!(label) })) : [{ label: "No suggestions" }]),
      ], [{ label: "Add to dictionary", icon: <BookPlus size={SIZE} />, run: () => learn.current(word!) }]);
      const shown = groups.filter((group) => group.length);
      setActive(-1);
      if (shown.length) setMenu({ x: event.clientX, y: event.clientY, groups: shown });
    };
    const listen = (event: MouseEvent) => void open(event);
    window.addEventListener("contextmenu", listen);
    return () => window.removeEventListener("contextmenu", listen);
  }, []);

  useLayoutEffect(() => {
    const box = ref.current;
    if (!box || !menu) return;
    const scale = Number(document.documentElement.style.zoom) || 1;
    const { width, height } = box.getBoundingClientRect();
    box.style.left = `${Math.max(8, Math.min(menu.x, innerWidth - width - 8)) / scale}px`;
    box.style.top = `${Math.max(8, Math.min(menu.y, innerHeight - height - 8)) / scale}px`;
  }, [menu]);

  const items = menu?.groups.flat() ?? [];
  const choose = (item: Item | undefined) => { if (!item?.run) return; setMenu(null); item.run(); };
  const latest = useRef({ items, active, choose });
  latest.current = { items, active, choose };

  // The words keep the keyboard while the menu is open, so what was selected stays selected.
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const outside = (event: Event) => { if (!ref.current?.contains(event.target as Node)) close(); };
    const key = (event: KeyboardEvent) => {
      const { items, active, choose } = latest.current;
      // Not a key of the keyboard: what was chosen here is being done.
      if (!event.isTrusted || ["Shift", "Control", "Alt", "Meta"].includes(event.key)) return;
      const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
      if (!step && event.key !== "Enter" && event.key !== "Escape") { close(); return; }
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") close();
      else if (event.key === "Enter") { if (active >= 0) choose(items[active]); else close(); }
      else {
        let next = active < 0 && step < 0 ? 0 : active;
        do next = (next + step + items.length) % items.length; while (!items[next].run);
        setActive(next);
      }
    };
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("scroll", outside, true);
    window.addEventListener("wheel", outside, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("scroll", outside, true);
      window.removeEventListener("wheel", outside, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, [menu]);

  if (!menu) return null;
  let index = -1;
  return createPortal(
    <div ref={ref} className="context-menu text-menu" role="menu" aria-label="Text options" aria-activedescendant={active >= 0 ? `text-menu-${active}` : undefined} style={{ left: 0, top: 0 }} onMouseDown={(event) => event.preventDefault()} onContextMenu={(event) => event.preventDefault()} onPointerLeave={() => setActive(-1)}>
      {menu.groups.map((group, at) => [
        at > 0 && <div key={`line-${at}`} className="context-divider" role="separator" />,
        ...group.map((item) => {
          const mine = ++index;
          return <button key={mine} id={`text-menu-${mine}`} type="button" role="menuitem" tabIndex={-1} disabled={!item.run} className={`${item.danger ? "danger" : ""}${item.correction ? " is-correction" : ""}${mine === active ? " is-active" : ""}`} onPointerMove={() => { if (item.run) setActive(mine); }} onClick={() => choose(item)}>
            {item.icon}<span>{item.label}</span>{item.keys && <small>{item.keys}</small>}
          </button>;
        }),
      ])}
    </div>,
    document.body,
  );
}

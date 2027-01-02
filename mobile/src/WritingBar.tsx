/**
 * The row of buttons under a note that is being written, and what can take
 * the keyboard's place: the keys that shape the text, and the gamepad. Its
 * right pad moves the caret, its left pad the line; the keys between them do
 * what fits: blocks, the selection, or the table the caret is in. Swiping
 * goes from the one to the other, and the same button again brings the
 * keyboard back.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { blockMarkdown, copyWhole } from "../../shared/ts/copyBlocks";
import { alignColumn, caretSpot, columnAlign, deleteLine, deleteTable, duplicateLine, insertLine, moveLine, tableAt } from "../../shared/ts/tableActions";
import { newNoteFileFolder } from "../../shared/ts/noteMedia";
import { slashCommands, toggleMentionMenu } from "../../shared/ts/triggerMenus";
import { Icon, More as Art } from "./icons";
import { slide, useLeaving } from "./motion";
import { copy, directionOf, indent, moveUnit, paste, removeUnit, selectUnit, step, type Direction } from "./padActions";
import { useApp } from "./App";
import { useAttach } from "./Attach";
import { openable, openInBrowser } from "./LinkSheet";
import { bringIn } from "./create";
import { addFootnote } from "../../shared/ts/footnoteBlocks";
import { openCalloutMenu } from "../../shared/ts/calloutBlocks";
import { isMedia } from "./NoteView";
import { nameOf, noteRelativeHref, parentOf, titleOf } from "./paths";
import { ChoiceSheet, Menu, Sheet } from "./ui";

/** The sizes and colours offered for text. The colours are the desktop app's. */
export const TEXT_SIZES = [{ label: "Small", value: "13px" }, { label: "Normal", value: "" }, { label: "Large", value: "20px" }, { label: "Larger", value: "24px" }, { label: "Huge", value: "32px" }] as const;
export const TEXT_COLOURS = ["#e78383", "#efa768", "#e8cf72", "#8bc49f", "#78b5cf", "#9c9fe1", "#ca91c2", "#9fb4c0"] as const;

/** A finger that rests on a pad goes on moving: after a moment, and then this often. */
const HOLD = 340, AGAIN = 75;
/** The button must not take the caret out of the note, or the keyboard would close. */
const still = { onPointerDown: (event: React.PointerEvent) => event.preventDefault(), onMouseDown: (event: React.MouseEvent) => event.preventDefault() };

/** The two pads look different, as Obsidian's do: four drops for the line, one piece for the caret. */
function Pad({ kind, label, names, icons, act }: { kind: "drops" | "cross"; label: string; names: Record<Direction, string>; icons?: Record<Direction, ReactNode>; act: (direction: Direction) => void }) {
  const now = useRef(act); now.current = act;
  const timer = useRef(0), pad = useRef<HTMLDivElement>(null);
  const [pressed, setPressed] = useState<Direction | null>(null);
  const held = useRef<Direction | null>(null);
  const toward = (event: React.PointerEvent) => { const box = pad.current!.getBoundingClientRect(); return directionOf(event.clientX - box.left - box.width / 2, event.clientY - box.top - box.height / 2); };
  const go = (direction: Direction | null) => {
    window.clearTimeout(timer.current);
    held.current = direction; setPressed(direction);
    if (!direction) return;
    now.current(direction);
    const again = () => { if (held.current) { now.current(held.current); timer.current = window.setTimeout(again, AGAIN); } };
    timer.current = window.setTimeout(again, HOLD);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <div ref={pad} className={`pad is-${kind}`} role="group" aria-label={label} data-pressed={pressed ?? undefined}
      onPointerDown={(event) => { event.preventDefault(); pad.current?.setPointerCapture?.(event.pointerId); go(toward(event)); }}
      onPointerMove={(event) => { if (held.current) { const next = toward(event); if (next !== held.current) go(next); } }}
      onPointerUp={() => go(null)} onPointerCancel={() => go(null)} onMouseDown={(event) => event.preventDefault()} onContextMenu={(event) => event.preventDefault()}>
      {kind === "cross" ? <svg className="pad-shape" viewBox="0 0 100 100" aria-hidden="true"><path d="M50 1C61 1 66 8 69 19C71 27 73 29 81 31C92 34 99 39 99 50S92 66 81 69C73 71 71 73 69 81C66 92 61 99 50 99S34 92 31 81C29 73 27 71 19 69C8 66 1 61 1 50S8 34 19 31C27 29 29 27 31 19C34 8 39 1 50 1Z" /></svg> : null}
      {(["up", "left", "right", "down"] as const).map((direction) => (
        // A finger is followed by the pad itself; this is for a screen reader and a keyboard.
        <button key={direction} type="button" className={`pad-key is-${direction}`} aria-label={names[direction]} onClick={(event) => { if (event.detail === 0) act(direction); }}>{icons ? <span>{icons[direction]}</span> : <span className="pad-arrow">{Art.chevronUp()}</span>}</button>
      ))}
    </div>
  );
}

/**
 * A finger dragged on the writing bar moves only what of the bar can still move that way. Without this an
 * iPhone takes the drag for the page's and pushes the whole app about under the keyboard.
 */
function useHeld(bar: { current: HTMLElement | null }) {
  useEffect(() => {
    const element = bar.current;
    if (!element) return;
    let x = 0, y = 0;
    const start = (event: TouchEvent) => { x = event.touches[0].clientX; y = event.touches[0].clientY; };
    const move = (event: TouchEvent) => {
      const dx = event.touches[0].clientX - x, dy = event.touches[0].clientY - y;
      x += dx; y += dy;
      const sideways = Math.abs(dx) > Math.abs(dy), by = sideways ? dx : dy;
      for (let node = event.target as Element | null; node && element.contains(node); node = node.parentElement) {
        const size = sideways ? node.clientWidth : node.clientHeight, all = sideways ? node.scrollWidth : node.scrollHeight, at = sideways ? node.scrollLeft : node.scrollTop;
        if (all > size + 1 && (by > 0 ? at > 0 : at + size < all - 1)) return;
      }
      if (event.cancelable) event.preventDefault();
    };
    element.addEventListener("touchstart", start, { passive: true });
    element.addEventListener("touchmove", move, { passive: false });
    return () => { element.removeEventListener("touchstart", start); element.removeEventListener("touchmove", move); };
  }, [bar]);
}

export function WritingBar({ editor, path, editLink, onDone }: { editor: Editor; /** The note, which can hold pictures and link to files; a card on a board has no room for them. */ path?: string; /** Goes up when the link the caret is in is to be changed. */ editLink?: number; onDone: () => void }) {
  const app = useApp();
  const [keys, setKeys] = useState<"format" | "pad" | "insert" | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [sheet, setSheet] = useState<"size" | "colour" | "link" | null>(null);
  const [address, setAddress] = useState("");
  /** The words that carry the link, and as they were; null where they can't be typed here (more than one line is chosen). */
  const [words, setWords] = useState<string | null>("");
  const linkFrom = useRef({ words: "", address: "" });
  const pages = useRef<HTMLDivElement>(null), whole = useRef<HTMLDivElement>(null);
  useLeaving(whole, (copy) => slide(copy, { transform: "translateY(100%)" }));
  const { view, state } = editor;

  /** Put the phone's own keyboard away, or bring it back, with the caret staying where it is. */
  const show = (next: typeof keys) => {
    if (!next !== !keys) {
      if (next) view.dom.setAttribute("inputmode", "none"); else view.dom.removeAttribute("inputmode");
      view.dom.blur(); view.focus();
    }
    setKeys(next);
  };
  useEffect(() => () => view.dom?.removeAttribute("inputmode"), [view]);
  /** Swiped from one to the other: which it is, is known once it has come to rest. */
  const settled = useRef(0);
  useEffect(() => () => window.clearTimeout(settled.current), []);
  const opened = useRef(false);
  useLayoutEffect(() => {
    const row = pages.current;
    if (keys === "insert") editor.commands.scrollIntoView();
    if (!row) { opened.current = false; return; }
    row.scrollTo?.({ left: keys === "pad" ? row.clientWidth : 0, behavior: opened.current ? "smooth" : "instant" });
    if (!opened.current) editor.commands.scrollIntoView();
    opened.current = true;
  }, [keys, editor]);

  // The bar is there with the keyboard, or with what stands in its place; without both there is nothing at the foot but the app's own bar.
  const here = editor.isFocused || keys !== null || sheet !== null;
  useEffect(() => { document.documentElement.classList.toggle("is-writing", here); return () => document.documentElement.classList.remove("is-writing"); }, [here]);

  const chain = () => editor.chain().focus();
  const on = (name: string, attrs?: Record<string, unknown>) => editor.isActive(name, attrs);
  const key = (label: string, icon: ReactNode, act: () => void, active = false, disabled = false, name = "key") => (
    <button key={label} type="button" className={active ? `${name} is-on` : name} aria-label={label} title={label} aria-pressed={active} disabled={disabled} {...still} onClick={act}>{icon}</button>
  );
  const bar = (label: string, icon: ReactNode, act: () => void, active = false, disabled = false, name = "format") => key(label, icon, act, active, disabled, name);
  const caps = (name: string, ...inside: ReactNode[]) => <div key={name} className="caps" style={{ flex: inside.length }}>{inside}</div>;

  // --- what the keys do ------------------------------------------------------------------------------------------------
  const list = (kind: "bulletList" | "orderedList" | "taskList") => () => { if (kind === "bulletList") chain().toggleBulletList().run(); else if (kind === "orderedList") chain().toggleOrderedList().run(); else chain().toggleTaskList().run(); };
  const math = () => { if (on("codeBlock", { language: "math" })) chain().setParagraph().run(); else chain().setCodeBlock({ language: "math" } as { language: string }).run(); };
  /** Something that stands by itself goes under the line, not through the middle of it. */
  const under = () => { const { $from } = editor.state.selection; return $from.parent.isTextblock ? chain().setTextSelection($from.end()) : chain(); };
  const attach = useAttach({
    picture: (src, alt) => {
      if (editor.isDestroyed) return;
      // In the place of an empty line, else under the line or the picture that is chosen; writing goes on under it.
      const { $from, to } = editor.state.selection, line = $from.parent.isTextblock && $from.depth > 0;
      chain().insertContentAt(line ? { from: $from.parent.content.size ? $from.after() : $from.before(), to: $from.after() } : to, [{ type: "image", attrs: { src, alt } }, { type: "paragraph" }]).run();
    },
    // A film, music or a PDF stands in the note as a picture does; any other file is linked to. What is shown is kept with the files of notes, which no list shows; what is linked to is kept beside the note.
    file: (file) => {
      const shown = isMedia(file.name);
      void bringIn(app, [file], shown ? newNoteFileFolder() : parentOf(path ?? ""), path).then(([place]) => {
        if (!place || editor.isDestroyed) return;
        const name = nameOf(place), address = noteRelativeHref(path ?? "", place);
        if (shown) under().insertContent([{ type: "image", attrs: { src: address, alt: titleOf(place).replace(/[[\]|]/g, " ") } }, { type: "paragraph" }]).run();
        else chain().setTextSelection(editor.state.selection.to).insertContent([{ type: "text", text: name, marks: [{ type: "link", attrs: { href: address } }] }, { type: "text", text: " " }]).run();
      });
    },
  });
  const table = () => under().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
  const link = () => {
    // With the caret in a link, the whole of it is what is changed.
    if (on("link")) editor.commands.extendMarkRange("link");
    const { $from, $to, from, to } = editor.state.selection, href = String(editor.getAttributes("link").href ?? "");
    const chosen = $from.sameParent($to) && $from.parent.isTextblock ? editor.state.doc.textBetween(from, to) : null;
    linkFrom.current = { words: chosen ?? "", address: href };
    setWords(chosen); setAddress(href); setSheet("link");
  };
  const asked = useRef(editLink);
  useEffect(() => { if (asked.current !== editLink) { asked.current = editLink; link(); } });
  const setLink = () => {
    setSheet(null);
    // A bare "example.org" is a web address; "Rome.md" and what was there before stay as they are.
    const to = address.trim(), bare = to !== linkFrom.current.address && /^[^\s/:]+\.[a-z]{2,}(?:[/?#:]|$)/i.test(to) && !/\.(?:md|markdown|txt|pdf|png|jpe?g|edgeless|todo)$/i.test(to);
    const href = bare ? `https://${to}` : to, text = words?.trim() ? words : "";
    if (!href) chain().unsetLink().run();
    else if (words !== null && (text !== linkFrom.current.words || !text)) chain().insertContent({ type: "text", text: text || to, marks: [{ type: "link", attrs: { href } }] }).run();
    else chain().setLink({ href }).run();
  };

  const spot = selecting ? null : caretSpot(editor), grid = spot && tableAt(editor, spot.pos);
  const rows = grid?.childCount ?? 0, cols = grid?.firstChild?.childCount ?? 0, align = spot && grid ? columnAlign(grid, spot.col) : "left";
  const leftPad = (direction: Direction) => {
    // Held down, the note has changed since the bar was drawn: what is there now is what counts.
    if (!view.hasFocus()) view.focus();
    const back = direction === "up" || direction === "left", there = selecting ? null : caretSpot(editor);
    if (selecting) step(view, direction, "anchor");
    else if (there) {
      const axis = direction === "up" || direction === "down" ? "row" : "col", to = there[axis] + (back ? -1 : 1), box = tableAt(editor, there.pos);
      if (box && to >= 0 && to < (axis === "row" ? box.childCount : box.firstChild!.childCount)) moveLine(editor, there, axis, to);
    } else if (direction === "up" || direction === "down") { const tr = moveUnit(editor.state, back ? -1 : 1); if (tr) view.dispatch(tr); }
    else indent(editor, back ? -1 : 1);
  };
  const all = state.selection.from <= 1 && state.selection.to >= state.doc.content.size - 1;
  const middle = selecting ? [[
    key("Cut", Art.cut(), () => copy(view, true)), key("Copy", Art.copy(), () => copy(view)), key("Paste", Art.paste(), () => void paste(view))], [
    key("Select the block", Art.callout(), () => { view.dispatch(selectUnit(editor.state)); view.focus(); }), key("Select everything", Art.select(), () => { if (all) chain().setTextSelection(state.selection.head).run(); else chain().selectAll().run(); }, all)], [
    key("Bold", Art.bold(), () => chain().toggleBold().run(), on("bold")), key("Highlight", Art.marker(), () => chain().toggleHighlight().run(), on("highlight")), key("Link", Art.link(), link, on("link")),
  ]] : spot ? [[
    key("Add a row", Art.rowAfter(), () => insertLine(editor, spot, "row", spot.row + 1)), key("Add a column", Art.colAfter(), () => insertLine(editor, spot, "col", spot.col + 1)),
    key("Duplicate the row", Art.copy(), () => duplicateLine(editor, spot, "row"))], [
    key("Remove the row", Art.rowGone(), () => deleteLine(editor, spot, "row"), false, rows < 2), key("Remove the column", Art.colGone(), () => deleteLine(editor, spot, "col"), false, cols < 2),
    key("Copy the table", Art.copyTable(), () => { if (grid) void copyWhole(blockMarkdown(editor, grid)).then((done) => app.say(done ? "Table copied." : "Couldn't copy it.")); })], [
    ...(["left", "center", "right"] as const).map((way) => key(way === "center" ? "Centre the column" : `Column to the ${way}`, way === "left" ? Art.alignLeft() : way === "center" ? Art.alignCenter() : Art.alignRight(), () => alignColumn(editor, spot, align === way ? "left" : way), align === way))],
  ] : [[
    key("List", Art.bullets(), list("bulletList"), on("bulletList")), key("Numbered list", Art.numbers(), list("orderedList"), on("orderedList")),
    key("To-do list", Art.todo(), list("taskList"), on("taskList"))], [
    key("Quote", Art.quote(), () => chain().toggleBlockquote().run(), on("blockquote")), key("Callout", Art.callout(), () => { if (on("callout")) chain().toggleCallout().run(); else openCalloutMenu(editor); }, on("callout")),
    key("Code block", Art.code(), () => chain().toggleCodeBlock().run(), on("codeBlock"))], [
    key("Equation", Art.math(), math, on("codeBlock", { language: "math" })),
    path === undefined ? key("Bold", Art.bold(), () => chain().toggleBold().run(), on("bold")) : key("Put in", Art.clip(), attach.open), key("Table", Art.table(), table),
  ]];
  const trash = selecting ? "Delete the selection" : spot ? "Delete the table" : "Delete the line";
  const names = (up: string, down: string, left: string, right: string) => ({ up, down, left, right });
  const heading = (level: 0 | 1 | 2 | 3 | 4 | 5) => key(level ? `Heading ${level}` : "Ordinary text", <b className="key-text">{level ? `H${level}` : "Body"}</b>, () => { if (level) chain().setHeading({ level }).run(); else chain().setParagraph().run(); }, level ? on("heading", { level }) : on("paragraph") && !on("heading"));
  /** What the backspace and return keys of a keyboard do, which is away while these are used. */
  const erase = () => { if (!state.selection.empty) chain().deleteSelection().run(); else chain().command(({ commands }) => commands.first([() => commands.undoInputRule(), () => commands.deleteSelection(), () => commands.joinBackward(), () => commands.selectNodeBackward(), () => commands.command(({ tr }) => { const { from, $from } = tr.selection; if (!$from.parentOffset) return false; tr.delete(from - 1, from); return true; })])).run(); };
  const enter = () => { view.focus(); editor.commands.keyboardShortcut("Enter"); };
  const commands = keys === "insert" ? slashCommands(editor).filter((item) => !/^(text|heading\d|headings46|bullets|numbered|task|image)$/.test(item.id)) : [];
  const insert = (run: () => void) => () => { show(null); run(); };
  useHeld(whole);
  const colour = String(editor.getAttributes("textStyle").color ?? ""), size = String(editor.getAttributes("textStyle").fontSize ?? "");

  return (
    <div ref={whole} className={here ? "writing" : "writing is-away"} data-keys={keys ?? undefined}>
      <div className="formats" role="toolbar" aria-label="Writing">
        <div className="formats-row">
          {path === undefined ? null : bar("Put in", Art.clip(), attach.open)}
          {bar("Gamepad", Art.gamepad(), () => show(keys === "pad" ? null : "pad"), keys === "pad")}
          {bar("Link", Art.link(), link, on("link"))}
          {bar("Link a note", <b className="key-text">[[ ]]</b>, () => { show(null); chain().run(); toggleMentionMenu(editor); })}
          {bar("Undo", Art.undo(), () => chain().undo().run(), false, !editor.can().undo())}
          {bar("Redo", Art.redo(), () => chain().redo().run(), false, !editor.can().redo())}
          {bar("Shape of the text", <b className="key-text">Aa</b>, () => show(keys === "format" ? null : "format"), keys === "format")}
          {bar("Insert", Art.insert(), () => show(keys === "insert" ? null : "insert"), keys === "insert")}
        </div>
        {bar("Done", Icon.close(), () => { setKeys(null); view.dom.blur(); onDone(); }, false, false, "format is-round")}
      </div>
      {attach.element}
      {keys === "insert" ? (
        <div className="inserts" role="group" aria-label="Insert">
          {[...new Set(commands.map((item) => item.group))].map((group) => (
            <section key={group}>
              <h3>{group}</h3>
              <div className="inserts-grid">
                {commands.filter((item) => item.group === group).map((item) => (
                  <button key={item.id} type="button" className="insert" {...still} onClick={insert(item.run)}><span aria-hidden="true" dangerouslySetInnerHTML={{ __html: item.icon }} />{item.label}</button>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : keys ? (
        <>
          <div ref={pages} className="keys" onScroll={(event) => { const row = event.currentTarget; window.clearTimeout(settled.current); settled.current = window.setTimeout(() => setKeys((now) => (now === "format" || now === "pad" ? (row.scrollLeft > row.clientWidth / 2 ? "pad" : "format") : now)), 120); }}>
            <div className="keys-page is-format" role="group" aria-label="Shape of the text" inert={keys !== "format"}>
              <div className="key-row is-sizes">{([1, 2, 3, 4, 5, 0] as const).map(heading)}</div>
              <div className="key-row">
                {caps("marks", key("Bold", Art.bold(), () => chain().toggleBold().run(), on("bold")), key("Italic", Art.italic(), () => chain().toggleItalic().run(), on("italic")), key("Strike through", Art.strike(), () => chain().toggleStrike().run(), on("strike")), key("Code", Art.code(), () => chain().toggleCode().run(), on("code")))}
                {caps("colours", key("Highlight", Art.marker(), () => chain().toggleHighlight().run(), on("highlight")), key("Text colour", <span className="format-colour" style={colour ? { color: colour } : undefined}>{Art.colour()}</span>, () => setSheet("colour"), !!colour))}
              </div>
              <div className="key-row">
                {caps("lists", key("List", Art.bullets(), list("bulletList"), on("bulletList")), key("Numbered list", Art.numbers(), list("orderedList"), on("orderedList")), key("To-do list", Art.todo(), list("taskList"), on("taskList")))}
                {caps("steps", key("Indent less", Art.outdent(), () => indent(editor, -1)), key("Indent more", Art.indent(), () => indent(editor, 1)))}
                {caps("erase", key("Backspace", Art.erase(), erase))}
              </div>
              <div className="key-row">
                {caps("links", key("Link", Art.link(), link, on("link")), key("Footnote", <b className="key-text">x<sup>1</sup></b>, () => addFootnote(editor)), key("Quote", Art.quote(), () => chain().toggleBlockquote().run(), on("blockquote")))}
                {caps("more", key("Text size", Art.size(), () => setSheet("size"), !!size), key("Divider", Art.divider(), () => under().setHorizontalRule().run()))}
                {caps("enter", key("New line", Art.enter(), enter))}
              </div>
            </div>
            <div className="keys-page is-pad" role="group" aria-label="Gamepad" inert={keys !== "pad"}>
              <div className="pads">
                <div className="pads-side">
                  <Pad kind="drops" label={selecting ? "Start of the selection" : spot ? "Move the row or column" : "Move the line"} act={leftPad} icons={selecting || spot ? undefined : { up: Art.lineUp(), down: Art.lineDown(), left: Art.outdent(), right: Art.indent() }}
                    names={selecting ? names("Start up", "Start down", "Start left", "Start right") : spot ? names("Row up", "Row down", "Column left", "Column right") : names("Line up", "Line down", "Line out", "Line in")} />
                  <div className="caps">
                    {key(trash, Art.trash(), () => { if (selecting) chain().deleteSelection().run(); else if (spot) deleteTable(editor, spot); else { view.dispatch(removeUnit(editor.state)); view.focus(); } }, false, selecting && state.selection.empty, "key is-danger")}
                    {key("Select", Art.select(), () => { if (selecting) view.dispatch(state.tr.setSelection(TextSelection.near(state.selection.$head))); setSelecting(!selecting); view.focus(); }, selecting)}
                  </div>
                </div>
                <div className="pads-middle">{middle.map((group, index) => <div key={index} className="caps">{group}</div>)}</div>
                <div className="pads-side">
                  <Pad kind="cross" label={selecting ? "End of the selection" : "Move the caret"} act={(direction) => step(view, direction, selecting ? "head" : "both")}
                    names={selecting ? names("End up", "End down", "End left", "End right") : names("Caret up", "Caret down", "Caret left", "Caret right")} />
                  {key("Backspace", Art.erase(), erase)}
                  {key("New line", Art.enter(), enter, false, false, "key is-wide-key")}
                </div>
              </div>
            </div>
          </div>
          <div className="keys-dots" aria-hidden="true"><i className={keys === "format" ? "is-on" : ""} /><i className={keys === "pad" ? "is-on" : ""} /></div>
        </>
      ) : null}
      {sheet === "size" ? (
        <ChoiceSheet title="Text size" onClose={() => setSheet(null)} choices={TEXT_SIZES.map((item) => ({ label: item.label, icon: size === item.value ? Icon.check() : null, run: () => { if (item.value) chain().setFontSize(item.value).run(); else chain().unsetFontSize().run(); } }))} />
      ) : null}
      {sheet === "colour" ? (
        <Menu title="Text colour" onClose={() => setSheet(null)}>
          <div className="swatches">
            <button type="button" className={colour ? "swatch is-none" : "swatch is-none is-on"} aria-label="The usual colour" onClick={() => { setSheet(null); chain().unsetColor().run(); }}>A</button>
            {TEXT_COLOURS.map((item) => <button key={item} type="button" className={colour.toLowerCase() === item ? "swatch is-on" : "swatch"} style={{ background: item }} aria-label={`Colour ${item}`} onClick={() => { setSheet(null); chain().setColor(item).run(); }} />)}
          </div>
        </Menu>
      ) : null}
      {sheet === "link" ? (
        <Sheet title={linkFrom.current.address ? "Edit link" : "Add link"} onClose={() => setSheet(null)}>
          <form className="form" onSubmit={(event) => { event.preventDefault(); setLink(); }}>
            {words === null ? null : <label className="field"><span>Text</span><input value={words} onChange={(event) => setWords(event.target.value)} placeholder="The address itself" autoComplete="off" /></label>}
            <label className="field"><span>Address</span><input autoFocus value={address} onChange={(event) => setAddress(event.target.value)} inputMode="url" autoCapitalize="none" autoComplete="off" autoCorrect="off" spellCheck={false} placeholder="example.org" /></label>
            <div className="form-actions is-stack">
              <button type="submit" className="button is-main" disabled={!address.trim()}>Save</button>
              {openable(linkFrom.current.address) ? <button type="button" className="button" onClick={() => { setSheet(null); openInBrowser(app, linkFrom.current.address); }}>Open in browser</button> : null}
              {linkFrom.current.address ? <button type="button" className="button" onClick={() => { setSheet(null); chain().unsetLink().run(); }}>Remove the link</button> : null}
            </div>
          </form>
        </Sheet>
      ) : null}
    </div>
  );
}

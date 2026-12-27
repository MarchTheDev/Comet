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
import { alignColumn, caretSpot, columnAlign, deleteLine, deleteTable, duplicateLine, insertLine, moveLine, tableAt } from "../../shared/ts/tableActions";
import { newNoteFileFolder } from "../../shared/ts/noteMedia";
import { openSlashMenuAt } from "../../shared/ts/triggerMenus";
import { Icon, More as Art } from "./icons";
import { slide, useLeaving } from "./motion";
import { copy, directionOf, indent, moveUnit, paste, removeUnit, selectUnit, step, type Direction } from "./padActions";
import { useApp } from "./App";
import { useAttach } from "./Attach";
import { bringIn } from "./create";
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

/** The two pads look different, as what they move is: the cross shoves the whole line, the stick leads the caret and leans where it goes. */
function Pad({ kind, caption, label, names, icons, act }: { kind: "cross" | "stick"; caption: string; label: string; names: Record<Direction, string>; icons?: Record<Direction, ReactNode>; act: (direction: Direction) => void }) {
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
      {(["up", "left", "right", "down"] as const).map((direction) => (
        // A finger is followed by the pad itself; this is for a screen reader and a keyboard.
        <button key={direction} type="button" className={`pad-key is-${direction}`} aria-label={names[direction]} onClick={(event) => { if (event.detail === 0) act(direction); }}>{icons ? icons[direction] : <span className="pad-arrow">{Art.arrow()}</span>}</button>
      ))}
      <span className="pad-middle" aria-hidden="true">{kind === "stick" ? Art.caret() : null}<small>{caption}</small></span>
    </div>
  );
}

export function WritingBar({ editor, path, onDone }: { editor: Editor; /** The note, which can hold pictures and link to files; a card on a board has no room for them. */ path?: string; onDone: () => void }) {
  const app = useApp();
  const [keys, setKeys] = useState<"format" | "pad" | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [sheet, setSheet] = useState<"size" | "colour" | "link" | null>(null);
  const [address, setAddress] = useState("");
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
    if (!row) { opened.current = false; return; }
    row.scrollTo?.({ left: keys === "pad" ? row.clientWidth : 0, behavior: opened.current ? "smooth" : "instant" });
    if (!opened.current) editor.commands.scrollIntoView();
    opened.current = true;
  }, [keys, editor]);

  const chain = () => editor.chain().focus();
  const on = (name: string, attrs?: Record<string, unknown>) => editor.isActive(name, attrs);
  const key = (label: string, icon: ReactNode, act: () => void, active = false, disabled = false, name = "key") => (
    <button key={label} type="button" className={active ? `${name} is-on` : name} aria-label={label} title={label} aria-pressed={active} disabled={disabled} {...still} onClick={act}>{icon}</button>
  );
  const bar = (label: string, icon: ReactNode, act: () => void, active = false, disabled = false) => key(label, icon, act, active, disabled, "format");

  // --- what the keys do ------------------------------------------------------------------------------------------------
  const list = (kind: "bulletList" | "orderedList" | "taskList") => () => { if (kind === "bulletList") chain().toggleBulletList().run(); else if (kind === "orderedList") chain().toggleOrderedList().run(); else chain().toggleTaskList().run(); };
  const callout = () => { if (on("blockquote")) chain().lift("blockquote").run(); else { const at = state.selection.$from.start(); chain().insertContentAt(at, [{ type: "text", marks: [{ type: "bold" }], text: "Note" }, { type: "text", text: " — " }]).toggleBlockquote().run(); } };
  const math = () => { if (on("codeBlock", { language: "math" })) chain().setParagraph().run(); else chain().setCodeBlock({ language: "math" } as { language: string }).run(); };
  const slash = () => { view.dispatch(openSlashMenuAt(state.tr, state.selection.from)); view.focus(); };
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
      void bringIn(app, [file], shown ? newNoteFileFolder() : parentOf(path ?? "")).then(([place]) => {
        if (!place || editor.isDestroyed) return;
        const name = nameOf(place), address = noteRelativeHref(path ?? "", place);
        if (shown) under().insertContent([{ type: "image", attrs: { src: address, alt: titleOf(place).replace(/[[\]|]/g, " ") } }, { type: "paragraph" }]).run();
        else chain().setTextSelection(editor.state.selection.to).insertContent([{ type: "text", text: name, marks: [{ type: "link", attrs: { href: address } }] }, { type: "text", text: " " }]).run();
      });
    },
  });
  const table = () => under().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
  const link = () => { setAddress(String(editor.getAttributes("link").href ?? "")); setSheet("link"); };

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
  const middle = selecting ? [
    key("Cut", Art.cut(), () => copy(view, true)), key("Copy", Art.copy(), () => copy(view)), key("Paste", Art.paste(), () => void paste(view)),
    key("Select the block", Art.callout(), () => { view.dispatch(selectUnit(editor.state)); view.focus(); }), key("Select everything", Art.select(), () => { if (all) chain().setTextSelection(state.selection.head).run(); else chain().selectAll().run(); }, all),
    key("Bold", Art.bold(), () => chain().toggleBold().run(), on("bold")), key("Highlight", Art.marker(), () => chain().toggleHighlight().run(), on("highlight")), key("Link", Art.link(), link, on("link")),
  ] : spot ? [
    key("Add a row", Art.rowAfter(), () => insertLine(editor, spot, "row", spot.row + 1)), key("Add a column", Art.colAfter(), () => insertLine(editor, spot, "col", spot.col + 1)),
    key("Remove the row", Art.rowGone(), () => deleteLine(editor, spot, "row"), false, rows < 2), key("Remove the column", Art.colGone(), () => deleteLine(editor, spot, "col"), false, cols < 2),
    key("Duplicate the row", Art.copy(), () => duplicateLine(editor, spot, "row")),
    ...(["left", "center", "right"] as const).map((way) => key(way === "center" ? "Centre the column" : `Column to the ${way}`, way === "left" ? Art.alignLeft() : way === "center" ? Art.alignCenter() : Art.alignRight(), () => alignColumn(editor, spot, align === way ? "left" : way), align === way)),
  ] : [
    key("List", Art.bullets(), list("bulletList"), on("bulletList")), key("To-do list", Art.todo(), list("taskList"), on("taskList")),
    key("Quote", Art.quote(), () => chain().toggleBlockquote().run(), on("blockquote")), key("Callout", Art.callout(), callout),
    key("Code block", Art.code(), () => chain().toggleCodeBlock().run(), on("codeBlock")), key("Equation", Art.math(), math, on("codeBlock", { language: "math" })),
    path === undefined ? key("Bold", Art.bold(), () => chain().toggleBold().run(), on("bold")) : key("Put in", Art.clip(), attach.open), key("Table", Art.table(), table),
  ];
  const trash = selecting ? "Delete the selection" : spot ? "Delete the table" : "Delete the line";
  const names = (up: string, down: string, left: string, right: string) => ({ up, down, left, right });
  const heading = (level: 0 | 1 | 2 | 3 | 4) => key(level ? `Heading ${level}` : "Ordinary text", <b className="key-text">{level ? `H${level}` : "Text"}</b>, () => { if (level) chain().setHeading({ level }).run(); else chain().setParagraph().run(); }, level ? on("heading", { level }) : on("paragraph") && !on("heading"));
  const colour = String(editor.getAttributes("textStyle").color ?? ""), size = String(editor.getAttributes("textStyle").fontSize ?? "");

  return (
    <div ref={whole} className="writing" data-keys={keys ?? undefined}>
      <div className="formats" role="toolbar" aria-label="Writing">
        {bar("Shape of the text", <b className="key-text">Aa</b>, () => show(keys === "format" ? null : "format"), keys === "format")}
        {bar("Gamepad", Art.gamepad(), () => show(keys === "pad" ? null : "pad"), keys === "pad")}
        <div className="formats-row">
          {path === undefined ? null : bar("Put in", Art.clip(), attach.open)}
          {bar("Undo", Art.undo(), () => chain().undo().run(), false, !editor.can().undo())}
          {bar("Redo", Art.redo(), () => chain().redo().run(), false, !editor.can().redo())}
          {bar("Insert", <b className="key-text">/</b>, slash)}
          {bar("To-do list", Art.todo(), list("taskList"), on("taskList"))}
          {bar("Link a note", <b className="key-text">@</b>, () => { const { $from } = state.selection; chain().insertContent(/(^|\s)$/.test($from.parent.textBetween(0, $from.parentOffset, " ", " ")) ? "@" : " @").run(); })}
          {bar("Bold", Art.bold(), () => chain().toggleBold().run(), on("bold"))}
          {bar("Italic", Art.italic(), () => chain().toggleItalic().run(), on("italic"))}
        </div>
        {bar("Done", Art.keyboardDown(), onDone)}
      </div>
      {attach.element}
      {keys ? (
        <div ref={pages} className="keys" onScroll={(event) => { const row = event.currentTarget; window.clearTimeout(settled.current); settled.current = window.setTimeout(() => setKeys((now) => now && (row.scrollLeft > row.clientWidth / 2 ? "pad" : "format")), 120); }}>
          <div className="keys-page is-format" role="group" aria-label="Shape of the text" inert={keys !== "format"}>
            <div className="key-row">{([0, 1, 2, 3, 4] as const).map(heading)}</div>
            <div className="key-row">
              {key("Bold", Art.bold(), () => chain().toggleBold().run(), on("bold"))}{key("Italic", Art.italic(), () => chain().toggleItalic().run(), on("italic"))}{key("Strike through", Art.strike(), () => chain().toggleStrike().run(), on("strike"))}
              {key("Highlight", Art.marker(), () => chain().toggleHighlight().run(), on("highlight"))}{key("Code", Art.code(), () => chain().toggleCode().run(), on("code"))}
            </div>
            <div className="key-row">
              {key("Text size", Art.size(), () => setSheet("size"), !!size)}{key("Text colour", <span className="format-colour" style={colour ? { color: colour } : undefined}>{Art.colour()}</span>, () => setSheet("colour"), !!colour)}
              {key("Link", Art.link(), link, on("link"))}{key("Indent less", Art.outdent(), () => indent(editor, -1))}{key("Indent more", Art.indent(), () => indent(editor, 1))}
            </div>
            <div className="key-row">
              {key("List", Art.bullets(), list("bulletList"), on("bulletList"))}{key("Numbered list", Art.numbers(), list("orderedList"), on("orderedList"))}{key("To-do list", Art.todo(), list("taskList"), on("taskList"))}
              {key("Quote", Art.quote(), () => chain().toggleBlockquote().run(), on("blockquote"))}{key("Divider", Art.divider(), () => under().setHorizontalRule().run())}
            </div>
          </div>
          <div className="keys-page is-pad" role="group" aria-label="Gamepad" inert={keys !== "pad"}>
            <div className="pad-keys">{middle}</div>
            <div className="pads">
              <Pad kind="cross" caption={selecting ? "Start" : spot ? "Move" : "Line"} label={selecting ? "Start of the selection" : spot ? "Move the row or column" : "Move the line"} act={leftPad} icons={selecting || spot ? undefined : { up: Art.lineUp(), down: Art.lineDown(), left: Art.outdent(), right: Art.indent() }}
                names={selecting ? names("Start up", "Start down", "Start left", "Start right") : spot ? names("Row up", "Row down", "Column left", "Column right") : names("Line up", "Line down", "Line out", "Line in")} />
              <div className="pad-between">
                {key("Select", <><span>{Art.select()}</span><b className="key-text">Select</b></>, () => { if (selecting) view.dispatch(state.tr.setSelection(TextSelection.near(state.selection.$head))); setSelecting(!selecting); view.focus(); }, selecting)}
                {key(trash, Art.trash(), () => { if (selecting) chain().deleteSelection().run(); else if (spot) deleteTable(editor, spot); else { view.dispatch(removeUnit(editor.state)); view.focus(); } }, false, selecting && state.selection.empty, "key is-danger")}
              </div>
              <Pad kind="stick" caption={selecting ? "End" : "Cursor"} label={selecting ? "End of the selection" : "Move the caret"} act={(direction) => step(view, direction, selecting ? "head" : "both")}
                names={selecting ? names("End up", "End down", "End left", "End right") : names("Caret up", "Caret down", "Caret left", "Caret right")} />
            </div>
          </div>
        </div>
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
        <Sheet title="Link" onClose={() => setSheet(null)}>
          <form className="form" onSubmit={(event) => {
            event.preventDefault(); setSheet(null);
            const to = address.trim(), href = !to || /^[a-z][a-z\d+.-]*:/i.test(to) ? to : `https://${to}`;
            if (!href) chain().extendMarkRange("link").unsetLink().run();
            else if (state.selection.empty && !on("link")) chain().insertContent({ type: "text", text: to, marks: [{ type: "link", attrs: { href } }] }).run();
            else chain().extendMarkRange("link").setLink({ href }).run();
          }}>
            <label className="field"><span>Address</span><input autoFocus value={address} onChange={(event) => setAddress(event.target.value)} inputMode="url" autoCapitalize="none" autoComplete="off" autoCorrect="off" spellCheck={false} /></label>
            <div className="form-actions"><button type="submit" className="button is-main">{on("link") && !address.trim() ? "Remove the link" : "Set the link"}</button></div>
          </form>
        </Sheet>
      ) : null}
    </div>
  );
}

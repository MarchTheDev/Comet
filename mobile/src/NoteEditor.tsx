/**
 * A note, to read and to write. It is the editor of the desktop app (the
 * shared code in shared/ts says what a note is and how it is written to its
 * file), so a note looks the same on both, keeps the size and colour its text
 * was given, and is saved the same way.
 *
 * While reading, nothing can be typed and the keyboard stays away, but a box
 * can still be ticked and a link followed. While writing, a row of buttons
 * above the keyboard gives the text its shape.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Editor } from "@tiptap/core";
import Image from "@tiptap/extension-image";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { cleanNoteMarkdown } from "../../shared/ts/markdown";
import { cometLinkExtension, noteBlockExtensions } from "../../shared/ts/noteExtensions";
import { CometTriggerMenus, type MentionItem } from "../../shared/ts/triggerMenus";
import { richTextExtensions } from "../../shared/ts/richText";
import { More as Art, Icon } from "./icons";
import { pictureInWorkspace } from "./NoteView";
import { imageType } from "./paths";
import { Sheet } from "./ui";

/** The sizes and colours offered for text. The colours are the desktop app's. */
export const TEXT_SIZES = [{ label: "Small", value: "13px" }, { label: "Normal", value: "" }, { label: "Large", value: "20px" }, { label: "Larger", value: "24px" }, { label: "Huge", value: "32px" }] as const;
export const TEXT_COLOURS = ["#e78383", "#efa768", "#e8cf72", "#8bc49f", "#78b5cf", "#9c9fe1", "#ca91c2", "#9fb4c0"] as const;

export interface NoteEditorProps {
  text: string;
  /** Goes up when `text` came from the file rather than from this editor. */
  revision: number;
  /** The note's place in its workspace: pictures and links are found from it. */
  path: string;
  writing: boolean;
  label: string;
  onChange(markdown: string): void;
  /** A link was tapped: an address on the web, or the place of a file of the workspace. */
  onLink(address: string): void;
  loadPicture(path: string): Promise<Uint8Array>;
  /** Notes of the workspace `@` may link to; the dates every Comet offers are added by the menu itself. */
  mentions?: MentionItem[];
}

/** The text of a note as its file holds it. */
export const noteMarkdown = (editor: Editor) => cleanNoteMarkdown(editor.getMarkdown());

function extensions(props: { current: NoteEditorProps }, held: { current: Editor | null }) {
  // A picture of the workspace is read from its file; one on the web is never fetched.
  const picture = Image.extend({
    addNodeView() {
      return ({ node }) => {
        const image = document.createElement("img");
        image.className = "note-picture";
        let made = "", shown = "";
        const show = (current: typeof node) => {
          const source = String(current.attrs.src || "");
          image.alt = String(current.attrs.alt || "");
          if (source === shown) return;
          shown = source;
          if (made) { URL.revokeObjectURL(made); made = ""; }
          image.removeAttribute("src");
          if (/^data:image\/(?:png|jpe?g|gif|webp);base64,/i.test(source)) { image.src = source; return; }
          const place = pictureInWorkspace(props.current.path, source);
          if (!place) return;
          props.current.loadPicture(place).then((bytes) => {
            if (shown !== source) return;
            made = URL.createObjectURL(new Blob([bytes as BlobPart], { type: imageType(place) }));
            image.src = made;
          }, () => undefined);
        };
        show(node);
        return { dom: image, update: (next) => { if (next.type !== node.type) return false; show(next); return true; }, destroy: () => { if (made) URL.revokeObjectURL(made); } };
      };
    },
  }).configure({ allowBase64: true });
  return [
    StarterKit.configure({ paragraph: false, heading: false, codeBlock: false, bulletList: false, orderedList: false, link: false }),
    cometLinkExtension,
    // While reading, a box can still be ticked: the note is changed as if it had been ticked while writing.
    ...noteBlockExtensions.map((extension) => (extension.name === "taskItem" ? extension.configure({
      onReadOnlyChecked: (node: unknown, checked: boolean) => {
        const editor = held.current;
        if (!editor) return false;
        let at = -1;
        editor.state.doc.descendants((found, pos) => { if (found === node) at = pos; return at < 0; });
        if (at < 0) return false;
        editor.view.dispatch(editor.state.tr.setNodeAttribute(at, "checked", checked));
        return true;
      },
    }) : extension)),
    CometTriggerMenus.configure({ getMentions: () => props.current.mentions ?? [] }),
    ...richTextExtensions,
    picture,
    Markdown,
  ];
}

interface Shape { bold: boolean; italic: boolean; strike: boolean; heading: number; bullets: boolean; tasks: boolean; highlight: boolean; size: string; colour: string; undo: boolean; redo: boolean; code: boolean }
const shapeOf = (editor: Editor): Shape => ({
  bold: editor.isActive("bold"), italic: editor.isActive("italic"), strike: editor.isActive("strike"), code: editor.isActive("code"),
  heading: [1, 2, 3].find((level) => editor.isActive("heading", { level })) ?? 0,
  bullets: editor.isActive("bulletList"), tasks: editor.isActive("taskList"), highlight: editor.isActive("highlight"),
  size: String(editor.getAttributes("textStyle").fontSize ?? ""), colour: String(editor.getAttributes("textStyle").color ?? ""),
  undo: editor.can().undo(), redo: editor.can().redo(),
});

export function NoteEditor(props: NoteEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const live = useRef(props);
  live.current = props;
  const editorRef = useRef<Editor | null>(null);
  const [shape, setShape] = useState<Shape | null>(null);
  const [sheet, setSheet] = useState<"size" | "colour" | "heading" | null>(null);
  const loaded = useRef(props.revision);

  useEffect(() => {
    if (!host.current) return;
    const editor = new Editor({
      element: host.current,
      extensions: extensions(live, editorRef),
      content: cleanNoteMarkdown(live.current.text),
      contentType: "markdown",
      editable: live.current.writing,
      editorProps: { attributes: { class: "note-reading note-rich", role: "textbox", "aria-multiline": "true", "aria-label": live.current.label, spellcheck: "true", autocapitalize: "sentences" } },
      onUpdate: ({ editor: changed, transaction }) => { if (transaction.docChanged) live.current.onChange(noteMarkdown(changed)); },
      onTransaction: ({ editor: changed }) => setShape(shapeOf(changed)),
    });
    editorRef.current = editor;
    setShape(shapeOf(editor));
    return () => { editorRef.current = null; editor.destroy(); };
  }, []);

  // The file was read again (a sync changed it): the editor shows what the file holds, without that counting as typing.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || loaded.current === props.revision) return;
    loaded.current = props.revision;
    if (noteMarkdown(editor) !== cleanNoteMarkdown(props.text)) editor.commands.setContent(cleanNoteMarkdown(props.text), { contentType: "markdown", emitUpdate: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.revision]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || editor.isEditable === props.writing) return;
    editor.setEditable(props.writing);
    editor.view.dom.setAttribute("aria-readonly", String(!props.writing));
    if (props.writing) editor.commands.focus("end"); else editor.commands.blur();
  }, [props.writing]);

  // A link is never followed by the page itself: the app is told, and decides.
  const onClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const link = event.target instanceof Element ? event.target.closest("a") : null;
    if (!link) return;
    event.preventDefault();
    if (!props.writing) props.onLink(link.getAttribute("href") ?? "");
  };

  const run = (act: (editor: Editor) => void) => { const editor = editorRef.current; if (editor) act(editor); };
  const button = (label: string, icon: ReactNode, on: boolean, act: (editor: Editor) => void, disabled = false) => (
    // The button must not take the caret out of the note, or the keyboard would close.
    <button key={label} type="button" className={on ? "format is-on" : "format"} aria-label={label} title={label} aria-pressed={on} disabled={disabled} onPointerDown={(event) => event.preventDefault()} onMouseDown={(event) => event.preventDefault()} onClick={() => run(act)}>{icon}</button>
  );
  return (
    <>
      <div className={props.writing ? "note-host is-writing" : "note-host"} ref={host} onClick={onClick} />
      {props.writing && shape ? (
        <div className="formats" role="toolbar" aria-label="Shape of the text">
          {button("Bold", Art.bold(), shape.bold, (editor) => editor.chain().focus().toggleBold().run())}
          {button("Italic", Art.italic(), shape.italic, (editor) => editor.chain().focus().toggleItalic().run())}
          {button("Text size", Art.size(), !!shape.size, () => setSheet("size"))}
          {button("Text colour", <span className="format-colour" style={shape.colour ? { color: shape.colour } : undefined}>{Art.colour()}</span>, !!shape.colour, () => setSheet("colour"))}
          {button("Highlight", Art.marker(), shape.highlight, (editor) => editor.chain().focus().toggleHighlight().run())}
          {button("Heading", Art.heading(), shape.heading > 0, () => setSheet("heading"))}
          {button("List", Art.bullets(), shape.bullets, (editor) => editor.chain().focus().toggleBulletList().run())}
          {button("To-do list", Art.todo(), shape.tasks, (editor) => editor.chain().focus().toggleTaskList().run())}
          {button("Strike through", Art.strike(), shape.strike, (editor) => editor.chain().focus().toggleStrike().run())}
          {button("Code", Art.code(), shape.code, (editor) => editor.chain().focus().toggleCode().run())}
          {button("Insert table", Art.table(), false, (editor) => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run())}
          {button("Insert divider", Art.divider(), false, (editor) => editor.chain().focus().setHorizontalRule().run())}
          {button("Undo", Art.undo(), false, (editor) => editor.chain().focus().undo().run(), !shape.undo)}
          {button("Redo", Art.redo(), false, (editor) => editor.chain().focus().redo().run(), !shape.redo)}
        </div>
      ) : null}
      {sheet === "size" ? (
        <Sheet title="Text size" onClose={() => setSheet(null)}>
          <div className="choices">
            {TEXT_SIZES.map((size) => (
              <button key={size.label} type="button" className="choice" onClick={() => { setSheet(null); run((editor) => (size.value ? editor.chain().focus().setFontSize(size.value).run() : editor.chain().focus().unsetFontSize().run())); }}>
                <span className="choice-icon">{(shape?.size ?? "") === size.value ? Icon.check() : null}</span><span style={{ fontSize: size.value || undefined }}>{size.label}</span>
              </button>
            ))}
          </div>
        </Sheet>
      ) : null}
      {sheet === "colour" ? (
        <Sheet title="Text colour" onClose={() => setSheet(null)}>
          <div className="swatches">
            <button type="button" className={shape?.colour ? "swatch is-none" : "swatch is-none is-on"} aria-label="The usual colour" onClick={() => { setSheet(null); run((editor) => editor.chain().focus().unsetColor().run()); }}>A</button>
            {TEXT_COLOURS.map((colour) => <button key={colour} type="button" className={shape?.colour.toLowerCase() === colour ? "swatch is-on" : "swatch"} style={{ background: colour }} aria-label={`Colour ${colour}`} onClick={() => { setSheet(null); run((editor) => editor.chain().focus().setColor(colour).run()); }} />)}
          </div>
        </Sheet>
      ) : null}
      {sheet === "heading" ? (
        <Sheet title="Heading" onClose={() => setSheet(null)}>
          <div className="choices">
            {[0, 1, 2, 3].map((level) => (
              <button key={level} type="button" className="choice" onClick={() => { setSheet(null); run((editor) => (level ? editor.chain().focus().setHeading({ level: level as 1 | 2 | 3 }).run() : editor.chain().focus().setParagraph().run())); }}>
                <span className="choice-icon">{(shape?.heading ?? 0) === level ? Icon.check() : null}</span>{level ? `Heading ${level}` : "Ordinary text"}
              </button>
            ))}
          </div>
        </Sheet>
      ) : null}
    </>
  );
}

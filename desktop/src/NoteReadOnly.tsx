import { useEffect, useRef } from "react";
import { Editor } from "@tiptap/core";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { cleanNoteMarkdown } from "../../shared/ts/markdown";
import { CometFlowchart, CometMindMap, cometLinkExtension, noteBlockExtensions } from "./utils/noteExtensions";
import { richTextExtensions } from "./utils/richText";
import { SystemPaths } from "./utils/linkEmbeds";
import { noteMedia } from "./utils/noteMedia";

/**
 * A note as it reads, not as it is written: headings, lists and the rest, for
 * looking only. Nothing here is ever saved, so showing a note this way cannot
 * change it.
 */
export function NoteReadOnly({ markdown, className = "", vault = "", path = "" }: { markdown: string; className?: string; vault?: string; path?: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!host.current) return;
    const editor = new Editor({
      element: host.current,
      editable: false,
      content: cleanNoteMarkdown(markdown),
      contentType: "markdown",
      extensions: [StarterKit.configure({ paragraph: false, heading: false, codeBlock: false, bulletList: false, orderedList: false, link: false }), cometLinkExtension, ...noteBlockExtensions, CometMindMap, CometFlowchart, ...richTextExtensions, SystemPaths, noteMedia(() => ({ vault, note: path })), Markdown],
      editorProps: { attributes: { class: "comet-editor-prose note-read-only-prose" } },
    });
    return () => editor.destroy();
  }, [markdown]);
  return <div className={`note-read-only ${className}`.trim()} ref={host} />;
}

/**
 * A note that can be read and, when `editable`, written in, the same way as in
 * the Write view of a note: headings, lists and the rest appear as they are
 * typed ("# ", "- ", "**bold**"), and the note is handed back as Markdown.
 *
 * `markdown` is what the note holds when this is first shown; after that the
 * text lives here. `onChange` is only called when the person changes
 * something, so a note that is merely looked at is never rewritten.
 */
export function NoteQuickEdit({ markdown, editable, label, onChange, onBlur, className = "", vault = "", path = "" }: { vault?: string; path?: string; markdown: string; editable: boolean; label: string; onChange: (markdown: string) => void; onBlur?: () => void; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Editor | null>(null);
  const first = useRef({ markdown, editable });
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onBlurRef = useRef(onBlur);
  onBlurRef.current = onBlur;
  useEffect(() => {
    if (!host.current) return;
    const editor = new Editor({
      element: host.current,
      editable: first.current.editable,
      content: cleanNoteMarkdown(first.current.markdown),
      contentType: "markdown",
      extensions: [StarterKit.configure({ paragraph: false, heading: false, codeBlock: false, bulletList: false, orderedList: false, link: false }), cometLinkExtension, ...noteBlockExtensions, CometMindMap, CometFlowchart, ...richTextExtensions, SystemPaths, noteMedia(() => ({ vault, note: path })), Markdown],
      editorProps: { attributes: { class: "comet-editor-prose note-read-only-prose", role: "textbox", "aria-multiline": "true", "aria-label": label, "data-placeholder": "Start writing…" } },
      onUpdate: ({ editor: current }) => {
        // The editor tidies its own copy as soon as it is clicked into (a
        // last empty line after a list, say). Until the note reads differently
        // from when it was opened, nothing has been written and nothing is handed back.
        const next = cleanNoteMarkdown(current.getMarkdown());
        if (!touched && next === opened) return;
        touched = true;
        onChangeRef.current(next);
      },
      onBlur: () => onBlurRef.current?.(),
    });
    const opened = cleanNoteMarkdown(editor.getMarkdown());
    let touched = false;
    editorRef.current = editor;
    if (first.current.editable) { editor.commands.focus("end"); editor.view.dom.focus(); }
    return () => { editorRef.current = null; editor.destroy(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || editor.isEditable === editable) return;
    editor.setEditable(editable, false);
    editor.view.dom.setAttribute("aria-readonly", String(!editable));
    // At once, not on the next frame: what is typed right after "Edit" must land in the note.
    if (editable) { editor.commands.focus("end"); editor.view.dom.focus(); }
  }, [editable]);
  return <div className={`note-read-only ${editable ? "is-editing " : ""}${className}`.trim()} ref={host} onMouseDown={(event) => { if (editable && event.target === event.currentTarget) { event.preventDefault(); editorRef.current?.commands.focus("end"); } }} />;
}

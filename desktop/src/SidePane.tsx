import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type MutableRefObject } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { AlertCircle, ArrowLeftRight, CheckCircle2, LoaderCircle, MoreHorizontal, Search, X } from "lucide-react";
import { cleanNoteMarkdown } from "../../shared/ts/markdown";
import { holdPlace } from "../../shared/ts/lastPlace";
import { FileIcon } from "./FileIcon";
import { FindBar } from "./FindBar";
import { MediaView } from "./MediaView";
import { LinkedFrom } from "./NoteLinks";
import { SelectionBubble } from "./SelectionBubble";
import { TableBar } from "./TableBar";
import { loadMarkdownNote } from "./utils/editor";
import { fileKind, isTextFile } from "./utils/fileTypes";
import { openExternalWebUrl } from "./utils/linkEmbeds";
import { noteEditorExtensions, type NoteHost } from "./utils/noteEditor";
import type { SaveQueue, SaveState } from "./utils/saveQueue";
import { sampleVault } from "./utils/sampleVault";
import { displayEntryName, fileName, isMarkdown, noteTitle, type Entry } from "./utils/vault";
import { isSamplePath, noteOnDisk, onNoteWritten, readNote } from "./utils/vaultBridge";

/** Boards listen to the whole window's keys, so there is one at a time and it is in the main pane. */
export const fitsBeside = (path: string) => !["todo", "whiteboard", "mindmap", "flowchart"].includes(fileKind(path));

/** What the rest of the app may ask of the file beside: what it holds now, and to take what is on disk. */
export interface SideFile { path: string; content: string; load: (content: string) => void }

interface Props {
  path: string; vault: string; entries: Entry[]; host: Omit<NoteHost, "note">; file: MutableRefObject<SideFile | null>;
  queue: SaveQueue; saveState: SaveState; readOnly: boolean; spellcheck: boolean; autoCoverArt: boolean;
  find: number; onFind: () => void; onFindClose: () => void; bubbleHidden: boolean;
  onAddLink: (editor: Editor) => void; onFollow: (event: MouseEvent, from: string) => void; onOpen: (path: string, event: MouseEvent) => void;
  onOpenExternal: (path: string) => void; onSwap: () => void; onMenu: (event: MouseEvent, entry: Entry) => void; onClose: () => void; onRetry: () => void;
}

/** A second file, open beside the main one. A note here is written with the same editor and saved the same way. */
export function SidePane(props: Props) {
  const { path, vault, entries, file, queue, saveState, readOnly } = props;
  const [content, setContent] = useState<string | null>(null);
  const [error, setError] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Editor | null>(null);
  const markdown = isMarkdown(path), text = isTextFile(path), link = fileKind(path) === "link";
  const entry: Entry = { path, name: fileName(path), kind: "file" };

  useEffect(() => {
    let current = true;
    const load = (next: string) => {
      file.current = { path, content: next, load };
      setContent(next);
      if (markdown) loadMarkdownNote(editorRef.current, next);
    };
    if (!text && !link) { setContent(""); return; }
    readNote(vault, path).then((next) => { if (!current) return; if (next.includes("\0")) setError("This file contains binary data, not editable text."); else { noteOnDisk(path, next); load(next); } }, () => { if (current) setError("Couldn't open this file."); });
    // The same file saved from elsewhere, a card on a board say, is shown as it is now, unless something newer is being typed here.
    const stop = onNoteWritten((written, next) => { if (written === path && file.current && next !== file.current.content && queue.unsaved !== path) load(next); });
    return () => { current = false; stop(); file.current = null; };
  }, [path, vault]);

  const opened = content !== null;
  useLayoutEffect(() => {
    const host = scroller.current;
    // Plain text scrolls inside its own field.
    if (host && opened) return holdPlace(host.querySelector<HTMLElement>(".split-side-source") ?? host, path);
  }, [path, opened]);

  const change = (next: string) => {
    if (!file.current || next === file.current.content) return;
    file.current.content = next;
    if (!markdown) setContent(next);
    queue.queue(path, next);
  };

  return <section className="split-side" aria-label={`Beside: ${entry.name}`}>
    <div className="split-side-bar">
      <span className="split-side-title" title={entry.name}><FileIcon entry={entry} size={15} /><span>{markdown ? noteTitle(entry.name) : displayEntryName(entry.name)}</span></span>
      {text && <span className={`save-indicator ${saveState}`} role="status">{saveState === "error" ? <AlertCircle size={14} /> : saveState === "saving" ? <LoaderCircle size={14} className="spin" /> : <CheckCircle2 size={14} />}<span>{saveState === "error" ? "Save failed" : saveState === "saved" ? "Saved" : "Saving…"}</span>{saveState === "error" && <button type="button" onClick={props.onRetry}>Retry</button>}</span>}
      {markdown && <button type="button" className="icon-button note-topbar-act" aria-label="Find in the note beside" title="Find and replace" onClick={props.onFind}><Search size={15} /></button>}
      <button type="button" className="icon-button note-topbar-act" aria-label="Swap sides" title="Swap sides" onClick={props.onSwap}><ArrowLeftRight size={15} /></button>
      <button type="button" className="icon-button note-topbar-act" aria-label={`More options for ${entry.name}, beside`} title="File options" onClick={(event) => props.onMenu(event, entry)}><MoreHorizontal size={17} /></button>
      <button type="button" className="icon-button note-topbar-act" aria-label="Close split view" title="Close split view" onClick={props.onClose}><X size={16} /></button>
    </div>
    <div className="split-side-scroll" ref={scroller}>
      {error ? <p className="split-side-message">{error}</p>
        : content === null ? <p className="split-side-message"><LoaderCircle size={16} className="spin" /> Opening…</p>
        : markdown ? <>
          <SideNote {...props} initial={content} scroller={scroller} editorRef={editorRef} onChange={change} />
          <LinkedFrom vault={vault} path={path} entries={entries} onOpen={props.onOpen} />
        </>
        : text ? <textarea className="source-editor split-side-source" aria-label="Text editor, beside" readOnly={readOnly} spellCheck={props.spellcheck} value={content} onChange={(event) => change(event.target.value)} />
        : <MediaView path={path} vault={vault} url={link ? "" : isSamplePath(vault) ? sampleVault.read(path) : convertFileSrc(path)} content={content} sample={isSamplePath(vault)} autoCoverArt={props.autoCoverArt} onRename={() => undefined} onOpenExternal={() => props.onOpenExternal(path)} onEditAsText={props.onSwap} onOpenWeb={openExternalWebUrl} />}
    </div>
  </section>;
}

function SideNote({ path, host, initial, readOnly, spellcheck, scroller, editorRef, onChange, onFollow, onAddLink, find, onFindClose, bubbleHidden }: Props & { initial: string; scroller: MutableRefObject<HTMLDivElement | null>; editorRef: MutableRefObject<Editor | null>; onChange: (markdown: string) => void }) {
  const extensions = useMemo(() => noteEditorExtensions({ ...host, note: () => path }), []);
  // The editor tidies its own copy when it is clicked into; until the words differ from the ones opened, nothing was written.
  const opened = useRef("");
  const editor = useEditor({
    extensions, content: cleanNoteMarkdown(initial), contentType: "markdown", editable: !readOnly,
    editorProps: { attributes: { class: "comet-editor-prose", role: "textbox", "aria-label": "Note editor, beside", "aria-multiline": "true", spellcheck: String(spellcheck) } },
    onCreate: ({ editor: current }) => { opened.current = cleanNoteMarkdown(current.getMarkdown()); },
    onUpdate: ({ editor: current }) => { const next = cleanNoteMarkdown(current.getMarkdown()); if (next === opened.current) return; opened.current = ""; onChange(next); },
  });
  useEffect(() => { editorRef.current = editor; return () => { editorRef.current = null; }; }, [editor]);
  useEffect(() => { editor?.setEditable(!readOnly, false); }, [editor, readOnly]);
  if (!editor) return null;
  return <>
    {find > 0 && <FindBar editor={editor} asked={find} onClose={onFindClose} />}
    <TableBar editor={editor} active />
    <div className="document-body"><div className="rich-editor" onClick={(event) => onFollow(event, path)}><EditorContent editor={editor} /></div></div>
    <SelectionBubble editor={editor} scroller={scroller} hidden={bubbleHidden} onAddLink={() => onAddLink(editor)} />
  </>;
}

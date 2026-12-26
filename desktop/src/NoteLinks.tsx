import { useEffect, useState, type MouseEvent, type RefObject } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import { ChevronDown, ChevronRight, FileText } from "lucide-react";
import { findBacklinks, type Backlink } from "./utils/backlinks";
import { fileName, noteTitle, type Entry } from "./utils/vault";
import { onNoteWritten } from "./utils/vaultBridge";

/** The headings of the note, beside it: press one to go there. The one being read is marked. */
export function NoteOutline({ editor, scroller }: { editor: Editor; scroller: RefObject<HTMLElement | null> }) {
  const headings = useEditorState({ editor, selector: ({ editor: current }) => {
    const found: { level: number; text: string; pos: number }[] = [];
    current.state.doc.descendants((node, pos) => {
      if (node.type.name === "heading" && node.textContent.trim()) found.push({ level: Number(node.attrs.level) || 1, text: node.textContent, pos });
      return !node.isTextblock;
    });
    return found;
  } });
  const [reading, setReading] = useState(0);
  useEffect(() => {
    const host = scroller.current;
    if (!host) return;
    const look = () => {
      const line = host.getBoundingClientRect().top + 90;
      let last = 0;
      headings.forEach(({ pos }, index) => { const dom = editor.view.nodeDOM(pos); if (dom instanceof HTMLElement && dom.getBoundingClientRect().top <= line) last = index; });
      setReading(last);
    };
    look();
    host.addEventListener("scroll", look, { passive: true });
    return () => host.removeEventListener("scroll", look);
  }, [editor, headings, scroller]);
  const top = Math.min(...headings.map((heading) => heading.level));
  return <aside className="note-outline" aria-label="Outline"><nav>
    <span className="note-outline-title">OUTLINE</span>
    {!headings.length && <p>Headings you add to this note show up here.</p>}
    {headings.map((heading, index) => <button key={`${index}:${heading.text}`} type="button" title={heading.text} className={index === reading ? "active" : ""} aria-current={index === reading ? "location" : undefined} style={{ paddingLeft: 10 + (heading.level - top) * 12 }} onClick={() => { const dom = editor.view.nodeDOM(heading.pos); if (dom instanceof HTMLElement) dom.scrollIntoView({ block: "start" }); }}>{heading.text}</button>)}
  </nav></aside>;
}

/** The notes that link here, under the note. Nothing is shown when there are none. */
export function LinkedFrom({ vault, path, entries, onOpen }: { vault: string; path: string; entries: Entry[]; onOpen: (path: string, event: MouseEvent) => void }) {
  const [links, setLinks] = useState<Backlink[]>([]);
  const [open, setOpen] = useState(true);
  const [changed, setChanged] = useState(0);
  // Another note was saved while this one is on screen: it may link here now.
  useEffect(() => onNoteWritten((written) => { if (written !== path) setChanged((count) => count + 1); }), [path]);
  useEffect(() => { setLinks([]); }, [vault, path]);
  useEffect(() => {
    let current = true;
    const timer = window.setTimeout(() => { findBacklinks(vault, path, entries).then((found) => { if (current) setLinks(found); }, () => undefined); }, 250);
    return () => { current = false; window.clearTimeout(timer); };
  }, [vault, path, entries, changed]);
  if (!links.length) return null;
  return <section className="linked-from" aria-label="Linked from">
    <button type="button" className="linked-from-heading" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <ChevronDown size={14} /> : <ChevronRight size={14} />} Linked from <span>{links.length}</span></button>
    {open && links.map((link) => <button key={link.path} type="button" className="linked-from-note" data-open-path={link.path} onClick={(event) => onOpen(link.path, event)}><FileText size={15} /><span><strong>{noteTitle(fileName(link.path))}</strong>{link.line && <small>{link.line}</small>}</span></button>)}
  </section>;
}

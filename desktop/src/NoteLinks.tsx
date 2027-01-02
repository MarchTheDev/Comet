import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type RefObject } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import { ChevronDown, ChevronRight, FileText } from "lucide-react";
import { findBacklinks, type Backlink } from "./utils/backlinks";
import { motionAllowed } from "./utils/useGlide";
import { fileName, noteTitle, type Entry } from "./utils/vault";
import { onNoteWritten } from "./utils/vaultBridge";

/** The headings of the note, as a stack of bars at its edge that opens into their names when pointed at. Press one to go there; the one being read is marked. */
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
  // With more headings than fit, the one being read stays in sight.
  const list = useRef<HTMLElement>(null);
  useEffect(() => { const nav = list.current, at = nav?.querySelector<HTMLElement>(".active"); if (nav && at) nav.scrollTop = at.offsetTop - nav.clientHeight / 2; }, [reading]);
  if (!headings.length) return null;
  const top = Math.min(...headings.map((heading) => heading.level));
  return <aside className="note-outline" aria-label="Outline"><nav ref={list}>
    <span className="note-outline-title">OUTLINE</span>
    {headings.map((heading, index) => <button key={`${index}:${heading.text}`} type="button" title={heading.text} className={index === reading ? "active" : ""} aria-current={index === reading ? "location" : undefined} style={{ "--depth": heading.level - top } as CSSProperties} onClick={() => { const dom = editor.view.nodeDOM(heading.pos); if (dom instanceof HTMLElement) dom.scrollIntoView({ block: "start", behavior: motionAllowed() ? "smooth" : "auto" }); }}>{heading.text}</button>)}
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
  const section = useRef<HTMLElement>(null), linked = links.length > 0;
  useLayoutEffect(() => {
    const around = section.current?.parentElement;
    around?.classList.add("has-linked-from");
    return () => around?.classList.remove("has-linked-from");
  }, [linked]);
  if (!linked) return null;
  return <section ref={section} className="linked-from" aria-label="Linked from">
    <button type="button" className="linked-from-heading" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <ChevronDown size={14} /> : <ChevronRight size={14} />} Linked from <span>{links.length}</span></button>
    {open && links.map((link) => <button key={link.path} type="button" className="linked-from-note" data-open-path={link.path} onClick={(event) => onOpen(link.path, event)}><FileText size={15} /><span><strong>{noteTitle(fileName(link.path))}</strong>{link.line && <small>{link.line}</small>}</span></button>)}
  </section>;
}

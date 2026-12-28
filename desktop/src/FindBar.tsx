import { useEffect, useRef, useState } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import { ArrowDown, ArrowUp, CaseSensitive, ChevronDown, ChevronRight, X } from "lucide-react";
import { endFind, findState, replaceAllMatches, replaceMatch, setFind, stepFind } from "./utils/findInNote";

/** Find and replace for the note it stands over. `asked` changes each time the shortcut is pressed again. */
export function FindBar({ editor, asked, onClose }: { editor: Editor; asked: number; onClose: () => void }) {
  const picked = () => { const { from, to, $from, $to } = editor.state.selection; return $from.sameParent($to) && to - from < 100 ? editor.state.doc.textBetween(from, to) : ""; };
  const [query, setQuery] = useState(picked);
  const [replacement, setReplacement] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const { count, at } = useEditorState({ editor, selector: ({ editor: current }) => { const state = findState(current); return { count: state.matches.length, at: state.at }; } });
  const reveal = () => editor.view.dom.querySelector(".find-match.is-current")?.scrollIntoView({ block: "center" });

  useEffect(() => { if (!editor.isDestroyed) { setFind(editor, query, matchCase); if (query) reveal(); } }, [editor, query, matchCase]);
  useEffect(() => { const words = picked(); if (words) setQuery(words); input.current?.focus(); input.current?.select(); }, [asked]);
  useEffect(() => () => { if (!editor.isDestroyed) endFind(editor, false); }, [editor]);

  const step = (by: 1 | -1) => { stepFind(editor, by); reveal(); };
  const close = () => { endFind(editor, true); onClose(); };
  return <div className="find-bar-place"><div className="find-bar" role="search" aria-label="Find in this note" onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); } }}>
    <button type="button" className="icon-button" aria-label="Replace" title="Replace" aria-expanded={replacing} onClick={() => setReplacing(!replacing)}>{replacing ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button>
    <div className="find-bar-rows">
      <div className="find-bar-row">
        <input ref={input} aria-label="Find" placeholder="Find in this note" value={query} spellCheck={false} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); step(event.shiftKey ? -1 : 1); } }} />
        <span className="find-bar-count" role="status">{!query ? "" : count ? `${at + 1} of ${count}` : "None"}</span>
        <button type="button" className={`icon-button${matchCase ? " active" : ""}`} aria-pressed={matchCase} aria-label="Match case" title="Match case" onClick={() => setMatchCase(!matchCase)}><CaseSensitive size={16} /></button>
        <button type="button" className="icon-button" aria-label="Previous match" title="Previous (Shift Enter)" disabled={!count} onClick={() => step(-1)}><ArrowUp size={15} /></button>
        <button type="button" className="icon-button" aria-label="Next match" title="Next (Enter)" disabled={!count} onClick={() => step(1)}><ArrowDown size={15} /></button>
        <button type="button" className="icon-button" aria-label="Close find" title="Close (Esc)" onClick={close}><X size={15} /></button>
      </div>
      {replacing && <div className="find-bar-row">
        <input aria-label="Replace with" placeholder="Replace with" value={replacement} spellCheck={false} onChange={(event) => setReplacement(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); replaceMatch(editor, replacement); reveal(); } }} />
        <button type="button" className="find-bar-button" disabled={!count} onClick={() => { replaceMatch(editor, replacement); reveal(); }}>Replace</button>
        <button type="button" className="find-bar-button" disabled={!count} onClick={() => replaceAllMatches(editor, replacement)}>All</button>
      </div>}
    </div>
  </div></div>;
}

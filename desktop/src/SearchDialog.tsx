import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Search, Tag, X } from "lucide-react";
import { FileIcon } from "./FileIcon";
import { displayEntryName, type Entry, type SearchHit } from "./utils/vault";
import type { WorkspaceTag } from "./utils/workspaceMeta";

interface Props {
  query: string;
  results: SearchHit[];
  searching: boolean;
  entries: Entry[];
  tags: WorkspaceTag[];
  onQuery: (query: string) => void;
  onOpen: (entry: Entry) => void;
  onClose: () => void;
}
export function SearchDialog({ query, results, searching, entries, tags, onQuery, onOpen, onClose }: Props) {
  const lookup = new Map(entries.map((entry) => [entry.path, entry]));
  const visible = results.flatMap((result) => {
    const entry = lookup.get(result.path);
    return entry ? [{ result, entry }] : [];
  });
  // The keyboard's place in the list: arrows move it (wrapping at the ends),
  // Enter opens the result it rests on, and a fresh search starts back at
  // the first result. The mouse resting on a row moves it there too.
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { setActive(0); }, [query, results]);
  useEffect(() => { listRef.current?.querySelector(".search-dialog-result.is-active")?.scrollIntoView({ block: "nearest" }); }, [active]);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" && visible.length > 0) {
      event.preventDefault();
      setActive((value) => (value + 1) % visible.length);
    } else if (event.key === "ArrowUp" && visible.length > 0) {
      event.preventDefault();
      setActive((value) => (value - 1 + visible.length) % visible.length);
    } else if (event.key === "Enter" && visible[active]) {
      event.preventDefault();
      onOpen(visible[active].entry);
    }
  };
  const activeEntry = visible[Math.min(active, visible.length - 1)];
  return <div className="modal-backdrop search-backdrop" onMouseDown={onClose}>
    <div className="search-dialog" role="dialog" aria-modal="true" aria-label="Search workspace" onMouseDown={(event) => event.stopPropagation()}>
      <div className="search-dialog-input"><Search size={20} /><input autoFocus value={query} onChange={(event) => onQuery(event.target.value)} onKeyDown={onKeyDown} placeholder="Search files, contents, and tags…" aria-label="Search workspace" aria-activedescendant={activeEntry ? `search-result-${active}` : undefined} spellCheck={false} /><button className="icon-button" type="button" aria-label="Close search" onClick={onClose}><X size={18} /></button></div>
      <div className="search-dialog-results" ref={listRef} role="listbox" aria-label="Search results" aria-live="polite">
        {!query.trim() ? <><span className="search-section-label">FIND ANYTHING</span><p>Search by name, note content, or tag. Type <strong>#</strong> before a tag to narrow your search.</p>{tags.length > 0 && <div className="search-tag-chips">{tags.map((tag) => <button type="button" key={tag.id} onClick={() => onQuery(`#${tag.name}`)}><Tag size={13} style={{ color: tag.color }} /> {tag.name}</button>)}</div>}</> : searching ? <p>Searching your workspace…</p> : results.length === 0 ? <p>No matches yet. Try a different search.</p> : <><span className="search-section-label">{results.length} {results.length === 1 ? "RESULT" : "RESULTS"}</span>{visible.map(({ result, entry }, index) => (
          <button className={`search-dialog-result${index === active ? " is-active" : ""}`} type="button" role="option" aria-selected={index === active} id={`search-result-${index}`} key={result.path} onClick={() => onOpen(entry)} onMouseEnter={() => setActive(index)}><span><FileIcon entry={entry} size={18} /></span><span><strong>{displayEntryName(result.name)}</strong><small>{result.snippet}</small></span></button>
        ))}</>}
      </div>
      <div className="search-dialog-footer"><span>Search stays on this device</span><span className="search-dialog-keys"><kbd>↑↓</kbd> move <kbd>↵</kbd> open <kbd>ESC</kbd></span></div>
    </div>
  </div>;
}

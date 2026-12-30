import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { FilePlus2, Network, Search, Shapes, Tag, Workflow, X, type LucideIcon } from "lucide-react";
import { FileIcon } from "./FileIcon";
import { matchesCommand } from "./utils/listing";
import { displayEntryName, type Entry, type SearchHit } from "./utils/vault";
import type { WorkspaceTag } from "./utils/workspaceMeta";

export interface Command { label: string; icon: LucideIcon; run: () => void; keywords?: string; shortcut?: string }
interface Row { id: string; icon: ReactNode; title: string; detail?: string; shortcut?: string; run: () => void }
interface Props {
  query: string;
  results: SearchHit[];
  searching: boolean;
  entries: Entry[];
  recent: Entry[];
  commands: Command[];
  tags: WorkspaceTag[];
  onQuery: (query: string) => void;
  onOpen: (entry: Entry) => void;
  onCreate: (kind: "note" | "whiteboard" | "mindmap" | "flowchart", name: string) => void;
  onClose: () => void;
}
export function SearchDialog({ query, results, searching, entries, recent, commands, tags, onQuery, onOpen, onCreate, onClose }: Props) {
  const lookup = new Map(entries.map((entry) => [entry.path, entry]));
  const term = query.trim(), tagOnly = term.startsWith("#");
  const fileRow = (entry: Entry, detail?: string): Row => ({ id: entry.path, icon: <FileIcon entry={entry} size={18} />, title: displayEntryName(entry.name), detail, run: () => onOpen(entry) });
  const commandRow = ({ label, icon: Icon, shortcut, run }: Command): Row => ({ id: `command:${label}`, icon: <Icon size={18} />, title: label, shortcut, run: () => { onClose(); run(); } });
  const found = searching ? [] : results.flatMap((result) => { const entry = lookup.get(result.path); return entry ? [fileRow(entry, result.snippet)] : []; });
  // A command whose name begins with what was typed is what was meant; one that only contains it waits below the files.
  const matching = term && !tagOnly ? commands.filter((command) => matchesCommand(term, command)) : [];
  const named = (command: Command) => command.label.toLowerCase().startsWith(term.toLowerCase());
  const sections: { label: string; rows: Row[] }[] = term ? [
    { label: "COMMANDS", rows: matching.filter(named).map(commandRow) },
    { label: `${found.length} ${found.length === 1 ? "RESULT" : "RESULTS"}`, rows: found },
    { label: "MORE COMMANDS", rows: matching.filter((command) => !named(command)).map(commandRow) },
    // Only offered once the search is done, so that a quick Enter never makes a file that is already there.
    { label: "CREATE", rows: searching || tagOnly ? [] : [
      { id: "create:note", icon: <FilePlus2 size={18} />, title: `New note “${term}”`, run: () => onCreate("note", term) },
      { id: "create:whiteboard", icon: <Shapes size={18} />, title: `New edgeless “${term}”`, run: () => onCreate("whiteboard", term) },
      { id: "create:mindmap", icon: <Network size={18} />, title: `New mind map “${term}”`, run: () => onCreate("mindmap", term) },
      { id: "create:flowchart", icon: <Workflow size={18} />, title: `New flowchart “${term}”`, run: () => onCreate("flowchart", term) },
    ] },
  ] : [
    { label: "RECENT", rows: recent.map((entry) => fileRow(entry)) },
    { label: "COMMANDS", rows: commands.map(commandRow) },
  ];
  const visible = sections.flatMap((section) => section.rows);
  // The keyboard's place in the list: arrows move it (wrapping at the ends),
  // Enter opens the row it rests on, and a fresh search starts back at
  // the first row. The mouse resting on a row moves it there too.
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
    } else if (event.key === "Enter" && !event.nativeEvent.isComposing && visible[active]) {
      event.preventDefault();
      visible[active].run();
    }
  };
  const section = ({ label, rows }: { label: string; rows: Row[] }) => rows.length > 0 && <div className="search-section" role="group" aria-label={label.toLowerCase()} key={label}>
    <span className="search-section-label">{label}</span>
    {rows.map((row) => { const index = visible.indexOf(row); return (
      <button className={`search-dialog-result${index === active ? " is-active" : ""}`} type="button" role="option" aria-selected={index === active} id={`search-result-${index}`} key={row.id} onClick={row.run} onMouseMove={() => setActive(index)}><span>{row.icon}</span><span><strong>{row.title}</strong>{row.detail && <small>{row.detail}</small>}</span>{row.shortcut && <kbd>{row.shortcut}</kbd>}</button>
    ); })}
  </div>;
  return <div className="modal-backdrop search-backdrop" onMouseDown={onClose}>
    <div className="search-dialog" role="dialog" aria-modal="true" aria-label="Search workspace" onMouseDown={(event) => event.stopPropagation()}>
      <div className="search-dialog-input"><Search size={20} /><input autoFocus value={query} onChange={(event) => onQuery(event.target.value)} onKeyDown={onKeyDown} placeholder="Find a file, run a command, or name a new note…" aria-label="Search workspace" aria-activedescendant={visible[active] ? `search-result-${active}` : undefined} spellCheck={false} /><button className="icon-button" type="button" aria-label="Close search" onClick={onClose}><X size={18} /></button></div>
      <div className="search-dialog-results" ref={listRef} role="listbox" aria-label="Search results" aria-live="polite">
        {section(sections[0])}
        {!term && tags.length > 0 && <div className="search-section"><span className="search-section-label">TAGS</span><div className="search-tag-chips">{tags.map((tag) => <button type="button" key={tag.id} onClick={() => { onQuery(`#${tag.name}`); listRef.current?.parentElement?.querySelector("input")?.focus(); }}><Tag size={13} style={{ color: tag.color }} /> {tag.name}</button>)}</div></div>}
        {term && (searching ? <p>Searching your workspace…</p> : found.length === 0 && <p>No files match.</p>)}
        {sections.slice(1).map(section)}
      </div>
      <div className="search-dialog-footer"><span>Search stays on this device · <strong>#</strong> finds a tag</span><span className="search-dialog-keys"><kbd>↑↓</kbd> move <kbd>↵</kbd> open <kbd>ESC</kbd></span></div>
    </div>
  </div>;
}

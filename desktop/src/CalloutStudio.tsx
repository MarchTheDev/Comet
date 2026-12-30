import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Check, FileText, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
import { CALLOUT_ICONS } from "../../shared/ts/calloutIcons";
import { BUILT_IN_CALLOUTS, CALLOUT_LOOKS, MAX_CALLOUTS, calloutIcon, calloutMask, calloutOf, calloutTypes, findCallouts, isBuiltIn, onCalloutsChanged, readCallouts, saveCallouts, wordOf, type CalloutLook, type CalloutType } from "../../shared/ts/callouts";
import { ColorMenu } from "./ColorMenu";
import { dataBus } from "./utils/dataBus";
import { fileName, isMarkdown, noteTitle } from "./utils/vault";
import { readNote, searchVault } from "./utils/vaultBridge";

/** Mid tones: each can still be read as a title on a light and on a dark page. */
const COLORS = ["#3f7fd6", "#2b8fc4", "#1f9aa8", "#17977f", "#3a9a51", "#7f9a2b", "#c98a12", "#dd7a26", "#d9534f", "#d63b5c", "#c2476f", "#b04fb8", "#8461d1", "#5b74d8", "#7c8791", "#96705a"];
const BLANK: CalloutType = { id: "", name: "", also: [], color: "#8461d1", icon: "lightbulb" };

/** Where each word is used: the notes of the workspace, by the word that stands in them. */
type Uses = Map<string, Map<string, number>>;
async function scan(vault: string): Promise<Uses> {
  const uses: Uses = new Map();
  // The workspace search narrows it down to the notes that hold one, so only those are read.
  const paths = [...new Set((await searchVault(vault, "[!")).map((hit) => hit.path))].filter(isMarkdown);
  await Promise.all(paths.map(async (path) => {
    try {
      for (const { word } of findCallouts(await readNote(vault, path))) {
        if (!uses.has(word)) uses.set(word, new Map());
        uses.get(word)!.set(path, (uses.get(word)!.get(path) ?? 0) + 1);
      }
    } catch { /* gone or unreadable: it holds none */ }
  }));
  return uses;
}
const Icon = ({ name }: { name: string }) => <i className="callout-glyph" aria-hidden="true" dangerouslySetInnerHTML={{ __html: calloutIcon(name) }} />;
const times = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** The page where callout types are made and changed, and where it is seen which notes use them. */
export function CalloutStudio({ vault, focus = "", onOpenNote }: { vault: string; /** The type to show first, or a word nobody described yet. */ focus?: string; onOpenNote: (path: string) => void }) {
  const [kept, setKept] = useState(readCallouts);
  const types = useMemo(() => calloutTypes(kept), [kept]);
  const start = (word: string): { draft: CalloutType; fresh: boolean } => {
    const known = calloutOf(word, types);
    return known ? { draft: known, fresh: false } : { draft: { ...BLANK, name: word && word.charAt(0).toUpperCase() + word.slice(1).replace(/-/g, " "), id: word }, fresh: true };
  };
  const [{ draft, fresh }, setChosen] = useState(() => start(focus || "note"));
  const [words, setWords] = useState(() => draft.also.join(", "));
  const [query, setQuery] = useState("");
  const [uses, setUses] = useState<Uses | null>(null);
  const [problem, setProblem] = useState("");
  const editor = useRef<HTMLElement>(null);
  // On a narrow window the list is below what it chooses.
  const choose = (next: { draft: CalloutType; fresh: boolean }) => { setChosen(next); setWords(next.draft.also.join(", ")); setProblem(""); if (window.matchMedia?.("(max-width: 900px)").matches) editor.current?.scrollIntoView(); };

  useEffect(() => onCalloutsChanged(() => setKept(readCallouts())), []);
  useEffect(() => { if (focus) choose(start(focus)); }, [focus]);
  useEffect(() => {
    let live = true;
    setUses(null);
    if (vault) void scan(vault).then((found) => { if (live) setUses(found); }, () => { if (live) setUses(new Map()); });
    return () => { live = false; };
  }, [vault]);

  const save = (next: CalloutType[], look: CalloutLook = kept.look) => {
    if (!saveCallouts({ types: next, look })) { setProblem("This couldn't be saved on this device."); return false; }
    dataBus.touched("callouts");
    return true;
  };
  const others = kept.types.filter((item) => item.id !== draft.id);
  const word = fresh ? draft.id || wordOf(draft.name) : draft.id;
  const taken = (one: string) => types.find((item) => (item.id !== word || fresh) && (item.id === one || item.also.includes(one)));
  /** A type that is already there is saved as it is changed; a new one when it is added. */
  const change = (patch: Partial<CalloutType>) => {
    const next = { ...draft, ...patch };
    setChosen({ draft: next, fresh }); setProblem("");
    if (!fresh && next.name.trim()) save([...others, next]);
  };
  const wordsIn = (text: string) => [...new Set(text.split(",").map(wordOf).filter((one) => one && one !== word))], clash = wordsIn(words).find(taken);
  const changeWords = (text: string) => {
    setWords(text);
    change({ also: wordsIn(text).filter((one) => !taken(one)) });
  };
  const add = () => {
    if (!word) { setProblem("Give it a name first."); return; }
    if (taken(word)) { setProblem(`“${word}” already means ${taken(word)!.name}. Choose another name.`); return; }
    if (kept.types.length >= MAX_CALLOUTS) { setProblem(`There is room for ${MAX_CALLOUTS} types.`); return; }
    const made = { ...draft, id: word, name: draft.name.trim() || word };
    if (save([...kept.types, made])) setChosen({ draft: made, fresh: false });
  };
  const original = BUILT_IN_CALLOUTS.find((item) => item.id === draft.id), changed = !fresh && !!original && kept.types.some((item) => item.id === draft.id);

  const notesOf = (type: CalloutType) => {
    const notes = new Map<string, number>();
    for (const [one, places] of uses ?? []) if (calloutOf(one, types)?.id === type.id) for (const [path, count] of places) notes.set(path, (notes.get(path) ?? 0) + count);
    return [...notes].sort(([a], [b]) => fileName(a).localeCompare(fileName(b), undefined, { numeric: true }));
  };
  const needle = query.trim().toLowerCase();
  const shown = types.filter((item) => `${item.name} ${item.id} ${item.also.join(" ")}`.toLowerCase().includes(needle));
  const unknown = [...(uses ?? [])].filter(([one]) => !calloutOf(one, types) && wordOf(one) === one).sort(([a], [b]) => a.localeCompare(b));
  const places = fresh ? [...(uses?.get(word) ?? [])] : notesOf(draft);
  const look = { "--callout": draft.color, "--callout-icon": calloutMask(draft.icon) } as CSSProperties, name = draft.name.trim() || "New type";
  const row = (item: CalloutType) => {
    const count = notesOf(item).length;
    return <button key={item.id} type="button" className={!fresh && item.id === draft.id ? "callout-row is-chosen" : "callout-row"} aria-pressed={!fresh && item.id === draft.id} onClick={() => choose({ draft: item, fresh: false })}>
      <span className="callout-row-icon" style={{ color: item.color }}><Icon name={item.icon} /></span>
      <span className="callout-row-name"><strong>{item.name}</strong><code>[!{item.id}]</code></span>
      {count > 0 && <small>{times(count, "note")}</small>}
    </button>;
  };
  const own = shown.filter((item) => !isBuiltIn(item.id)), given = shown.filter((item) => isBuiltIn(item.id));

  return <div className="callout-studio">
    <section className="settings-card callout-list" aria-labelledby="callout-types-title">
      <div className="settings-card-heading"><div><h2 id="callout-types-title">Callout types</h2><p>In a note, type <code>[!</code> to use one. They follow you to every workspace and synced device.</p></div>
        <button type="button" className="primary-button" onClick={() => { setQuery(""); choose({ draft: BLANK, fresh: true }); }}><Plus size={15} /> New type</button></div>
      <label className="callout-search"><Search size={15} /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search" aria-label="Search callout types" spellCheck={false} /></label>
      {unknown.length > 0 && !needle && <div className="callout-group"><h3>Used in your notes, not described yet</h3>{unknown.map(([one, notes]) => <button key={one} type="button" className={fresh && word === one ? "callout-row is-chosen" : "callout-row"} onClick={() => choose(start(one))}>
        <span className="callout-row-icon"><Plus size={16} /></span><span className="callout-row-name"><code>[!{one}]</code></span><small>{times(notes.size, "note")}</small>
      </button>)}</div>}
      {own.length > 0 && <div className="callout-group"><h3>Yours</h3>{own.map(row)}</div>}
      {given.length > 0 && <div className="callout-group"><h3>From Comet</h3>{given.map(row)}</div>}
      {!shown.length && <p className="callout-none">No type is called that.</p>}
    </section>

    <section ref={editor} className="settings-card callout-editor" aria-label={fresh ? "New callout type" : `${name}, callout type`}>
      <div className="callout-preview comet-editor-prose" aria-hidden="true">
        <div className="comet-callout" data-callout="" style={look}><span className="comet-callout-icon" /><div className="comet-callout-content"><p className="comet-callout-title">{name}</p><p>A block, for what should stand apart from the text.</p></div></div>
        <h3 className="comet-callout-heading" data-callout="" style={look}>A heading</h3>
        <p>And a <span className="comet-callout-word" data-callout="" style={look}>{name.toLowerCase()}</span> inside a sentence.</p>
      </div>
      <div className="callout-looks" role="group" aria-label="Style of all callouts"><span>Style of all callouts</span>{(Object.entries(CALLOUT_LOOKS) as [CalloutLook, string][]).map(([id, label]) => <button key={id} type="button" aria-pressed={kept.look === id} onClick={() => save(kept.types, id)}>{label}</button>)}</div>

      <label className="callout-field"><span>Name</span><input key={fresh ? "new" : draft.id} autoFocus={fresh} value={draft.name} maxLength={60} placeholder="Idea" onChange={(event) => change({ name: event.target.value })} onKeyDown={(event) => { if (event.key === "Enter" && fresh) add(); }} />
        <small>{word ? <>Written <code>[!{word}]</code> in your notes{fresh ? "" : ", also after you rename it"}.</> : "Its first name is also how it is written in your notes."}</small></label>
      <label className="callout-field"><span>Other words for it</span><input value={words} placeholder="spark, thought" spellCheck={false} onChange={(event) => changeWords(event.target.value)} />{clash && <p className="dialog-error" role="alert">“{clash}” already means {taken(clash)!.name}.</p>}</label>
      <div className="callout-field" role="group" aria-label="Color"><span>Color</span><div className="callout-colors">
        {COLORS.map((color) => <button key={color} type="button" style={{ background: color }} aria-label={`Color ${color}`} aria-pressed={draft.color === color} onClick={() => change({ color })}>{draft.color === color && <Check size={14} />}</button>)}
        <ColorMenu label="Any color" color={draft.color} palette={COLORS} onChange={(color) => change({ color: color.toLowerCase() })} />
      </div></div>
      <div className="callout-field" role="group" aria-label="Icon"><span>Icon</span><div className="callout-icons">
        {Object.keys(CALLOUT_ICONS).map((icon) => <button key={icon} type="button" title={icon.replace(/-/g, " ")} aria-label={icon.replace(/-/g, " ")} aria-pressed={draft.icon === icon} style={draft.icon === icon ? { color: draft.color } : undefined} onClick={() => change({ icon })}><Icon name={icon} /></button>)}
      </div></div>
      {problem && <p className="dialog-error" role="alert">{problem}</p>}
      {places.length > 0 && <div className="callout-field"><span>Used in {times(places.length, "note")}</span><div className="callout-notes">{places.map(([path, count]) => <button key={path} type="button" onClick={() => onOpenNote(path)}><FileText size={14} /><span>{noteTitle(fileName(path))}</span>{count > 1 && <small>{count} times</small>}</button>)}</div></div>}
      <div className="callout-actions">
        {fresh ? <button type="button" className="primary-button" onClick={add}>Add type</button>
          : changed ? <button type="button" className="secondary-button" onClick={() => { if (save(others)) choose({ draft: original!, fresh: false }); }}><RotateCcw size={15} /> Back to Comet's own</button>
            // What was deleted stays in the fields, so it can be added again.
            : !original && <button type="button" className="secondary-button" onClick={() => { if (save(others)) setChosen({ draft, fresh: true }); }}><Trash2 size={15} /> Delete type</button>}
      </div>
    </section>
  </div>;
}

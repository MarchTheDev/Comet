/** Callouts: the list of their types, and the page where one is made or changed. The desktop app has both side by side. */
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { CALLOUT_ICONS } from "../../shared/ts/calloutIcons";
import { BUILT_IN_CALLOUTS, CALLOUT_COLORS, CALLOUT_LOOKS, MAX_CALLOUTS, calloutDraft, calloutIcon, calloutMask, calloutTypes, calloutUses, isBuiltIn, notesWith, onCalloutsChanged, readCallouts, saveCallouts, unknownWords, wordOf, type CalloutLook, type CalloutType, type CalloutUses } from "../../shared/ts/callouts";
import { useApp } from "./App";
import { Icon } from "./icons";
import { fileKind, nameOf } from "./paths";
import { Header, IconButton, Segments, TextField } from "./ui";

const LOOKS = (Object.entries(CALLOUT_LOOKS) as [CalloutLook, string][]).map(([id, label]) => ({ id, label }));
const Glyph = ({ name, color }: { name: string; color?: string }) => <span className="row-icon callout-glyph" style={{ color }} aria-hidden="true" dangerouslySetInnerHTML={{ __html: calloutIcon(name) }} />;
const notes = (count: number) => `${count} note${count === 1 ? "" : "s"}`;

/** The types as they are kept, how to keep others, and where they are used in the workspace. */
function useCallouts() {
  const app = useApp(), { device, workspace, saveAll } = app;
  const [kept, setKept] = useState(readCallouts), [uses, setUses] = useState<CalloutUses | null>(null);
  const types = useMemo(() => calloutTypes(kept), [kept]);
  useEffect(() => onCalloutsChanged(() => setKept(readCallouts())), []);
  useEffect(() => {
    let live = true;
    if (!workspace) { setUses(new Map()); return; }
    void saveAll().then(() => device.search(workspace, "[!")).then((hits) => calloutUses(hits.map((hit) => hit.path).filter((path) => fileKind(path) === "note"), (path) => device.read(workspace, path)))
      .then((found) => { if (live) setUses(found); }, () => { if (live) setUses(new Map()); });
    return () => { live = false; };
  }, [device, workspace, saveAll, app.filesVersion]);
  const save = (next: CalloutType[], look: CalloutLook = kept.look) => {
    if (!saveCallouts({ types: next, look })) { app.say("This couldn't be saved on this device."); return false; }
    app.dataChanged(workspace, "callouts");
    return true;
  };
  return { app, kept, types, uses, save };
}

/** How a type looks in a note: as a block, and as a word. */
function Sample({ type, words }: { type: Pick<CalloutType, "color" | "icon">; words: string }) {
  const look = { "--callout": type.color, "--callout-icon": calloutMask(type.icon) } as CSSProperties;
  return <div className="callout-sample" aria-hidden="true">
    <div className="comet-callout" data-callout="" style={look}><span className="comet-callout-icon" /><div className="comet-callout-content"><p className="comet-callout-title">{words}</p><p>A block, for what should stand apart.</p></div></div>
    <p>And a <span className="comet-callout-word" data-callout="" style={look}>{words.toLowerCase()}</span> inside a sentence.</p>
  </div>;
}

export function CalloutsPage() {
  const { app, kept, types, uses, save } = useCallouts();
  const unknown = unknownWords(uses, types);
  const row = (word: string, name: string, count: number, type?: CalloutType) => (
    <li key={word} className="row"><button type="button" className="row-main" onClick={() => app.open({ kind: "callout", word })}>
      {type ? <Glyph name={type.icon} color={type.color} /> : <span className="row-icon">{Icon.plus()}</span>}
      <span className="row-text"><span className="row-title">{name}</span><span className="row-meta">{[type ? `[!${word}]` : "Not described yet", count ? notes(count) : ""].filter(Boolean).join(" · ")}</span></span>
      <span className="row-chevron">{Icon.chevron()}</span>
    </button></li>
  );
  const rows = (list: CalloutType[]) => <ul className="rows">{list.map((type) => row(type.id, type.name, notesWith(type, uses, types).length, type))}</ul>;
  const own = types.filter((type) => !isBuiltIn(type.id));
  return (
    <>
      <Header title="Callouts"><IconButton label="New type" onClick={() => app.open({ kind: "callout", word: "" })}>{Icon.plus()}</IconButton></Header>
      <div className="scroll">
        <div className="card">
          <Sample type={types.find((type) => type.id === "tip")!} words="Tip" />
          <Segments label="Style of all callouts" value={kept.look} onChange={(look) => save(kept.types, look)} options={LOOKS} />
          <p className="hint">Type [! in a note to use one. The types follow you to every workspace and synced device.</p>
        </div>
        {unknown.length ? <><h2 className="section">In your notes, without a type</h2><ul className="rows">{unknown.map(([word, places]) => row(word, `[!${word}]`, places.size))}</ul></> : null}
        <h2 className="section">Yours</h2>
        {own.length ? rows(own) : <div className="card"><p className="hint">Make your own with a name, a colour and an icon.</p><div className="actions"><button type="button" className="button is-main" onClick={() => app.open({ kind: "callout", word: "" })}>New type</button></div></div>}
        <h2 className="section">From Comet</h2>
        {rows(types.filter((type) => isBuiltIn(type.id)))}
      </div>
    </>
  );
}

export function CalloutPage({ word: asked }: { word: string }) {
  const { app, kept, types, uses, save } = useCallouts();
  const [{ draft, fresh }, setHeld] = useState(() => calloutDraft(asked, types));
  const [words, setWords] = useState(() => draft.also.join(", ")), [problem, setProblem] = useState("");
  const word = fresh ? draft.id || wordOf(draft.name) : draft.id, others = kept.types.filter((type) => type.id !== draft.id);
  const taken = (one: string) => types.find((type) => (type.id !== word || fresh) && (type.id === one || type.also.includes(one)));
  const wordsIn = (text: string) => [...new Set(text.split(",").map(wordOf).filter((one) => one && one !== word))], clash = wordsIn(words).find(taken);
  /** A type that is there is kept as it is changed; a new one when it is added. */
  const change = (patch: Partial<CalloutType>) => {
    const next = { ...draft, ...patch };
    setHeld({ draft: next, fresh }); setProblem("");
    if (!fresh && next.name.trim()) save([...others, next]);
  };
  const add = () => {
    if (!word) { setProblem("Give it a name first."); return; }
    if (taken(word)) { setProblem(`“${word}” already means ${taken(word)!.name}. Choose another name.`); return; }
    if (kept.types.length >= MAX_CALLOUTS) { setProblem(`There is room for ${MAX_CALLOUTS} types.`); return; }
    if (save([...kept.types, { ...draft, id: word, name: draft.name.trim() || word }])) app.goUp();
  };
  const original = BUILT_IN_CALLOUTS.find((type) => type.id === draft.id), changed = !!original && kept.types.some((type) => type.id === draft.id);
  const places = fresh ? [...(uses?.get(word) ?? [])] : notesWith(draft, uses, types);
  return (
    <>
      <Header title={fresh ? "New callout type" : draft.name.trim() || word} />
      <div className="scroll">
        <form className="card" onSubmit={(event) => { event.preventDefault(); if (fresh) add(); else (document.activeElement as HTMLElement | null)?.blur(); }}>
          <Sample type={draft} words={draft.name.trim() || "New type"} />
          <TextField label="Name" value={draft.name} placeholder="Idea" onChange={(name) => change({ name: name.slice(0, 60) })} />
          <TextField label="Other words for it" value={words} placeholder="spark, thought" onChange={(text) => { setWords(text); change({ also: wordsIn(text).filter((one) => !taken(one)) }); }} />
          {clash ? <p className="problem" role="alert">“{clash}” already means {taken(clash)!.name}.</p> : null}
          {word ? <p className="hint">Written [!{word}] in your notes{fresh ? "" : ", also after you rename it"}.</p> : null}
          <div className="field"><span>Colour</span><div className="swatches callout-colours">
            {CALLOUT_COLORS.map((color) => <button key={color} type="button" className={draft.color === color ? "swatch is-on" : "swatch"} style={{ background: color }} aria-label={`Colour ${color}`} aria-pressed={draft.color === color} onClick={() => change({ color })} />)}
            <label className={CALLOUT_COLORS.includes(draft.color) ? "swatch is-any" : "swatch is-any is-on"} style={CALLOUT_COLORS.includes(draft.color) ? undefined : { background: draft.color }}><input type="color" aria-label="Any colour" value={draft.color} onChange={(event) => change({ color: event.target.value.toLowerCase() })} /></label>
          </div></div>
          <div className="field"><span>Icon</span><div className="callout-icons">
            {Object.keys(CALLOUT_ICONS).map((icon) => <button key={icon} type="button" aria-label={icon.replace(/-/g, " ")} aria-pressed={draft.icon === icon} className={draft.icon === icon ? "is-on" : undefined} onClick={() => change({ icon })}><Glyph name={icon} color={draft.icon === icon ? draft.color : undefined} /></button>)}
          </div></div>
          {problem ? <p className="problem" role="alert">{problem}</p> : null}
          {fresh ? <div className="form-actions"><button type="submit" className="button is-main">Add type</button></div>
            : changed ? <div className="form-actions"><button type="button" className="button" onClick={() => { if (save(others)) { setHeld({ draft: original!, fresh: false }); setWords(original!.also.join(", ")); } }}>Back to Comet's own</button></div>
              // Nothing in the notes changes with it, and its word is offered again in the list.
              : original ? null : <div className="form-actions"><button type="button" className="button is-quiet-danger" onClick={() => { if (save(others)) app.goUp(); }}>Delete type</button></div>}
        </form>
        {places.length ? <><h2 className="section">Used in {notes(places.length)}</h2><ul className="rows">{places.map(([path, count]) => (
          <li key={path} className="row"><button type="button" className="row-main" onClick={() => app.open({ kind: "file", workspace: app.workspace, path })}><span className="row-icon">{Icon.note()}</span><span className="row-text"><span className="row-title">{nameOf(path).replace(/\.(?:md|markdown)$/i, "")}</span></span>{count > 1 ? <span className="due">{count} times</span> : null}</button></li>
        ))}</ul></> : null}
      </div>
    </>
  );
}

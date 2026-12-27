/** The drawer at the right: the outline of the open note, what leads to it and from it, its tags, and how long it is. */
import { useEffect, useMemo, useState } from "react";
import { countWords, inlineText, parseBlocks } from "../../shared/ts/markdown";
import { useApp } from "./App";
import { linksOf } from "./graph";
import { useEntries, useMarks } from "./marks";
import { marksOf } from "./organization";
import { fileKind, isTemplate, parentOf, shownTitle, whenText } from "./paths";
import { fileIcon } from "./Tabs";

/** The most notes that are read to find what leads here. */
const READ_MOST = 300;

export function NotePanel({ workspace, path, shown }: { workspace: string; path: string; shown: boolean }) {
  const app = useApp();
  const { device, live } = app;
  const entries = useEntries(workspace, isTemplate(path));
  const marks = useMarks(workspace);
  const mine = marksOf(marks.records, path);
  // The note is being written while this is open on a tablet: it is looked at now and then, never on each letter.
  const [text, setText] = useState("");
  useEffect(() => {
    if (!shown) return;
    const look = () => { if (live.current?.path === path) setText(live.current.text); };
    look();
    const timer = setInterval(look, 700);
    return () => clearInterval(timer);
  }, [shown, live, path]);
  const [texts, setTexts] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!shown || !entries) return;
    let alive = true;
    const notes = entries.filter((entry) => !entry.dir && entry.path !== path && fileKind(entry.path) === "note").slice(0, READ_MOST);
    void (async () => {
      const found: Record<string, string> = {};
      for (let at = 0; at < notes.length && alive; at += 12) await Promise.all(notes.slice(at, at + 12).map((note) => device.read(workspace, note.path).then((read) => { if (read !== null) found[note.path] = read; }, () => undefined)));
      if (alive) setTexts(found);
    })();
    return () => { alive = false; };
  }, [shown, entries, device, workspace, path]);

  const headings = useMemo(() => parseBlocks(text).flatMap((block) => (block.kind === "h" ? [{ level: block.level, text: inlineText(block.inlines) }] : [])), [text]);
  const { to, from } = useMemo(() => {
    const files = new Set((entries ?? []).filter((entry) => !entry.dir).map((entry) => entry.path));
    const byName = new Map<string, string[]>();
    for (const file of files) if (fileKind(file) === "note") { const name = shownTitle(file).toLowerCase(); byName.set(name, [...(byName.get(name) ?? []), file]); }
    return { to: linksOf(path, text, files, byName), from: Object.entries(texts).filter(([source, body]) => linksOf(source, body, files, byName).includes(path)).map(([source]) => source) };
  }, [entries, texts, text, path]);
  const goTo = (index: number) => {
    if (!app.wide) app.toggleSide("right");
    document.querySelectorAll(".stage .note-rich :is(h1, h2, h3, h4, h5, h6)")[index]?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const links = (title: string, paths: string[], none: string) => (
    <section>
      <h2>{title}</h2>
      {paths.length ? paths.map((file) => <button key={file} type="button" className="panel-link" onClick={() => app.open({ kind: "file", workspace, path: file })}>{fileIcon(file)}<span>{shownTitle(file)}{parentOf(file) ? <small>{parentOf(file)}</small> : null}</span></button>) : <p className="hint">{none}</p>}
    </section>
  );
  const entry = entries?.find((item) => item.path === path);
  return (
    <div className="about">
      <section>
        <h2>Outline</h2>
        {headings.length ? headings.map((heading, index) => <button key={index} type="button" className="panel-heading" style={{ paddingLeft: 10 + (heading.level - Math.min(...headings.map((item) => item.level))) * 14 }} onClick={() => goTo(index)}>{heading.text || "Untitled"}</button>) : <p className="hint">The headings of this note are listed here.</p>}
      </section>
      {links("Linked from", from, "No other note leads here.")}
      {links("Links to", to, "It leads to no other note. Type @ in it to link one.")}
      {marks.tags.size ? (
        <section>
          <h2>Tags</h2>
          <div className="chips">
            {[...marks.tags.values()].map((tag) => { const on = mine.tags.includes(tag.key); return <button key={tag.key} type="button" className={on ? "chip is-on" : "chip"} aria-pressed={on} onClick={() => marks.change(path, { tags: on ? mine.tags.filter((key) => key !== tag.key) : [...mine.tags, tag.key] })}><i style={{ background: tag.color }} />{tag.name}</button>; })}
          </div>
        </section>
      ) : null}
      <section>
        <h2>About</h2>
        <dl><dt>Words</dt><dd>{countWords(text)}</dd><dt>Characters</dt><dd>{text.length}</dd>{entry?.modified ? <><dt>Changed</dt><dd>{whenText(entry.modified, Date.now())}</dd></> : null}<dt>In</dt><dd>{[workspace, ...parentOf(path).split("/").filter(Boolean)].join(" › ")}</dd></dl>
      </section>
    </div>
  );
}

/** Finding words in the note that is open. What is found is coloured by the browser itself, so nothing in the note is touched. */
import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";

const BLOCK = "p, h1, h2, h3, h4, h5, h6, li, td, th, pre, blockquote";
/** Every place in `root` where `words` stands, also where a part of it is bold or a link. */
export function placesOf(root: Element, words: string): Range[] {
  const wanted = words.toLowerCase(), found: Range[] = [];
  if (!wanted) return found;
  const walker = document.createTreeWalker(root, 4 /* the texts */);
  let block: Element | null = null, parts: Array<{ node: Text; from: number }> = [], text = "";
  const look = () => {
    // Lower case can be longer than what was written (İ): then the letters no longer tell where they stand.
    const low = text.toLowerCase(), all = low.length === text.length ? low : text;
    for (let at = all.indexOf(wanted); at >= 0; at = all.indexOf(wanted, at + wanted.length)) {
      const spot = (place: number, end: boolean) => { const part = [...parts].reverse().find((one) => (end ? one.from < place : one.from <= place))!; return [part.node, place - part.from] as const; };
      const range = document.createRange();
      range.setStart(...spot(at, false)); range.setEnd(...spot(at + wanted.length, true));
      found.push(range);
    }
    parts = []; text = "";
  };
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const its = node.parentElement?.closest(BLOCK) ?? null;
    if (its !== block) { look(); block = its; }
    parts.push({ node, from: text.length }); text += node.data;
  }
  look();
  return found;
}

type Colours = { highlights?: { set(name: string, value: unknown): void; delete(name: string): void } };
export function FindBar({ onClose }: { onClose: () => void }) {
  const [words, setWords] = useState("");
  const [seen, setSeen] = useState({ at: 0, count: 0 });
  const places = useRef<Range[]>([]);
  const colour = (name: string, ranges: Range[]) => {
    const { highlights } = (globalThis.CSS ?? {}) as Colours, Highlight = (globalThis as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
    if (!highlights || !Highlight) return;
    if (ranges.length) highlights.set(name, new Highlight(...ranges)); else highlights.delete(name);
  };
  const go = (to: number) => {
    const all = places.current, at = all.length ? (to + all.length) % all.length : 0, place = all[at];
    setSeen({ at, count: all.length });
    colour("comet-here", place ? [place] : []);
    const scroll = document.querySelector<HTMLElement>(".stage > .page .note-scroll"), box = place?.getBoundingClientRect?.();
    if (scroll && box) scroll.scrollBy?.({ top: box.top - scroll.getBoundingClientRect().top - scroll.clientHeight * 0.35, behavior: "smooth" });
  };
  useEffect(() => {
    const note = document.querySelector(".stage > .page :is(.note-rich, .note-plain)");
    places.current = note ? placesOf(note, words.trim()) : [];
    colour("comet-found", places.current);
    go(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [words]);
  useEffect(() => () => { colour("comet-found", []); colour("comet-here", []); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <form className="find" role="search" onSubmit={(event) => { event.preventDefault(); go(seen.at + 1); }} onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
      {Icon.search()}
      <input type="search" autoFocus value={words} onChange={(event) => setWords(event.target.value)} placeholder="Find in note" aria-label="Find in note" autoCapitalize="none" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" />
      <span className="find-count" role="status">{words.trim() ? (seen.count ? `${seen.at + 1} of ${seen.count}` : "None") : ""}</span>
      <button type="button" className="bar-button is-up" aria-label="The one before" disabled={!seen.count} onClick={() => go(seen.at - 1)}>{Icon.chevron()}</button>
      <button type="button" className="bar-button is-down" aria-label="The next one" disabled={!seen.count} onClick={() => go(seen.at + 1)}>{Icon.chevron()}</button>
      <button type="button" className="bar-button" aria-label="Stop finding" onClick={onClose}>{Icon.close()}</button>
    </form>
  );
}

/**
 * A note, drawn for reading. What a note says is decided by the parser the
 * desktop app's own tools use (shared/ts/markdown.ts); here its blocks are
 * only given a shape. Nothing in a note is ever run or fetched: text is put
 * on the page as text, and a picture is shown only when it is a file of the
 * workspace.
 */
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { DRAWINGS, drawingDocument, type DrawingKind } from "../../shared/ts/drawingFile";
import { parseFlowchart } from "../../shared/ts/flowchart";
import { CometFlowchart } from "../../shared/ts/flowchartView";
import { CometMindMap } from "../../shared/ts/mindMapView";
import { inOrder, refsIn, splitFootnotes } from "../../shared/ts/footnotes";
import { parseBlocks, parseInline, type Block, type Inline, type ListItem } from "../../shared/ts/markdown";
import { calloutAttributes } from "../../shared/ts/calloutBlocks";
import { calloutName, styleCallouts } from "../../shared/ts/callouts";
import { safeWebUrl } from "../../shared/ts/webAddress";
import { box, close, closed, type EmbedHost } from "./embeds";
import { documentKind, noteFilePlace } from "../../shared/ts/noteMedia";
import { fileKind, mediaType, parentOf, shownTitle } from "./paths";

/** The desktop editor writes a few things that are not Markdown: spaces that don't break, and some marks as tags. For reading they are taken out; the file is not changed. */
export function forReading(text: string): string {
  return text.replace(/&(?:amp;)*(?:nbsp|#160|#xa0);/gi, " ").replace(/\u00a0/g, " ").replace(/<br\s*\/?>/gi, " ").replace(/<\/?(?:span|mark|u)\b[^>]*>/gi, "");
}

/** Where a picture named in a note is, inside the workspace; null when it is not a file of the workspace. */
export function pictureInWorkspace(notePath: string, source: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(source) || source.startsWith("//")) return null;
  let wanted = source.split(/[?#]/)[0];
  try { wanted = decodeURIComponent(wanted); } catch { /* used as written */ }
  const own = noteFilePlace(wanted);
  if (own) return own;
  const parts = wanted.startsWith("/") ? [] : parentOf(notePath).split("/").filter(Boolean);
  for (const part of wanted.replace(/\\/g, "/").split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") { if (!parts.length) return null; parts.pop(); } else parts.push(part);
  }
  return parts.length ? parts.join("/") : null;
}

/** A film, music, a PDF or a document of the workspace, which a note holds as it holds a picture. */
export const isMedia = (path: string) => ["video", "audio", "pdf"].includes(fileKind(path)) || documentKind(path) !== null;
/** The desktop app writes how wide something is shown after its words: "Trip|420". */
export const pictureWords = (alt: string) => { const [, words, width] = /^(.*?)(?:\|(\d+))?$/s.exec(alt)!; return { words, width: width ? Number(width) : null }; };

/** What marks a callout (shared/ts/calloutBlocks.ts) in the page. */
const callout = (kind: string) => { const { style, ...rest } = calloutAttributes(kind); return { ...rest, style: { "--callout-word": style.slice(style.indexOf(":") + 1) } as CSSProperties }; };
/** Words with a callout's look: "[!idea]{these words}". */
const plain = (text: string, key: number): ReactNode => {
  const parts = text.split(/\[!([^\]\n]+)\]\{([^{}\n]+)\}/);
  return parts.length < 2 ? text : <Fragment key={key}>{parts.map((part, at) => (at % 3 === 0 ? part : at % 3 === 1 ? null : <span key={at} className="comet-callout-word" {...callout(parts[at - 1])}>{part}</span>))}</Fragment>;
};

export interface NoteViewProps {
  text: string;
  path: string;
  /** A box was tapped: the Nth task of the note, counted from 0. */
  onToggleTask?: (index: number) => void;
  onLink: (address: string) => void;
  loadPicture: (path: string) => Promise<Uint8Array>;
  /** Draws a link's video or card under its block, as in a note. */
  embeds?: EmbedHost;
  /** What the number of each footnote is; the note itself says so. */
  numbers?: Map<string, number>;
}

/** The boxes of some links, the same ones a note has. */
export function Boxes({ urls, host }: { urls: string[]; host: EmbedHost }) {
  const into = useRef<HTMLDivElement>(null);
  const [turn, setTurn] = useState(0);
  const all = urls.join("\n");
  useEffect(() => {
    const element = into.current!, gone = new Set(closed());
    element.replaceChildren(...[...new Set(all.split("\n"))].flatMap((address) => {
      const url = safeWebUrl(address), mark = `${host.scope()} ${url}`;
      return url && !gone.has(mark) ? [box(url, host, element.ownerDocument, () => { close(mark); setTurn((n) => n + 1); })] : [];
    }));
  }, [all, host, turn]);
  return <div ref={into} />;
}

/** `[words](place)` for a place of the workspace or a mail address, and a bare `www.` address, which the shared parser leaves as typed. */
function linked(list: Inline[]): Inline[] {
  return list.flatMap((item): Inline[] => {
    if (item.kind !== "text" || !/\]\(|www\./i.test(item.text)) return [item];
    const parts = item.text.split(/\[([^\]\n]+)\]\(([^)\s]+)\)|\b(www\.[^\s<>"]+[^\s<>".,;:!?)])/i);
    return parts.flatMap((part, at): Inline[] => {
      if (!part) return [];
      if (at % 4 === 0) return [{ kind: "text", text: part }];
      if (at % 4 === 1) return [{ kind: "link", text: part, href: parts[at + 1] }];
      return at % 4 === 3 ? [{ kind: "link", text: part, href: `https://${part}` }] : [];
    });
  });
}

const webLinks = (entry: Block): string[] => {
  const lists: Inline[][] = "items" in entry ? (entry.items as ListItem[]).map((item) => item.inlines) : "inlines" in entry ? [entry.inlines as Inline[]] : [];
  return lists.flatMap((list) => linked(list).flatMap((item) => (item.kind === "link" && /^https?:/i.test(item.href) ? [item.href] : [])));
};

function Picture({ path, label, load }: { path: string; label: string; load: (path: string) => Promise<Uint8Array> }) {
  const [address, setAddress] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let made = "", alive = true;
    setAddress(null); setMissing(false);
    load(path).then((bytes) => {
      if (!alive) return;
      made = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mediaType(path) }));
      setAddress(made);
    }, () => { if (alive) setMissing(true); });
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [path, load]);
  if (missing) return <span className="note-picture-missing">Picture not found: {label || path}</span>;
  return address ? <img className="note-picture" src={address} alt={label} /> : <span className="note-picture-missing">Loading picture…</span>;
}

function Spoiler({ text }: { text: string }) {
  const [shown, setShown] = useState(false);
  return <span className={shown ? "note-spoiler is-shown" : "note-spoiler"} role="button" tabIndex={0} aria-label={shown ? undefined : "Hidden text, tap to show"} onClick={() => setShown(true)}>{text}</span>;
}

function inlines(written: Inline[], props: NoteViewProps): ReactNode[] {
  const out: ReactNode[] = [], list = linked(written);
  // A tap on a link is for the link, not for what it stands in (a card of a board).
  const follow = (href: string) => (event: { stopPropagation(): void }) => { event.stopPropagation(); props.onLink(href); };
  list.forEach((item, index) => {
    const next = list[index + 1];
    // "![label](place)" is a picture: the parser reads it as a "!" and a link.
    if (item.kind === "text" && item.text.endsWith("!") && next?.kind === "link") {
      if (item.text.length > 1) out.push(item.text.slice(0, -1));
      return;
    }
    const before = list[index - 1];
    if (item.kind === "link" && before?.kind === "text" && before.text.endsWith("!")) {
      const place = pictureInWorkspace(props.path, item.href);
      if (place && isMedia(place)) { out.push(<button key={index} type="button" className="note-link" onClick={follow(item.href)}>{shownTitle(place)}</button>); return; }
      out.push(place
        ? <Picture key={index} path={place} label={pictureWords(item.text).words} load={props.loadPicture} />
        : <button key={index} type="button" className="note-link" onClick={follow(item.href)}>{item.text || "Picture on the web"}</button>);
      return;
    }
    const within = (words: string) => (/\[\^|\]\(|https?:\/\/|www\./i.test(words) ? inlines(parseInline(words), props) : words);
    switch (item.kind) {
      case "text": out.push(plain(item.text, index)); break;
      case "br": out.push(<br key={index} />); break;
      case "strong": out.push(<strong key={index}>{within(item.text)}</strong>); break;
      case "strongEm": out.push(<strong key={index}><em>{within(item.text)}</em></strong>); break;
      case "em": out.push(<em key={index}>{within(item.text)}</em>); break;
      case "underline": out.push(<u key={index}>{within(item.text)}</u>); break;
      case "strike": out.push(<s key={index}>{within(item.text)}</s>); break;
      case "spoiler": out.push(<Spoiler key={index} text={item.text} />); break;
      case "code": out.push(<code key={index}>{item.text}</code>); break;
      case "footnote": { const number = props.numbers?.get(item.id); out.push(number ? <Ref key={index} number={number} /> : `[^${item.id}]`); break; }
      case "link": out.push(<button key={index} type="button" className="note-link" onClick={follow(item.href)}>{item.text}</button>); break;
    }
  });
  return out;
}

/** One line of words with its links, for what is no note: a row of a to-do list, the words in a shape. */
export function Line(props: Pick<NoteViewProps, "text" | "path" | "onLink" | "loadPicture">) {
  return <>{inlines(parseInline(props.text), props)}</>;
}

/** The number of a footnote: a tap goes to it in the list below. */
const Ref = ({ number }: { number: number }) => <sup className="comet-footnote-ref" data-n={number} onClick={(event) => {
  event.stopPropagation();
  const list = event.currentTarget.closest(".note-reading")?.querySelector<HTMLDetailsElement>(":scope > .comet-footnotes");
  if (!list) return;
  list.open = true;
  list.querySelectorAll(".comet-footnote")[number - 1]?.scrollIntoView({ block: "nearest" });
}} />;

/** The mind map or flowchart a piece of code stands for, if it does. */
const drawingOf = (language: string, text: string): DrawingKind | null => (language === "mindmap" ? "mindmap" : language === "mermaid" && parseFlowchart(text) ? "flowchart" : null);

/** A mind map or a flowchart, to be looked at: drawn by the same code that draws it where it is written. */
function Drawing({ kind, options, text }: { kind: DrawingKind; options: string; text: string }) {
  const place = useRef<HTMLDivElement>(null);
  const scale = Number(/\bscale=([\d.]+)/.exec(options)?.[1]) || 1;
  useEffect(() => {
    const editor = new Editor({
      element: place.current!, editable: false,
      extensions: [drawingDocument(kind), StarterKit.configure({ document: false, trailingNode: false }), kind === "mindmap" ? CometMindMap : CometFlowchart],
      content: { type: "doc", content: [{ type: DRAWINGS[kind].node, attrs: { options }, ...(text ? { content: [{ type: "text", text }] } : {}) }] },
    });
    return () => editor.destroy();
  }, [kind, options, text]);
  return <div ref={place} className="note-drawing" style={scale === 1 ? undefined : { zoom: scale }} />;
}

export function NoteView(given: NoteViewProps) {
  const { body, notes, folded } = splitFootnotes(given.text);
  const order = refsIn([body.replace(/^ {0,3}(`{3,}|~{3,})[^]*?^ {0,3}\1.*$/gm, ""), ...notes.map((note) => note.text)].join("\n"), (id) => notes.some((note) => note.id === id));
  const listed = inOrder(order, notes, (note) => note.id);
  const props = { ...given, numbers: given.numbers ?? new Map(listed.map((note, index) => [note.id, index + 1])) };
  const blocks = parseBlocks(forReading(body));
  let task = 0;
  useEffect(() => styleCallouts(document), []);
  const quote = (list: Inline[], index: number) => {
    const first = list[0], found = first?.kind === "text" && /^\[!([^\]\n]+)\][+-]?[ \t]*/.exec(first.text);
    if (!found) return <blockquote key={index}>{inlines(list, props)}</blockquote>;
    const rest: Inline[] = [{ ...first, text: first.text.slice(found[0].length) }, ...list.slice(1)], end = rest.findIndex((one) => one.kind === "br");
    const title = end < 0 ? rest : rest.slice(0, end), body = end < 0 ? [] : rest.slice(end + 1);
    return <div key={index} className="comet-callout" {...callout(found[1])}><span className="comet-callout-icon" aria-hidden="true" /><div className="comet-callout-content">
      <p className="comet-callout-title">{title.some((one) => one.kind !== "text" || one.text.trim()) ? inlines(title, props) : calloutName(found[1])}</p>{body.length > 0 && <p>{inlines(body, props)}</p>}
    </div></div>;
  };
  const item = (entry: ListItem, index: number) => {
    if (!entry.box) return <li key={index} value={entry.number}>{inlines(entry.inlines, props)}</li>;
    const mine = task++;
    return (
      <li key={index} className={entry.done ? "note-task is-done" : "note-task"}>
        <input type="checkbox" checked={!!entry.done} disabled={!props.onToggleTask} onChange={() => props.onToggleTask?.(mine)} aria-label={entry.done ? "Done" : "Not done"} />
        <span>{inlines(entry.inlines, props)}</span>
      </li>
    );
  };
  const block = (entry: Block, index: number): ReactNode => {
    switch (entry.kind) {
      case "blank": return null;
      case "p": return <p key={index}>{inlines(entry.inlines, props)}</p>;
      case "h": { const Heading = `h${entry.level}` as "h1" | "h2" | "h3" | "h4"; return <Heading key={index}>{inlines(entry.inlines, props)}</Heading>; }
      case "ul": return <ul key={index} className={entry.items.every((one) => one.box) ? "note-tasks" : undefined}>{entry.items.map(item)}</ul>;
      case "ol": return <ol key={index}>{entry.items.map(item)}</ol>;
      case "quote": return quote(entry.inlines, index);
      case "code": {
        const drawing = drawingOf(entry.language, entry.text);
        if (drawing) return <Drawing key={index} kind={drawing} options={entry.options ?? ""} text={entry.text} />;
        return <pre key={index}><code>{entry.text}</code></pre>;
      }
      case "table": return (
        <div key={index} className="note-table-wrap"><table className="note-table">
          <thead><tr>{entry.header.map((cell, c) => <th key={c} style={entry.align[c] ? { textAlign: entry.align[c]! } : undefined}>{inlines(cell, props)}</th>)}</tr></thead>
          <tbody>{entry.rows.map((row, r) => <tr key={r}>{row.map((cell, c) => <td key={c} style={entry.align[c] ? { textAlign: entry.align[c]! } : undefined}>{inlines(cell, props)}</td>)}</tr>)}</tbody>
        </table></div>
      );
      case "rule": return <hr key={index} />;
    }
  };
  const boxed = (entry: Block, index: number) => {
    const urls = props.embeds ? webLinks(entry) : [];
    return urls.length ? <Fragment key={index}>{block(entry, index)}<Boxes urls={urls} host={props.embeds!} /></Fragment> : block(entry, index);
  };
  return <div className="note-reading">{blocks.map(boxed)}{listed.length ? (
    <details className="comet-footnotes" open={!folded} onClick={(event) => event.stopPropagation()}>
      <summary className="comet-footnotes-head"><span>Footnotes</span><small>{listed.length}</small></summary>
      <div className="comet-footnotes-list">{listed.map((note, index) => <div key={note.id} className="comet-footnote" style={{ "--footnote": `"${index + 1}"` } as CSSProperties}><span className="comet-footnote-number" /><div className="comet-footnote-body"><NoteView {...props} text={note.text} onToggleTask={undefined} /></div></div>)}</div>
    </details>
  ) : null}</div>;
}

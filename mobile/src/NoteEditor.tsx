/**
 * A note, to read and to write. It is the editor of the desktop app (the
 * shared code in shared/ts says what a note is and how it is written to its
 * file), so a note looks the same on both, keeps the size and colour its text
 * was given, and is saved the same way.
 *
 * While reading, nothing can be typed and the keyboard stays away, but a box
 * can still be ticked and a link followed; a tap on the text begins writing
 * right there. While writing, the row of buttons above the keyboard gives the
 * text its shape (WritingBar.tsx).
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { blockIcon, iconForItemId } from "../../shared/ts/blockIcons";
import { insideDocument, showDocument } from "../../shared/ts/documentView";
import { holdPlace } from "../../shared/ts/lastPlace";
import { documentKind, readMedia, writeMedia, type DocumentKind } from "../../shared/ts/noteMedia";
import { Editor, type NodeViewRendererProps } from "@tiptap/core";
import Image from "@tiptap/extension-image";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { bodyEnd, writingEnd } from "../../shared/ts/footnoteBlocks";
import { cleanNoteMarkdown } from "../../shared/ts/markdown";
import { noteNamed, noteNameLinks, notesByName } from "../../shared/ts/noteNames";
import { NOTE_KIT, cometLinkExtension, noteBlockExtensions } from "../../shared/ts/noteExtensions";
import { CometTriggerMenus, type MentionItem } from "../../shared/ts/triggerMenus";
import { PhoneEmbeds, type EmbedHost } from "./embeds";
import { CometFlowchart } from "../../shared/ts/flowchartView";
import { CometMindMap } from "../../shared/ts/mindMapView";
import { richTextExtensions } from "../../shared/ts/richText";
import { NoteView, isMedia, pictureInWorkspace, pictureWords } from "./NoteView";
import { fileKind, kindLabel, mediaType, nameOf, noteRelativeHref, shownTitle } from "./paths";
import { useApp } from "./App";
import { LinkSheet, openable } from "./LinkSheet";
import { WritingBar } from "./WritingBar";

export interface NoteEditorProps {
  text: string;
  /** Goes up when `text` came from the file rather than from this editor. */
  revision: number;
  /** The note's place in its workspace: pictures and links are found from it. */
  path: string;
  writing: boolean;
  /** Under what its last place is remembered; a text that scrolls with something else has none. */
  place?: string;
  label: string;
  /** What stands above the text and scrolls with it. */
  head?: ReactNode;
  /** The person began to write, or is done. */
  onWriting(writing: boolean): void;
  onChange(markdown: string): void;
  /** A link was tapped: an address on the web, or the place of a file of the workspace. */
  onLink(address: string): void;
  loadPicture(path: string): Promise<Uint8Array>;
  /** What draws a link's video or card under it; without it links stay links. */
  embeds?: Omit<EmbedHost, "scope" | "open">;
  /** Where a film or music of the workspace can be played from. */
  loadAddress(path: string): Promise<string>;
  /** Notes of the workspace `@` may link to; the dates every Comet offers are added by the menu itself. */
  mentions?: MentionItem[];
  /** The templates of the workspace, which `/` puts in. */
  templates?: { label: string; load: () => Promise<string> }[];
  /** It is written in from the start, with the caret at this place of the window or, without one, at the end. */
  begin?: { x: number; y: number } | null;
  /** Where the bar goes when the text stands in something smaller than the page. */
  bar?: HTMLElement | null;
}

/** The text of a note as its file holds it. */
export const noteMarkdown = (editor: Editor) => cleanNoteMarkdown(editor.getMarkdown());

/** A document of the workspace, shown in the note: its name opens it, the arrow folds it to that name. */
function documentIn(kind: DocumentKind, file: string, { node, editor, getPos }: NodeViewRendererProps, props: { current: NoteEditorProps }) {
  const dom = document.createElement("div"), bar = document.createElement("div"), name = document.createElement("button"), mark = document.createElement("i"), words = document.createElement("span"), small = document.createElement("small"), fold = document.createElement("button"), place = document.createElement("div");
  dom.className = "note-media is-document"; dom.contentEditable = "false";
  bar.className = "note-document-bar"; name.type = fold.type = "button"; name.className = "note-file"; fold.className = "note-document-fold";
  mark.innerHTML = blockIcon(iconForItemId(kind)); small.textContent = kindLabel(file); words.append(shownTitle(file), small); name.append(mark, words);
  fold.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>';
  bar.append(name, fold); dom.append(bar, place);
  name.addEventListener("click", (event) => { event.stopPropagation(); props.current.onLink(noteRelativeHref(props.current.path, file)); });
  let now = node, folded: boolean | null = null, shown: ReturnType<typeof showDocument> | null = null;
  const media = () => readMedia(String(now.attrs.src || ""), String(now.attrs.alt || ""));
  const show = (hide: boolean) => {
    if (hide === folded) return;
    folded = hide; dom.classList.toggle("is-folded", hide); place.hidden = hide;
    fold.setAttribute("aria-expanded", String(!hide)); fold.setAttribute("aria-label", `${hide ? "Show" : "Minimize"} ${shownTitle(file)}`);
    if (hide || shown || insideDocument(dom)) return;
    const read = props.current.loadPicture;
    shown = showDocument(place, kind, {
      bytes: () => read(file), text: async () => new TextDecoder().decode(await read(file)),
      // A link in the document starts from the document, not from the note it is shown in.
      note: (into, markdown) => {
        const root = createRoot(into), follow = (address: string) => { const to = pictureInWorkspace(file, address); props.current.onLink(to ? noteRelativeHref(props.current.path, to) : address); };
        root.render(<NoteView text={markdown} path={file} onLink={follow} loadPicture={read} />);
        return () => { setTimeout(() => root.unmount()); };
      },
    });
  };
  fold.addEventListener("click", (event) => {
    event.stopPropagation();
    const next = !folded, at = getPos();
    // Only while the note is written in is that kept in it.
    if (editor.isEditable && at !== undefined) editor.view.dispatch(editor.state.tr.setNodeMarkup(at, undefined, { ...now.attrs, ...writeMedia({ ...media(), folded: next }) }));
    show(next);
  });
  show(media().folded);
  return {
    dom, destroy: () => shown?.destroy(), stopEvent: () => true, ignoreMutation: () => true,
    update: (next: typeof node) => {
      if (next.type !== now.type || pictureInWorkspace(props.current.path, String(next.attrs.src || "")) !== file) return false;
      now = next; show(media().folded); return true;
    },
  };
}

/** A film or music in a note plays where it stands; a PDF is named there, and a tap opens it. */
function mediaIn(file: string, node: { type: unknown; attrs: Record<string, unknown> }, props: { current: NoteEditorProps }) {
  const kind = fileKind(file), dom = document.createElement("div");
  dom.className = "note-media"; dom.contentEditable = "false";
  let gone = () => {};
  if (kind === "pdf") {
    // Its pages are read in the note itself; its name opens it on a page of its own.
    const button = document.createElement("button"), words = document.createElement("span"), mark = document.createElement("i"), small = document.createElement("small"), pages = document.createElement("div");
    button.type = "button"; button.className = "note-file";
    mark.textContent = "PDF"; small.textContent = "Tap to open it whole"; words.append(nameOf(file), small);
    button.append(mark, words);
    button.addEventListener("click", (event) => { event.stopPropagation(); props.current.onLink(String(node.attrs.src)); });
    pages.className = "note-pdf";
    dom.append(button, pages);
    let alive = true, root: Root | null = null;
    void Promise.all([import("./PdfPage"), props.current.loadPicture(file)]).then(([{ PdfPage }, bytes]) => {
      if (!alive) return;
      root = createRoot(pages);
      root.render(<PdfPage bytes={bytes} only={readMedia(String(node.attrs.src), "").pages} wanted={null} onPlace={() => undefined} onProblem={(words) => { small.textContent = words; pages.remove(); }} />);
    }, () => { small.textContent = "This file couldn't be read."; pages.remove(); });
    // Not at once: the editor may be drawing inside React's own drawing.
    gone = () => { alive = false; setTimeout(() => root?.unmount()); };
  } else {
    const player = document.createElement(kind === "video" ? "video" : "audio"), { words, width } = pictureWords(String(node.attrs.alt || ""));
    player.controls = true; player.preload = "metadata"; player.setAttribute("playsinline", ""); player.setAttribute("aria-label", words || nameOf(file));
    if (width && kind === "video") player.style.width = `${width}px`;
    void props.current.loadAddress(file).then((address) => { player.src = address; }, () => undefined);
    dom.append(player);
  }
  return { dom, destroy: () => gone(), stopEvent: () => true, ignoreMutation: () => true, update: (next: { type: unknown; attrs: Record<string, unknown> }) => next.type === node.type && next.attrs.src === node.attrs.src };
}

/** Where `[[Name]]` leads, among the files `@` offers. */
function namesOf(props: { current: NoteEditorProps }) {
  let held: MentionItem[] | undefined, find = (_inside: string): string | null => null;
  return () => {
    const files = props.current.mentions;
    if (files && files !== held) {
      held = files;
      const places = new Map(files.map((file) => [file.id.replace(/^doc:/, ""), file.href ?? null])), byName = notesByName(places.keys());
      find = (inside) => places.get(noteNamed(inside, byName) ?? "") ?? null;
    }
    return find;
  };
}

function extensions(props: { current: NoteEditorProps }, held: { current: Editor | null }) {
  // A picture of the workspace is read from its file; one on the web is never fetched.
  const picture = Image.extend({
    addNodeView() {
      return (view) => {
        const { node } = view, file = pictureInWorkspace(props.current.path, String(node.attrs.src || "")), shownAs = file && documentKind(file);
        if (shownAs) return documentIn(shownAs, file, view, props);
        if (file && isMedia(file)) return mediaIn(file, node, props);
        const image = document.createElement("img");
        image.className = "note-picture";
        let made = "", shown = "";
        const show = (current: typeof node) => {
          const source = String(current.attrs.src || "");
          const { words, width } = pictureWords(String(current.attrs.alt || ""));
          image.alt = words;
          image.style.width = width ? `${width}px` : "";
          if (source === shown) return;
          shown = source;
          if (made) { URL.revokeObjectURL(made); made = ""; }
          image.removeAttribute("src");
          if (/^data:image\/(?:png|jpe?g|gif|webp);base64,/i.test(source)) { image.src = source; return; }
          const place = pictureInWorkspace(props.current.path, source);
          if (!place) return;
          props.current.loadPicture(place).then((bytes) => {
            if (shown !== source) return;
            made = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mediaType(place) }));
            image.src = made;
          }, () => undefined);
        };
        show(node);
        return { dom: image, update: (next) => { if (next.type !== node.type || isMedia(pictureInWorkspace(props.current.path, String(next.attrs.src || "")) ?? "")) return false; show(next); return true; }, destroy: () => { if (made) URL.revokeObjectURL(made); } };
      };
    },
  }).configure({ allowBase64: true });
  return [
    StarterKit.configure(NOTE_KIT),
    cometLinkExtension,
    // While reading, a box can still be ticked: the note is changed as if it had been ticked while writing.
    // The handle beside each block is for a mouse; here the gamepad moves and removes a block.
    ...noteBlockExtensions.filter((extension) => extension.name !== "cometBlockHandle").map((extension) => (extension.name === "taskItem" ? extension.configure({
      onReadOnlyChecked: (node: unknown, checked: boolean) => {
        const editor = held.current;
        if (!editor) return false;
        let at = -1;
        editor.state.doc.descendants((found, pos) => { if (found === node) at = pos; return at < 0; });
        if (at < 0) return false;
        editor.view.dispatch(editor.state.tr.setNodeAttribute(at, "checked", checked));
        return true;
      },
    }) : extension)),
    CometTriggerMenus.configure({ flat: true, getMentions: () => props.current.mentions ?? [], getTemplates: () => props.current.templates ?? [] }),
    noteNameLinks(namesOf(props)),
    ...richTextExtensions,
    CometMindMap.configure({ touch: true }), CometFlowchart.configure({ touch: true }),
    ...(props.current.embeds ? [PhoneEmbeds.configure({ host: {
      scope: () => props.current.path,
      page: (url) => props.current.embeds!.page(url),
      player: () => props.current.embeds!.player(),
      open: (url) => props.current.onLink(url),
    } })] : []),
    picture,
    Markdown,
  ];
}

export function NoteEditor(props: NoteEditorProps) {
  const host = useRef<HTMLDivElement>(null), scroller = useRef<HTMLDivElement>(null);
  const live = useRef(props);
  live.current = props;
  const editorRef = useRef<Editor | null>(null);
  /** The bar shows what is on where the caret is, so it is drawn again whenever that may have changed. */
  const [made, setMade] = useState<{ editor: Editor } | null>(null);
  const app = useApp();
  const [tapped, setTapped] = useState<{ href: string; at: number } | null>(null), [editLink, setEditLink] = useState(0);
  const loaded = useRef(props.revision);

  useEffect(() => {
    if (!host.current) return;
    const editor = new Editor({
      element: host.current,
      extensions: extensions(live, editorRef),
      content: cleanNoteMarkdown(live.current.text),
      contentType: "markdown",
      editable: live.current.writing,
      editorProps: { scrollThreshold: { top: 70, bottom: 12, left: 0, right: 0 }, scrollMargin: { top: 84, bottom: 24, left: 0, right: 0 }, attributes: { class: "note-reading note-rich", role: "textbox", "aria-multiline": "true", "aria-label": live.current.label, spellcheck: "true", autocapitalize: "sentences" } },
      onUpdate: ({ editor: changed, transaction }) => { if (transaction.docChanged) live.current.onChange(noteMarkdown(changed)); },
      onTransaction: ({ editor: changed }) => setMade({ editor: changed }),
    });
    editorRef.current = editor;
    setMade({ editor });
    const { begin } = live.current;
    // During the tap itself: only then does the keyboard of an iPhone come up.
    if (begin !== undefined) editor.commands.focus((begin && editor.view.posAtCoords({ left: begin.x, top: begin.y })?.pos) ?? writingEnd(editor.state.doc), { scrollIntoView: false });
    return () => { editorRef.current = null; editor.destroy(); };
  }, []);

  // After the editor above was made: there is something to scroll.
  useEffect(() => { if (props.place && scroller.current) return holdPlace(scroller.current, props.place); }, [props.place]);

  // The file was read again (a sync changed it): the editor shows what the file holds, without that counting as typing.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || loaded.current === props.revision) return;
    loaded.current = props.revision;
    if (noteMarkdown(editor) !== cleanNoteMarkdown(props.text)) editor.commands.setContent(cleanNoteMarkdown(props.text), { contentType: "markdown", emitUpdate: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.revision]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || editor.isEditable === props.writing) return;
    editor.setEditable(props.writing);
    editor.view.dom.setAttribute("aria-readonly", String(!props.writing));
    if (props.writing) editor.commands.focus(writingEnd(editor.state.doc)); else editor.commands.blur();
  }, [props.writing]);

  // A link is never followed by the page itself: the app is told, and decides.
  const onClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target instanceof Element ? event.target : null, link = target?.closest("a"), editor = editorRef.current;
    if (link) {
      // A tapped link asks what to do with it, also while the note is being written.
      event.preventDefault();
      const href = link.getAttribute("href") ?? "";
      if (!props.writing || !editor || !openable(href) || link.closest(".comet-mindmap")) { props.onLink(href); return; }
      const inside = editor.view.posAtDOM(link, 0) + 1;
      editor.commands.setTextSelection(inside);
      editor.view.dom.blur();
      setTapped({ href, at: inside });
      return;
    }
    if (props.writing || !editor || target?.closest("label, input, img, .note-media, .comet-mindmap") || !(window.getSelection()?.isCollapsed ?? true)) return;
    // The keyboard of an iPhone only comes up when the note takes the caret during the tap itself.
    const at = editor.view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? bodyEnd(editor.state.doc);
    editor.setEditable(true);
    editor.view.dom.setAttribute("aria-readonly", "false");
    // First the focus, then the caret: in one step, the focus moved the caret itself and the step was refused.
    editor.view.focus();
    editor.commands.setTextSelection(at);
    props.onWriting(true);
  };

  return (
    <>
      <div className="scroll note-scroll" ref={scroller}>
        {props.head}
        <div className={props.writing ? "note-host is-writing" : "note-host"} ref={host} onClick={onClick} />
      </div>
      {tapped ? <LinkSheet address={tapped.href} onClose={() => setTapped(null)} copy={(address) => void navigator.clipboard?.writeText(address).then(() => app.say("Address copied."), () => app.say("Couldn't copy it."))}
        edit={() => { editorRef.current?.chain().focus().setTextSelection(tapped.at).run(); setEditLink((turn) => turn + 1); }} /> : null}
      {props.writing && made && !made.editor.isDestroyed ? (props.bar ? createPortal(<WritingBar editor={made.editor} editLink={editLink} onDone={() => props.onWriting(false)} />, props.bar) : <WritingBar editor={made.editor} path={props.path} editLink={editLink} onDone={() => props.onWriting(false)} />) : null}
    </>
  );
}

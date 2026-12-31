import Image from "@tiptap/extension-image";
import { Extension, type Editor, type NodeViewRendererProps } from "@tiptap/core";
import { convertFileSrc } from "@tauri-apps/api/core";
import { Fragment, Slice, type Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, TextSelection, type EditorState } from "@tiptap/pm/state";
import { dropPoint } from "@tiptap/pm/transform";
import { createRoot } from "react-dom/client";
import { documentKind, mediaKind, noteFilePlace, readMedia, shownKind, writeMedia, type DocumentKind, type NoteMedia, type NoteMediaKind } from "../../../shared/ts/noteMedia";
import { isolateLines } from "../../../shared/ts/noteLines";
import type { MediaMenuItem } from "../../../shared/ts/triggerMenus";
import { NoteMediaBlock } from "../NoteMediaBlock";
import { pathToFileUrl, systemPath } from "./systemPaths";
import { noteRelativeHref } from "./triggerItems";
import { sampleVault } from "./sampleVault";
import { displayEntryName, fileName, isMarkdown, joinPath, normalizePath, noteTitle, parentPath, resolveVaultAsset, type Entry } from "./vault";
import { desktopAvailable, isSamplePath } from "./vaultBridge";

/** What the app does for the files of a note. An editor without it shows them, and adds none. */
export interface NoteFiles {
  /** Copy files into the workspace: into this folder, or to where the files of notes are kept. Gives the paths they got. */
  save: (files: File[], folder?: string) => Promise<string[]>;
  /** Let someone choose files of one kind; those from elsewhere are copied to where the files of notes are kept. */
  pick: (kind: NoteMediaKind) => Promise<string[]>;
  /** Files are held over the note, or were let go in it: no folder is the target. */
  hover: () => void;
  open: (path: string) => void;
}

interface Where { vault: string; note: string; entries?: Entry[] }

/**
 * The file an address in a note leads to. When nothing is there any more, a
 * file of the same name elsewhere in the workspace is taken, if there is only
 * one: the note or the file was moved.
 */
export function noteAsset({ vault, note, entries = [] }: Where, href: string): string | null {
  const whole = resolveVaultAsset(vault, note, href);
  const path = href.includes("#") && !entries.some((entry) => entry.path === whole) ? resolveVaultAsset(vault, note, href.replace(/#.*$/, "")) : whole;
  if (!path || noteFilePlace(path) || entries.some((entry) => normalizePath(entry.path) === normalizePath(path))) return path;
  const name = fileName(path).toLowerCase(), same = entries.filter((entry) => entry.kind === "file" && entry.name.toLowerCase() === name);
  return same.length === 1 ? same[0].path : path;
}

/** The address of a workspace file for a link or a picture. A bracket in a name would end the address early. */
const hrefTo = (note: string, path: string) => noteRelativeHref(note, path).replace(/\(/g, "%28").replace(/\)/g, "%29");
const labelOf = (path: string) => noteTitle(displayEntryName(fileName(path)));

/**
 * Where a path someone pasted leads: a file or folder of the workspace, by its
 * full path or its Comet path (from the top of the workspace), or a full path
 * with spaces elsewhere on this computer. Null for anything else.
 */
export function linkForPath({ vault, note, entries = [] }: Where, pasted: string): { href: string; label: string } | null {
  const text = pasted.trim().replace(/^(["'])(.*)\1$/, "$2");
  if (!text || text.length > 2048 || text.includes("\n")) return null;
  const full = systemPath(text), wanted = normalizePath(full ?? joinPath(vault, text)).toLowerCase();
  const entry = entries.find((item) => normalizePath(item.path).toLowerCase() === wanted);
  // One word that happens to be the name of a folder is a word.
  if (entry && (entry.kind === "file" || full || /[\\/]/.test(text))) return { href: hrefTo(note || joinPath(vault, "note.md"), entry.path), label: labelOf(entry.path) };
  return full && /\s/.test(full) ? { href: pathToFileUrl(full).replace(/\(/g, "%28").replace(/\)/g, "%29"), label: full } : null;
}

/** The pictures shown since Comet was opened, by path: one whose file is deleted can still be shown, and put back. */
const shown = new Map<string, Blob>();
/** The most that is kept, of all of them together: they stay in memory. */
const KEPT_BYTES = 48 * 1024 * 1024;
async function remember(path: string, url: string): Promise<void> {
  if (shown.has(path)) return;
  try {
    const picture = await (await fetch(url)).blob();
    if (!picture.size || picture.size > KEPT_BYTES) return;
    shown.set(path, picture);
    let bytes = 0;
    for (const [kept, { size }] of [...shown].reverse()) if ((bytes += size) > KEPT_BYTES) shown.delete(kept);
  } catch { /* It is on screen; only putting it back later is lost. */ }
}

const urlOf = (vault: string, path: string): string => {
  if (!isSamplePath(vault)) return desktopAvailable ? convertFileSrc(path) : "";
  try { return sampleVault.read(path); } catch { return ""; }
};

/** The parts of a block that take presses for themselves. */
const CONTROLS = "button, input, select, [role=button], .note-media-resize, .note-media-content";

class NoteMediaView {
  dom = document.createElement("div");
  private body = document.createElement("div");
  private root: ReturnType<typeof createRoot> | null = null;
  private image: HTMLImageElement | null = null;
  private message: HTMLElement | null = null;
  private blobUrl = "";
  private media: NoteMedia;
  private kind: NoteMediaKind | DocumentKind;
  private node: ProseMirrorNode;

  constructor(private props: NodeViewRendererProps, private where: () => Where, private files?: () => NoteFiles | undefined) {
    this.node = props.node;
    this.media = this.read(props.node);
    this.kind = this.kindOf(this.media);
    this.dom.className = `note-media is-${this.kind}`;
    this.dom.contentEditable = "false";
    this.body.className = "note-media-body";
    this.dom.append(this.body);
    this.dom.addEventListener("pointerdown", this.hold, true);
    if (this.kind === "image") {
      this.image = document.createElement("img");
      this.image.draggable = false;
      this.image.addEventListener("load", () => {
        const path = this.path();
        if (path && !this.blobUrl) void remember(path, this.image!.src);
      });
      this.image.addEventListener("error", () => this.missing());
      this.body.append(this.image);
    } else this.root = createRoot(this.body);
    if (this.kind !== "audio") this.dom.append(this.handle());
    this.show();
  }

  private read = (node: ProseMirrorNode) => readMedia(String(node.attrs.src || ""), String(node.attrs.alt || ""));
  private kindOf = (media: NoteMedia) => media.file.startsWith("data:") ? "image" : shownKind(media.file) ?? "image";
  private path = () => /^[a-z][a-z0-9+.-]+:/i.test(this.media.file) ? null : noteAsset(this.where(), String(this.node.attrs.src || ""));

  private show() {
    const { media } = this, path = this.path(), url = path ? urlOf(this.where().vault, path) : "";
    this.dom.style.width = media.width && !media.folded ? `min(100%, ${media.width}px)` : "";
    this.dom.classList.toggle("is-sized", Boolean(media.width));
    if (this.image) {
      this.image.alt = media.label;
      this.image.title = String(this.node.attrs.title || "");
      const source = /^data:image\/(?:png|jpe?g|gif|webp);base64,/i.test(media.file) ? media.file : url;
      if (source === this.image.getAttribute("data-source")) return;
      this.image.setAttribute("data-source", source.slice(0, 2048));
      this.clearMessage();
      if (source) this.image.src = source;
      else { this.image.removeAttribute("src"); if (path) this.missing(); }
      return;
    }
    const files = this.files?.();
    this.root!.render(<NoteMediaBlock kind={this.kind as Exclude<NoteMediaKind | DocumentKind, "image">} media={media} url={url} path={path ?? ""} vault={this.where().vault} name={path ? (documentKind(path) ? labelOf(path) : fileName(path)) : media.label}
      editable={this.props.editor.isEditable} onChange={(change) => this.change(change)} onOpen={files && path ? (to = path) => files.open(to) : undefined} />);
  }

  private clearMessage() {
    this.message?.remove(); this.message = null;
    if (this.blobUrl) { URL.revokeObjectURL(this.blobUrl); this.blobUrl = ""; }
    this.image!.hidden = false;
  }

  /** The file is not there. The picture is shown from memory if it was seen before, and can be written back. */
  private missing() {
    const path = this.path();
    if (!this.image || !path || this.blobUrl) return;
    const picture = shown.get(path), files = this.files?.();
    this.clearMessage();
    const message = document.createElement("div");
    message.className = "note-media-missing";
    message.append(Object.assign(document.createElement("span"), { textContent: picture ? "The file of this picture was deleted" : `${fileName(path)} is not in this workspace any more` }));
    if (picture) {
      this.blobUrl = URL.createObjectURL(picture);
      this.image.src = this.blobUrl;
      if (files && this.props.editor.isEditable) {
        const button = Object.assign(document.createElement("button"), { type: "button", textContent: "Put it back" });
        button.addEventListener("click", () => {
          button.disabled = true;
          void files.save([new File([picture], fileName(path), { type: picture.type })], parentPath(path)).then((saved) => {
            if (!saved.length) { button.disabled = false; return; }
            this.clearMessage();
            if (normalizePath(saved[0]) !== normalizePath(path)) { this.change({ file: hrefTo(this.where().note, saved[0]) }); return; }
            this.image!.src = urlOf(this.where().vault, saved[0]);
          });
        });
        message.append(button);
      }
    } else this.image.hidden = true;
    this.message = message;
    this.dom.append(message);
  }

  private change(change: Partial<NoteMedia>) {
    const { editor, getPos } = this.props, at = getPos();
    if (!editor.isEditable || at === undefined) return;
    editor.view.dispatch(editor.state.tr.setNodeMarkup(at, undefined, { ...this.node.attrs, ...writeMedia({ ...this.media, ...change }) }));
  }

  /** The grip on the right edge: drag it, use the arrows, or press it twice for the size of its own. */
  private handle(): HTMLElement {
    const handle = document.createElement("div");
    handle.className = "note-media-resize";
    handle.tabIndex = 0;
    handle.title = "Drag to resize. Double-click for the original size";
    handle.setAttribute("role", "separator");
    handle.setAttribute("aria-orientation", "vertical");
    handle.setAttribute("aria-label", "Resize");
    const room = () => this.dom.parentElement?.clientWidth || 720;
    const fit = (width: number) => Math.round(Math.max(this.kind === "image" ? 40 : 240, Math.min(room(), width)));
    handle.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || !this.props.editor.isEditable) return;
      event.preventDefault(); event.stopPropagation();
      const box = this.dom.getBoundingClientRect(), scale = box.width / this.dom.offsetWidth || 1, from = event.clientX;
      let width = 0;
      try { handle.setPointerCapture(event.pointerId); } catch { /* the pointer is followed without it */ }
      this.dom.classList.add("is-resizing");
      const move = (next: PointerEvent) => {
        width = fit((box.width + next.clientX - from) / scale);
        this.dom.style.width = `${width}px`;
        this.dom.classList.add("is-sized");
      };
      const end = () => {
        handle.removeEventListener("pointermove", move); handle.removeEventListener("pointerup", end); handle.removeEventListener("pointercancel", end);
        this.dom.classList.remove("is-resizing");
        if (width) this.change({ width });
      };
      handle.addEventListener("pointermove", move); handle.addEventListener("pointerup", end); handle.addEventListener("pointercancel", end);
    });
    handle.addEventListener("dblclick", () => this.change({ width: null }));
    handle.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      this.change({ width: fit(this.dom.offsetWidth + (event.key === "ArrowLeft" ? -20 : 20)) });
    });
    return handle;
  }

  update(next: ProseMirrorNode): boolean {
    if (next.type !== this.node.type) return false;
    const media = this.read(next);
    if (this.kindOf(media) !== this.kind) return false;
    this.node = next; this.media = media;
    this.show();
    return true;
  }
  /** A slider in something that can be dragged takes the whole block along. The block is dragged by its bar and its grip, never by what is inside it. */
  private hold = (event: PointerEvent) => { this.dom.draggable = !(event.target as Element).closest(CONTROLS); };

  /** The players and buttons keep their own presses; the picture itself and the bar of a block select and drag as any block does. */
  stopEvent(event: Event): boolean {
    const target = event.target as Element | null;
    if (/^drag|^drop/.test(event.type)) return false;
    return Boolean(target?.closest?.(CONTROLS));
  }
  ignoreMutation() { return true; }
  destroy() {
    if (this.blobUrl) URL.revokeObjectURL(this.blobUrl);
    const root = this.root;
    if (root) setTimeout(() => root.unmount(), 0);
  }
}

/** The blocks for files of the workspace: shown in the note when Comet can, linked to when it can't. */
function blocksFor(state: EditorState, note: string, paths: string[]): ProseMirrorNode[] {
  const { image, paragraph } = state.schema.nodes, { link } = state.schema.marks;
  return paths.map((path) => {
    const href = hrefTo(note, path), label = labelOf(path);
    return mediaKind(path) ? image.create({ src: href, alt: label.replace(/\.[^.]+$/, "").replace(/[[\]\\|]/g, " ").trim() })
      : paragraph.create(null, state.schema.text(label, link ? [link.create({ href })] : []));
  });
}

/** Put files in the note: at `at`, or where the caret is. An empty line there gives up its place. */
export function insertFiles(editor: Editor, note: string, paths: string[], at?: number): void {
  if (!paths.length || editor.isDestroyed) return;
  const { state } = editor, blocks = Fragment.from(blocksFor(state, note, paths)), tr = state.tr;
  // From the `/` menu it is the caret's own line that gives up its place, not the text around it.
  const line = at === undefined && state.selection.empty && state.selection.$from.depth === 1 ? isolateLines(tr, state.selection.from, state.selection.from).from : null;
  const $at = tr.doc.resolve(line ?? Math.max(0, Math.min(at ?? state.selection.to, state.doc.content.size)));
  let from: number, to: number;
  if ($at.depth === 1 && $at.parent.isTextblock && !$at.parent.content.size) { from = $at.before(); to = $at.after(); }
  else {
    const near = at === undefined && $at.depth ? $at.after() : $at.pos;
    from = to = dropPoint(tr.doc, near, new Slice(blocks, 0, 0)) ?? tr.doc.content.size;
  }
  tr.replaceWith(from, to, blocks);
  const end = from + blocks.size;
  if (end >= tr.doc.content.size) tr.insert(end, state.schema.nodes.paragraph.create());
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(end + 1, tr.doc.content.size)))).setMeta("preventAutolink", true);
  editor.view.dispatch(tr.scrollIntoView());
  editor.view.focus();
}

/** The `/` menu's own list of what can be put in from a file. */
export const mediaMenuItems = (editor: Editor, note: () => string, files: NoteFiles): MediaMenuItem[] => ([
  ["image", "image", "Image", "A picture from this computer", "image picture photo img media"],
  ["video", "video", "Video", "A film with its player", "video film movie clip mp4 media"],
  ["audio", "audio", "Music", "A song or a recording with its player", "music audio sound song recording mp3 media"],
  ["pdf", "pdf", "PDF", "A document to read in the note, or some of its pages", "pdf document pages paper reader media"],
] as const).map(([id, kind, label, hint, keywords]) => ({
  id, label, hint, keywords, group: "Media",
  run: () => {
    const into = note();
    void files.pick(kind).then((paths) => { if (note() === into) insertFiles(editor, into, paths); });
  },
}));

/** Files and paths dropped or pasted into a note. */
const mediaIntake = (where: () => Where, files?: () => NoteFiles | undefined) =>
  Extension.create({
    name: "cometMediaIntake",
    // Before the link extension: a pasted path is a link to that file, not an address to be guessed at.
    // The picture itself keeps its usual place: the first block of a schema is what an empty line is made of.
    priority: 1010,
    addProseMirrorPlugins() {
      const { editor } = this;
      const saveInto = (list: File[], at?: number) => {
        const host = files?.();
        if (!host || !list.length) return false;
        const { note } = where();
        // What is written meanwhile moves the place the files were dropped at.
        let place = at;
        const follow = ({ transaction }: { transaction: { mapping: { map: (pos: number) => number } } }) => { if (place !== undefined) place = transaction.mapping.map(place); };
        editor.on("transaction", follow);
        // What the note shows is part of it. What it only links to is a file of its own, beside it.
        const shown = list.filter((file) => mediaKind(file.name)), linked = list.filter((file) => !mediaKind(file.name));
        void (async () => [...shown.length ? await host.save(shown) : [], ...linked.length ? await host.save(linked, parentPath(note)) : []])().then((paths) => { if (where().note === note) insertFiles(editor, note, paths, place); }).finally(() => editor.off("transaction", follow));
        return true;
      };
      return [new Plugin({
        props: {
          handleDOMEvents: {
            // The page around the note takes files for the folder that is open. In the note they are for the note.
            dragover: (view, event) => { if (view.editable && files?.()) { event.preventDefault(); event.stopPropagation(); files()!.hover(); } return false; },
            drop: (view, event) => { if (view.editable && files?.()) { event.stopPropagation(); files()!.hover(); } return false; },
          },
          handleDrop: (view, event) => {
            const data = event.dataTransfer;
            if (view.dragging || !data || !files?.()) return false;
            const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
            const own = data.getData("application/x-comet-entry");
            if (own) {
              const { vault, note } = where();
              try {
                const dragged = JSON.parse(own) as { vault: string; path: string; paths?: string[] };
                if (dragged.vault === vault) insertFiles(editor, note, (dragged.paths?.length ? dragged.paths : [dragged.path]).filter((path) => normalizePath(path) !== normalizePath(note)), at);
              } catch { /* not something Comet dragged */ }
              return true;
            }
            return saveInto([...data.files], at);
          },
          handlePaste: (view, event) => {
            const data = event.clipboardData;
            if (!data) return false;
            const text = data.getData("text/plain");
            if (data.files.length && !text.trim() && saveInto([...data.files])) return true;
            if (view.state.selection.$from.parent.type.spec.code) return false;
            const link = files?.() ? linkForPath(where(), text) : null, mark = view.state.schema.marks.link;
            if (!link || !mark) return false;
            const { from, to, empty } = view.state.selection, tr = view.state.tr;
            if (empty) tr.replaceSelectionWith(view.state.schema.text(link.label, [mark.create({ href: link.href })]), false).removeStoredMark(mark);
            else tr.addMark(from, to, mark.create({ href: link.href }));
            view.dispatch(tr.setMeta("preventAutolink", true).scrollIntoView());
            return true;
          },
        },
      })];
    },
  });

/**
 * Pictures, PDFs, video and music in a note. Markdown keeps their relative
 * paths portable; only what is drawn on screen is turned into an address the
 * app can load, and only when the path stays inside the workspace. An editor
 * without this drops every picture from the note it saves.
 */
export const noteMedia = (where: () => Where, files?: () => NoteFiles | undefined) =>
  Image.extend({
    addNodeView() {
      return (props) => new NoteMediaView(props, where, files);
    },
    addExtensions: () => [mediaIntake(where, files)],
  }).configure({ allowBase64: true });

/** Whether a link leads to something Comet opens itself. */
export const opensInComet = (path: string, entries: Entry[]) => isMarkdown(path) || Boolean(noteFilePlace(path)) || entries.some((entry) => entry.path === path);

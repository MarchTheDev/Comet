/**
 * The mind map block: an outline drawn as a map (`shared/ts/mindMap.ts` holds
 * the drawing; this file holds the block and its picture).
 *
 * It lives with the desktop app rather than in `shared/ts` because the
 * picture is built out of the page's own elements; the phone keeps the fence
 * as a code block, which is what the fence is.
 *
 * The words are the block's own text, so the map is written and corrected in
 * place — the outline under the picture is the same text the picture is drawn
 * from, and `+ Branch` / `+ Child` are presses that type for you. It is saved
 * as ` ```mindmap ` fence, which every other Markdown reader keeps as code.
 */
import { Node, type Editor } from "@tiptap/core";
import type { CommandProps, MarkdownParseHelpers, MarkdownRendererHelpers, NodeViewRendererProps } from "@tiptap/core";
import type { JSONContent } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { addOutlineLine, layoutMindMap, mindMapWords, parseOutline, MIND_MAP_LANGUAGE, MIND_MAP_START, type MindMapBranch } from "../../../shared/ts/mindMap";

const SVG_NS = "http://www.w3.org/2000/svg";

/** The text of a mind map block, whichever way the editor hands it over. */
function wordsOf(node: { textContent: string }): string {
  return node.textContent ?? "";
}

/** Put a whole new set of words into the block the caret is in. */
function writeWords(editor: Editor, pos: number, words: string, caret: number): void {
  const { state } = editor.view;
  const node = state.doc.nodeAt(pos);
  if (!node || node.type.name !== "mindMap") return;
  const tr = state.tr.replaceWith(pos, pos + node.nodeSize, node.type.create(node.attrs, words ? state.schema.text(words) : null));
  const target = Math.max(pos + 1, Math.min(pos + 1 + words.length, pos + 1 + caret));
  tr.setSelection(TextSelection.create(tr.doc, target));
  editor.view.dispatch(tr.scrollIntoView());
  editor.view.focus();
}

/** The mind map's picture, drawn from the block's words, with the outline
 * under it where the words are actually kept. */
class MindMapView {
  dom: HTMLElement;
  contentDOM: HTMLElement;
  private svg: SVGSVGElement;
  private cards: HTMLElement;
  private map: HTMLElement;
  private outline: HTMLElement;
  private pos: number;
  /** Where each card's words start in the outline, by the card's own name:
   * pressing a card puts the caret on its line, so the map is edited where it
   * is read instead of at the end of the block. */
  private lineAt = new Map<string, number>();
  /** The outline is the map's source, so it is a press away and not a third
   * of the block by default. */
  private wordsOpen = false;

  constructor(node: { textContent: string }, editor: Editor, getPos: () => number | undefined) {
    this.pos = getPos() ?? 0;
    this.dom = document.createElement("div");
    this.dom.className = "comet-mindmap";
    this.dom.setAttribute("data-mindmap", "");

    const head = document.createElement("div");
    head.className = "comet-mindmap-head";
    const title = document.createElement("span");
    title.className = "comet-mindmap-title";
    title.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 12h4"/><path d="M8 12c3 0 3-5 6-5h6"/><path d="M8 12c3 0 3 5 6 5h6"/><circle cx="3.4" cy="12" r="1.4" fill="currentColor" stroke="none"/></svg> Mind map`;
    head.appendChild(title);
    const add = (label: string, asChild: boolean) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "comet-mindmap-add";
      button.textContent = label;
      button.addEventListener("mousedown", (event) => event.preventDefault());
      button.addEventListener("click", () => {
        const caret = editor.state.selection.head;
        const words = wordsOf(node);
        const next = addOutlineLine(words, caret, "New branch", asChild);
        writeWords(editor, this.pos, next.text, next.caret);
      });
      return button;
    };
    head.append(add("+ Branch", false), add("+ Child", true));
    const words = document.createElement("button");
    words.type = "button";
    words.className = "comet-mindmap-add comet-mindmap-words";
    words.textContent = "Words";
    words.title = "Show or hide the outline the map is drawn from";
    words.setAttribute("aria-pressed", "false");
    words.addEventListener("mousedown", (event) => event.preventDefault());
    words.addEventListener("click", () => {
      this.wordsOpen = !this.wordsOpen;
      words.setAttribute("aria-pressed", String(this.wordsOpen));
      words.classList.toggle("is-on", this.wordsOpen);
      this.outline.hidden = !this.wordsOpen;
      if (this.wordsOpen) {
        const at = this.pos + 1 + Math.min(this.lineAt.get("0") ?? 0, wordsOf(node).length);
        const view = editor.view;
        view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, Math.min(at, view.state.doc.content.size))));
        view.focus();
      }
    });
    head.appendChild(words);
    this.dom.appendChild(head);

    this.map = document.createElement("div");
    this.map.className = "comet-mindmap-map";
    this.svg = document.createElementNS(SVG_NS, "svg");
    this.svg.setAttribute("class", "comet-mindmap-links");
    this.svg.setAttribute("aria-hidden", "true");
    this.cards = document.createElement("div");
    this.cards.className = "comet-mindmap-cards";
    this.map.append(this.svg, this.cards);
    this.dom.appendChild(this.map);

    // A press on a branch puts the caret on that branch's line and takes the
    // words of it, so a branch is renamed by typing over it — on the map, the
    // way AFFiNE's mind map is written.
    this.map.addEventListener("mousedown", (event) => {
      const target = event.target instanceof Element ? event.target.closest("[data-mindmap-card]") : null;
      if (!target) return;
      event.preventDefault();
      const id = (target as HTMLElement).dataset.mindmapCard ?? "0";
      const wordsText = wordsOf(node);
      const start = Math.min(this.lineAt.get(id) ?? 0, wordsText.length);
      const end = wordsText.indexOf("\n", start) === -1 ? wordsText.length : wordsText.indexOf("\n", start);
      const view = editor.view;
      const from = Math.min(this.pos + 1 + start, view.state.doc.content.size);
      const to = Math.min(this.pos + 1 + Math.max(start, end), view.state.doc.content.size);
      this.outline.hidden = false;
      this.wordsOpen = true;
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, Math.max(from, to))));
      view.focus();
    });

    this.outline = document.createElement("pre");
    this.outline.className = "comet-mindmap-outline";
    const code = document.createElement("code");
    this.outline.appendChild(code);
    this.dom.appendChild(this.outline);
    this.contentDOM = code;

    this.draw(wordsOf(node));
  }

  private draw(words: string): void {
    const root = parseOutline(words);
    const layout = layoutMindMap(root);
    this.map.style.width = `${layout.width}px`;
    this.map.style.height = `${layout.height}px`;
    this.svg.setAttribute("viewBox", `0 0 ${Math.max(1, layout.width)} ${Math.max(1, layout.height)}`);
    this.svg.setAttribute("width", String(Math.max(1, layout.width)));
    this.svg.setAttribute("height", String(Math.max(1, layout.height)));
    this.svg.replaceChildren(...layout.links.map((link) => {
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("d", link.path);
      return path;
    }));
    // Every card in the order the outline writes them: the first line, then
    // its branches, depth first — the same walk the picture makes.
    this.lineAt.clear();
    let at = 0;
    const walk = (branch: MindMapBranch, id: string) => {
      this.lineAt.set(id, at);
      at += branch.text.length + 1;
      branch.children.forEach((child, index) => walk(child, `${id}.${index}`));
    };
    walk(root, "0");
    this.cards.replaceChildren(...layout.cards.map((card) => {
      const item = document.createElement("div");
      item.className = card.depth === 0 ? "comet-mindmap-card is-root" : "comet-mindmap-card";
      item.style.left = `${card.x}px`;
      item.style.top = `${card.y}px`;
      item.style.width = `${card.width}px`;
      item.textContent = card.text;
      item.dataset.depth = String(card.depth);
      item.dataset.mindmapCard = card.id;
      item.title = "Press to write this branch";
      return item;
    }));
    this.map.setAttribute("aria-label", `Mind map: ${mindMapWords(root)}`);
    // With nothing written there is nothing to hide: the empty map shows the
    // line to write the first branch in.
    this.outline.hidden = words.trim() ? !this.wordsOpen : false;
  }

  update(node: { textContent: string; type: unknown }) {
    if ((node.type as { name: string }).name !== "mindMap") return false;
    this.draw(wordsOf(node));
    return true;
  }

  /** A press in the outline is the editor's; a press on the picture is ours. */
  stopEvent(event: Event): boolean {
    return event.type === "mousedown" && this.map.contains(event.target as globalThis.Node);
  }
}

/**
 * The block itself. `mindMap` is a code block that knows its own name: the
 * fence keeps its language, so the words never leave the note's plain text.
 */
export const CometMindMap = Node.create({
  name: "mindMap",
  group: "block",
  content: "text*",
  code: true,
  defining: true,
  marks: "",
  // Above the code block (100), so a ` ```mindmap ` fence is read by this
  // node and every other fence is left to the code block — but below the
  // paragraph (900), because the first block kind in the schema is the one an
  // empty note is filled with, and an empty note is a paragraph, not a map.
  priority: 890,
  addAttributes() {
    return { language: { default: MIND_MAP_LANGUAGE } };
  },
  parseHTML() {
    return [{ tag: "pre[data-mindmap]" }];
  },
  renderHTML() {
    return ["pre", { "data-mindmap": "", class: "comet-mindmap-outline-only" }, ["code", 0]];
  },
  markdownTokenName: "code",
  parseMarkdown: (token: { lang?: string; text?: string }, helpers: MarkdownParseHelpers) => {
    if (token.lang !== MIND_MAP_LANGUAGE) return [];
    return [helpers.createNode("mindMap", {}, token.text ? [helpers.createTextNode(token.text)] : [])];
  },
  renderMarkdown: (node: JSONContent, helpers: MarkdownRendererHelpers) => {
    const body = node.content ? helpers.renderChildren(node.content) : "";
    return ["```" + MIND_MAP_LANGUAGE, body, "```"].join("\n");
  },
  addCommands() {
    return {
      // The block goes in as the block it is — the same words the fence would
      // hold — with a paragraph after it so the caret has somewhere to go.
      insertMindMap: () => ({ chain }: CommandProps) =>
        chain()
          .insertContent([
            { type: "mindMap", attrs: { language: MIND_MAP_LANGUAGE }, content: [{ type: "text", text: MIND_MAP_START }] },
            { type: "paragraph" },
          ])
          .run(),
    };
  },
  addNodeView() {
    return (props: NodeViewRendererProps) =>
      new MindMapView(props.node as { textContent: string }, props.editor, () => (typeof props.getPos === "function" ? props.getPos() : undefined) as number | undefined) as unknown as never;
  },
});

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    mindMap: {
      /** Put a mind map where the caret is, with its first branches written. */
      insertMindMap: () => ReturnType;
    };
  }
}

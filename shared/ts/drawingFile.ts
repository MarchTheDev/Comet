/**
 * The files that are one drawing and nothing else: a mind map (`.mindmap`) and
 * a flowchart (`.flowchart`). Each holds the fence a note would, so the page of
 * such a file is an editor with that single block in it, in both apps.
 */
import { Node, type JSONContent } from "@tiptap/core";
import { flowchartFence, parseFlowchart, readFlowchartFile } from "./flowchart";
import { CometFlowchart } from "./flowchartView";
import { mindMapFence, readMindMapFile } from "./mindMap";
import { CometMindMap } from "./mindMapView";

export type DrawingKind = "mindmap" | "flowchart";

export const DRAWINGS = {
  mindmap: {
    name: "Mind map",
    node: "mindMap",
    // A file of its own has the room to spread to both sides; in a note or on a card it grows to the right.
    block: (touch: boolean, inNote = false) => CometMindMap.configure({ usual: inNote ? "right" : "both", touch }),
    read: (text: string) => { const { options, outline } = readMindMapFile(text); return { options, words: outline }; },
    fence: mindMapFence,
  },
  flowchart: {
    name: "Flowchart",
    node: "flowchart",
    block: (touch: boolean, _inNote = false) => CometFlowchart.configure({ touch }),
    read: (text: string) => { const file = readFlowchartFile(text); return { options: file?.options ?? "", words: file?.body ?? text }; },
    fence: flowchartFence,
  },
};

/** The kind of document an editor of such a file has: that block, once. */
export const drawingDocument = (kind: DrawingKind) => Node.create({ name: "doc", topNode: true, content: DRAWINGS[kind].node });

export function drawingContent(kind: DrawingKind, text: string): JSONContent {
  const { options, words } = DRAWINGS[kind].read(text);
  return { type: "doc", content: [{ type: DRAWINGS[kind].node, attrs: { options }, ...(words ? { content: [{ type: "text", text: words }] } : {}) }] };
}

/** The mind map or flowchart a text is, when it is one and nothing else: a card of the edgeless whose drawing lies on the surface itself. */
export function drawingIn(text: string): DrawingKind | null {
  const fence = /^\s*```(mindmap|mermaid)\b[^\n]*\n((?:(?!```)[^\n]*\n)*)```\s*$/.exec(text);
  return !fence ? null : fence[1] === "mindmap" ? "mindmap" : parseFlowchart(fence[2]) ? "flowchart" : null;
}
/** How large such a drawing is shown is kept with it, in the first line of its fence. */
export const mapScale = (text: string) => Number(/^\s*```(?:mindmap|mermaid)\b[^\n]*?\sscale=([\d.]+)/.exec(text)?.[1]) || 1;
export const withMapScale = (text: string, scale: number) =>
  text.replace(/^(\s*```(?:mindmap|mermaid)\b)([^\n]*)/, (_, name: string, rest: string) => `${name}${rest.replace(/\s+scale=[\d.]+/g, "").trimEnd()}${scale === 1 ? "" : ` scale=${Math.round(scale * 1000) / 1000}`}`);

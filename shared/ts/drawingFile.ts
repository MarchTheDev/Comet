/**
 * The files that are one drawing and nothing else: a mind map (`.mindmap`) and
 * a flowchart (`.flowchart`). Each holds the fence a note would, so the page of
 * such a file is an editor with that single block in it, in both apps.
 */
import { Node, type JSONContent } from "@tiptap/core";
import { flowchartFence, readFlowchartFile } from "./flowchart";
import { CometFlowchart } from "./flowchartView";
import { mindMapFence, readMindMapFile } from "./mindMap";
import { CometMindMap } from "./mindMapView";

export type DrawingKind = "mindmap" | "flowchart";

export const DRAWINGS = {
  mindmap: {
    name: "Mind map",
    node: "mindMap",
    // A file of its own has the room to spread to both sides.
    block: (touch: boolean) => CometMindMap.configure({ usual: "both", touch }),
    read: (text: string) => { const { options, outline } = readMindMapFile(text); return { options, words: outline }; },
    fence: mindMapFence,
  },
  flowchart: {
    name: "Flowchart",
    node: "flowchart",
    block: (touch: boolean) => CometFlowchart.configure({ touch }),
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

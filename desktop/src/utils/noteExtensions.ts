// How a note is typed and how it is written as Markdown: the blocks, lists, tasks and links of the editor.
// The code is shared with Comet Mobile, so a note reads and saves the same on both; it lives in shared/ts.
export * from "../../../shared/ts/noteExtensions";

// A mind map is a note block whose picture is drawn with the page's own
// elements, so it lives here rather than in the shared editor.
export { CometFlowchart } from "../../../shared/ts/flowchartView";
export { CometMindMap } from "./mindMapExtension";

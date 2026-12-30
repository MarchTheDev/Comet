/** What any page is called, and its drawing. */
import type { ReactNode } from "react";
import { Icon, More as Art } from "./icons";
import type { Route } from "./nav";
import { fileKind, shownTitle } from "./paths";

const TOOL_NAMES = { calculator: "Calculator", dates: "Dates", percent: "Percent & tax", units: "Unit converter", currency: "Currency exchange", subscriptions: "Subscriptions" };
export function routeTitle(route: Route): string {
  switch (route.kind) {
    case "file": return shownTitle(route.path);
    case "tool": return TOOL_NAMES[route.tool];
    case "callout": return "Callout type";
    case "articles": return route.feed === "saved" ? "Saved" : "Feeds";
    case "article": return "Article";
    default: return route.kind.charAt(0).toUpperCase() + route.kind.slice(1);
  }
}
/** The drawing of a kind of file. */
export function fileIcon(path: string, folder = false): ReactNode {
  if (folder) return <span className="kind kind-folder">{Icon.folder()}</span>;
  const kind = fileKind(path);
  const drawing = kind === "todo" ? Art.todo() : kind === "whiteboard" ? Icon.board() : kind === "image" ? Icon.image() : kind === "spreadsheet" ? Art.table() : kind === "pdf" ? Art.pdf() : kind === "video" ? Art.film() : kind === "audio" ? Art.music() : kind === "mindmap" ? Art.tree() : kind === "flowchart" ? Art.flow() : kind === "other" ? Icon.file() : Icon.note();
  return <span className={`kind kind-${kind}`}>{drawing}</span>;
}
export function routeIcon(route: Route): ReactNode {
  switch (route.kind) {
    case "file": return fileIcon(route.path);
    case "home": return Art.home();
    case "brain": return Art.brain();
    case "templates": return Art.template();
    case "calendar": return Art.calendar();
    case "tools": case "tool": return Art.tools();
    case "sync": return Icon.sync();
    case "settings": return Icon.settings();
    case "callouts": case "callout": return Art.callout();
    case "workspaces": return Icon.workspace();
    default: return Art.feeds();
  }
}

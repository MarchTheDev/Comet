/** What is open at once, as cards to choose from, and what any page is called. */
import { useEffect, useState, type ReactNode } from "react";
import { useApp } from "./App";
import { forReading } from "./NoteView";
import { Icon, More as Art } from "./icons";
import type { Route } from "./nav";
import { fileKind, kindLabel, shownTitle } from "./paths";
import { Sheet } from "./ui";

const TOOL_NAMES = { calculator: "Calculator", dates: "Dates", percent: "Percent & tax", units: "Unit converter", subscriptions: "Subscriptions" };
export function routeTitle(route: Route): string {
  switch (route.kind) {
    case "file": return shownTitle(route.path);
    case "tool": return TOOL_NAMES[route.tool];
    case "articles": case "article": return "Feeds";
    default: return route.kind.charAt(0).toUpperCase() + route.kind.slice(1);
  }
}
/** The drawing of a kind of file. */
export function fileIcon(path: string): ReactNode {
  const kind = fileKind(path);
  return kind === "todo" ? Art.todo() : kind === "whiteboard" ? Icon.board() : kind === "image" ? Icon.image() : kind === "spreadsheet" ? Art.table() : kind === "other" ? Icon.file() : Icon.note();
}
export function routeIcon(route: Route): ReactNode {
  switch (route.kind) {
    case "file": return fileIcon(route.path);
    case "home": return Art.home();
    case "brain": return Art.brain();
    case "calendar": return Art.calendar();
    case "tools": case "tool": return Art.tools();
    case "sync": return Icon.sync();
    case "settings": return Icon.settings();
    case "workspaces": return Icon.workspace();
    default: return Art.feeds();
  }
}

function Glimpse({ route }: { route: Route }) {
  const { device } = useApp();
  const [text, setText] = useState("");
  const noted = route.kind === "file" && ["note", "text"].includes(fileKind(route.path)) ? route : null;
  useEffect(() => {
    if (!noted) return;
    let alive = true;
    device.read(noted.workspace, noted.path).then((found) => { if (alive && found) setText(forReading(found).replace(/^[#>\-*+\s[\]x]+/gm, "").replace(/[*_`~]/g, "").slice(0, 220)); }, () => undefined);
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device, noted?.workspace, noted?.path]);
  return <p>{text || (route.kind === "file" ? kindLabel(route.path) : "")}</p>;
}

export function TabsSheet({ close, onClose, onNew }: { close: (index: number) => void; onClose: () => void; onNew: () => void }) {
  const app = useApp();
  return (
    <Sheet title="Open pages" onClose={onClose}>
      <div className="tab-cards">
        {app.nav.tabs.map((tab, index) => (
          <div key={tab.id} className={index === app.nav.tab ? "tab-card is-on" : "tab-card"}>
            <button type="button" className="tab-card-main" aria-current={index === app.nav.tab ? "page" : undefined} onClick={() => { onClose(); app.open(tab.route); }}>
              <span className="tab-card-title">{routeIcon(tab.route)}<strong>{routeTitle(tab.route)}</strong></span>
              <Glimpse route={tab.route} />
            </button>
            <button type="button" className="strip-close" aria-label={`Close ${routeTitle(tab.route)}`} onClick={() => close(index)}>{Icon.close()}</button>
          </div>
        ))}
        <button type="button" className="tab-card is-new" onClick={onNew}>{Icon.plus()}Open another</button>
      </div>
    </Sheet>
  );
}

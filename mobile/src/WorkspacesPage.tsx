/** The workspaces on this device: which there are, making one, bringing one over, and removing one. */
import { useEffect, useState, type ReactNode } from "react";
import { shareLine } from "../../shared/ts/lanSync";
import { useApp } from "./App";
import { inDeviceWords, type Entry } from "./device";
import { Icon } from "./icons";
import { freeName, nameProblem } from "./paths";
import { iconOf, readOrganization } from "./organization";
import { ChoiceSheet, ConfirmSheet, Empty, Header, IconButton, NameSheet, Tile, hueOf } from "./ui";

function Row({ icon, title, meta, onOpen, onMore, selected }: { icon: ReactNode; title: string; meta?: string; onOpen: () => void; onMore?: () => void; selected?: boolean }) {
  return (
    <li className={selected ? "row is-selected" : "row"}>
      <button type="button" className="row-main" onClick={onOpen}>
        <span className="row-icon">{icon}</span>
        <span className="row-text">
          <span className="row-title">{title}</span>
          {meta ? <span className="row-meta">{meta}</span> : null}
        </span>
      </button>
      {onMore ? <button type="button" className="row-more" onClick={onMore} aria-label={`More for ${title}`}>{Icon.more()}</button> : null}
    </li>
  );
}

export function WorkspacesPage() {
  const app = useApp();
  const { device, status } = app;
  const [workspaces, setWorkspaces] = useState<Entry[] | null>(null);
  const [sheet, setSheet] = useState<{ kind: "new" } | { kind: "more" | "delete"; name: string } | null>(null);
  useEffect(() => { let alive = true; device.workspaces().then((found) => { if (alive) setWorkspaces(found); }, () => { if (alive) setWorkspaces([]); }); return () => { alive = false; }; }, [device, app.filesVersion]);
  const shareOf = (name: string) => status?.shares.find((share) => share.path.replace(/\\/g, "/").replace(/\/+$/, "") === `${device.home}/${name}`);
  const line = (name: string) => { const share = shareOf(name); return share && status ? inDeviceWords(shareLine(share, status, Date.now())).replace("Pair another computer", "Pair a computer") : "Only on this device"; };
  return (
    <>
      <Header title="Workspaces" large>
        <IconButton label="Sync" onClick={() => app.open({ kind: "sync" })}>{Icon.sync()}</IconButton>
      </Header>
      <div className="scroll">
        {workspaces === null ? null : workspaces.length === 0 ? (
          <Empty title="No workspaces yet" text="A workspace is a folder of notes and files. Make one here, or bring one over from Comet on your computer.">
            <button type="button" className="button is-main" onClick={() => setSheet({ kind: "new" })}>New workspace</button>
            <button type="button" className="button" onClick={() => app.open({ kind: "sync" })}>Get one from a computer</button>
          </Empty>
        ) : (
          <>
            <ul className="rows">
              {workspaces.map((workspace) => (
                <Row key={workspace.name} icon={<Tile hue={hueOf(workspace.name)}>{iconOf(readOrganization(workspace.name) ?? {}) || Icon.workspace()}</Tile>} title={workspace.name} meta={line(workspace.name)} selected={app.workspace === workspace.name}
                  onOpen={() => app.visit(workspace.name)} onMore={() => setSheet({ kind: "more", name: workspace.name })} />
              ))}
            </ul>
            <div className="below">
              <button type="button" className="button" onClick={() => setSheet({ kind: "new" })}>{Icon.plus()} New workspace</button>
              <button type="button" className="button" onClick={() => app.open({ kind: "sync" })}>{Icon.sync()} Get one from a computer</button>
            </div>
          </>
        )}
      </div>
      {sheet?.kind === "new" ? (
        <NameSheet title="New workspace" label="Name" action="Create" initial={freeName((workspaces ?? []).map((item) => item.name), "Notes")} check={nameProblem} onClose={() => setSheet(null)}
          submit={async (name) => { await device.createWorkspace(name); app.filesChanged(); app.visit(name); }} />
      ) : null}
      {sheet?.kind === "more" ? (
        <ChoiceSheet title={sheet.name} onClose={() => setSheet(null)} choices={[
          { label: "Sync settings", icon: Icon.sync(), run: () => app.open({ kind: "sync" }) },
          { label: "Remove from this device", icon: Icon.close(), danger: true, run: () => setSheet({ kind: "delete", name: sheet.name }) },
        ]} />
      ) : null}
      {sheet?.kind === "delete" ? (
        <ConfirmSheet title={`Remove "${sheet.name}"?`} action="Remove" danger onClose={() => setSheet(null)}
          text={shareOf(sheet.name) ? "It stops syncing and is removed from this device, with everything in it. Nothing is removed from your computers." : "It is only on this device. Everything in it is removed for good."}
          run={async () => { await device.removeWorkspace(sheet.name); app.removed(sheet.name, ""); app.refreshStatus(); }} />
      ) : null}
    </>
  );
}

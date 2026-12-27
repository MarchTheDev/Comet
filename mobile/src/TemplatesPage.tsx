/** The templates of a workspace: notes to begin others from. They are kept in its folder "Templates", and seen only here. */
import { useState } from "react";
import { useApp } from "./App";
import { create, fromTemplate } from "./create";
import { Icon, More as Art } from "./icons";
import { EntrySheet, NoWorkspace, useEntries } from "./marks";
import { TEMPLATES, fileKind, isTemplate, parentOf, titleOf, whenText } from "./paths";
import { ChoiceSheet, Empty, Header, IconButton, Tile } from "./ui";

export function useTemplates(workspace: string) {
  return useEntries(workspace, true)?.filter((entry) => !entry.dir && isTemplate(entry.path) && fileKind(entry.path) === "note") ?? null;
}
const make = (app: ReturnType<typeof useApp>) => void create(app, "note", TEMPLATES, "New template");

export function TemplatesPage() {
  const app = useApp();
  const { workspace } = app;
  const found = useTemplates(workspace);
  const [more, setMore] = useState<string | null>(null);
  return (
    <>
      <Header title="Templates" subtitle={workspace} large>{found?.length ? <IconButton label="New template" onClick={() => make(app)}>{Icon.plus()}</IconButton> : null}</Header>
      <div className="scroll">
        {!workspace ? <NoWorkspace what="Templates" /> : found === null ? null : found.length === 0 ? (
          <Empty title="No templates yet" text="A template is a note to begin others from, like the outline of a meeting. It is kept apart from your files, and it is the same on every device this workspace syncs with.">
            <button type="button" className="button is-main" onClick={() => make(app)}>New template</button>
          </Empty>
        ) : (
          <ul className="rows">
            {found.map((entry) => (
              <li key={entry.path} className="row">
                <button type="button" className="row-main" onClick={() => app.open({ kind: "file", workspace, path: entry.path })}>
                  <span className="row-icon"><Tile tone="violet">{Art.template()}</Tile></span>
                  <span className="row-text"><span className="row-title">{titleOf(entry.path)}</span><span className="row-meta">{[parentOf(entry.path).slice(TEMPLATES.length + 1), whenText(entry.modified, Date.now())].filter(Boolean).join(" · ")}</span></span>
                </button>
                <button type="button" className="row-more" onClick={() => setMore(entry.path)} aria-label={`More for ${titleOf(entry.path)}`}>{Icon.more()}</button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {more ? <EntrySheet workspace={workspace} entry={{ path: more, dir: false }} onClose={() => setMore(null)} extra={[{ label: "New note from this", icon: Icon.edit(), run: () => void fromTemplate(app, more) }]} /> : null}
    </>
  );
}

/** Which template a new note begins from. */
export function TemplateSheet({ into, onClose }: { into: string; onClose: () => void }) {
  const app = useApp(), found = useTemplates(app.workspace);
  if (!found) return null;
  return (
    <ChoiceSheet title="New from a template" onClose={onClose} choices={[
      ...found.map((entry) => ({ label: titleOf(entry.path), icon: Art.template(), run: () => void fromTemplate(app, entry.path, into) })),
      { label: "New template", icon: Icon.plus(), apart: true, run: () => make(app) },
    ]} />
  );
}

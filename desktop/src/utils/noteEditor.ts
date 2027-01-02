import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import { noteNamed, noteNameLinks, notesByName } from "../../../shared/ts/noteNames";
import { CometTriggerMenus } from "../../../shared/ts/triggerMenus";
import { FindInNote } from "./findInNote";
import { LinkEmbeds, openExternalWebUrl, SystemPaths, type SystemPathWorkspace } from "./linkEmbeds";
import { NOTE_KIT, cometLinkExtension, CometFlowchart, CometMindMap, noteBlockExtensions } from "./noteExtensions";
import { mediaMenuItems, noteMedia, type NoteFiles } from "./noteMedia";
import { richTextExtensions } from "./richText";
import { templateItems } from "./templates";
import { noteRelativeHref, workspaceMentionItems } from "./triggerItems";
import type { Entry } from "./vault";
import { VideoEmbeds } from "./videoEmbeds";
import type { WorkspaceMeta } from "./workspaceMeta";

/** What an editor asks about the note it holds, at the moment it needs to know. */
export interface NoteHost {
  note: () => string;
  vault: () => string;
  entries: () => Entry[];
  metadata: () => WorkspaceMeta;
  paths: () => SystemPathWorkspace | null;
  files?: NoteFiles;
}

/** Where `[[Name]]` leads from this note. The same answer as long as the files and the note are the same. */
function namesOf(host: NoteHost) {
  let held: { entries: Entry[]; note: string; find: (inside: string) => string | null } | null = null;
  return () => {
    const entries = host.entries(), note = host.note();
    if (held?.entries !== entries || held.note !== note) {
      const byName = notesByName(entries.filter((entry) => entry.kind === "file").map((entry) => entry.path));
      held = { entries, note, find: (inside) => { const path = noteNamed(inside, byName); return path && path !== note ? noteRelativeHref(note, path) : null; } };
    }
    return held.find;
  };
}

/** The whole note editor: the note in the main pane and the one beside it are written the same way. */
export const noteEditorExtensions = (host: NoteHost) => [
  StarterKit.configure(NOTE_KIT),
  cometLinkExtension,
  ...noteBlockExtensions, CometMindMap, CometFlowchart,
  // `/` blocks and `@` notes/tags/dates, in the note and (through the shared
  // extensions) in whiteboard cards too.
  CometTriggerMenus.configure({
    getMentions: () => workspaceMentionItems(host.entries(), host.metadata(), host.note(), host.vault()),
    getTemplates: () => templateItems(host.vault(), host.entries()),
    getMedia: host.files && ((editor) => mediaMenuItems(editor, host.note, host.files!)),
  }),
  ...richTextExtensions,
  VideoEmbeds.configure({ getScope: () => host.note() || "__note__" }),
  LinkEmbeds.configure({ getScope: () => host.note() || "__note__", onOpenUrl: (href) => openExternalWebUrl(href) }),
  SystemPaths.configure({ getWorkspace: host.paths }),
  noteMedia(() => ({ vault: host.vault(), note: host.note(), entries: host.entries() }), () => host.files),
  noteNameLinks(namesOf(host)),
  FindInNote,
  Markdown,
];

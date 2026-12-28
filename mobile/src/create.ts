/** Making a new note, board or folder in the workspace, under a name nothing there has yet. */
import { dateKey } from "../../shared/ts/calendar";
import { MIND_MAP_START, mindMapFence } from "../../shared/ts/mindMap";
import { newTodoDocument, serializeTodo } from "../../shared/ts/todo";
import { newWhiteboard, serializeWhiteboard } from "../../shared/ts/whiteboard";
import type { AppState } from "./App";
import { freeName, isTemplate, joinPath, parentOf, titleOf } from "./paths";

export type Kind = "note" | "todo" | "whiteboard" | "mindmap";
const KINDS: Record<Kind, { stem: string; ending: string; text: () => string }> = {
  note: { stem: "Untitled", ending: ".md", text: () => "" },
  todo: { stem: "To-do", ending: ".comet-todo", text: () => serializeTodo(newTodoDocument()) },
  whiteboard: { stem: "Edgeless", ending: ".edgeless", text: () => serializeWhiteboard(newWhiteboard()) },
  mindmap: { stem: "Mind map", ending: ".mindmap", text: () => mindMapFence("", MIND_MAP_START) },
};
/** Where a new file goes: beside the file that is open, else at the top of the workspace. */
export const folderHere = (app: AppState) => (app.route.kind === "file" && app.route.workspace === app.workspace && !isTemplate(app.route.path) ? parentOf(app.route.path) : "");

/** What a folder has already; nothing when it is not there yet, for it is made along with its first file. */
const namesIn = (app: AppState, folder: string) => app.device.list(app.workspace, folder).then((entries) => entries.map((entry) => entry.name), () => []);

/** Make a file and open it. `stem` is its name, without the ending. */
export async function create(app: AppState, kind: Kind, folder = folderHere(app), stem = KINDS[kind].stem, words = KINDS[kind].text()): Promise<void> {
  const { workspace, device } = app, { ending } = KINDS[kind];
  if (!workspace) { app.open({ kind: "workspaces" }); return; }
  try {
    const path = joinPath(folder, freeName(await namesIn(app, folder), stem, ending));
    await device.createNote(workspace, path, words);
    device.poke(workspace); app.filesChanged();
    app.open({ kind: "file", workspace, path });
  } catch (error) { app.say(error instanceof Error ? error.message : "That couldn't be made just now."); }
}
/** A note that begins as this template does, called as it is called. */
export async function fromTemplate(app: AppState, template: string, folder = folderHere(app)): Promise<void> {
  const words = await app.device.read(app.workspace, template).catch(() => null);
  if (words === null) app.say("That template can't be read just now."); else await create(app, "note", folder, titleOf(template), words);
}
/** Put files picked on the device into the workspace. Says where they went; what could not be brought in is told. */
export async function bringIn(app: AppState, files: readonly File[], folder = folderHere(app)): Promise<string[]> {
  const { workspace, device } = app, paths: string[] = [];
  for (const file of files) {
    try {
      if (file.size > 500 * 1024 * 1024) throw new Error(`"${file.name}" is larger than 500 MB. Copy it with the Files app or bring it over with the sync.`);
      const dot = file.name.lastIndexOf("."), stem = (dot > 0 ? file.name.slice(0, dot) : file.name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/^[\s.]+|[\s.]+$/g, "").slice(0, 120) || "File";
      const path = joinPath(folder, freeName(await namesIn(app, folder), stem, dot > 0 ? file.name.slice(dot) : ""));
      if (file.size > 10 * 1024 * 1024) app.say(`Bringing in "${file.name}"…`);
      await device.addFile(workspace, path, file);
      paths.push(path);
    } catch (error) { app.say(error instanceof Error ? error.message : "That file couldn't be brought in."); }
  }
  if (paths.length) { device.poke(workspace); app.filesChanged(); }
  return paths;
}
/** The note of today, made the first time it is asked for. */
export async function openToday(app: AppState): Promise<void> {
  const name = dateKey(new Date()), path = `${name}.md`;
  if (app.workspace && await app.device.read(app.workspace, path).catch(() => null) !== null) app.open({ kind: "file", workspace: app.workspace, path });
  else await create(app, "note", "", name);
}

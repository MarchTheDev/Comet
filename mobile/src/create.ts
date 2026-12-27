/** Making a new note, board or folder in the workspace, under a name nothing there has yet. */
import { dateKey } from "../../shared/ts/calendar";
import { newTodoDocument, serializeTodo } from "../../shared/ts/todo";
import { newWhiteboard, serializeWhiteboard } from "../../shared/ts/whiteboard";
import type { AppState } from "./App";
import { freeName, joinPath, parentOf } from "./paths";

export type Kind = "note" | "todo" | "whiteboard";
const KINDS: Record<Kind, { stem: string; ending: string; text: () => string }> = {
  note: { stem: "Untitled", ending: ".md", text: () => "" },
  todo: { stem: "To-do", ending: ".comet-todo", text: () => serializeTodo(newTodoDocument()) },
  whiteboard: { stem: "Edgeless", ending: ".edgeless", text: () => serializeWhiteboard(newWhiteboard()) },
};
/** Where a new file goes: beside the file that is open, else at the top of the workspace. */
export const folderHere = (app: AppState) => (app.route.kind === "file" && app.route.workspace === app.workspace ? parentOf(app.route.path) : "");

/** Make a file and open it. `stem` is its name, without the ending. */
export async function create(app: AppState, kind: Kind, folder = folderHere(app), stem = KINDS[kind].stem): Promise<void> {
  const { workspace, device } = app, { ending, text } = KINDS[kind];
  if (!workspace) { app.open({ kind: "workspaces" }); return; }
  try {
    const taken = (await device.list(workspace, folder)).map((entry) => entry.name);
    const path = joinPath(folder, freeName(taken, stem, ending));
    await device.createNote(workspace, path, text());
    device.poke(workspace); app.filesChanged();
    app.open({ kind: "file", workspace, path });
  } catch (error) { app.say(error instanceof Error ? error.message : "That couldn't be made just now."); }
}
/** The note of today, made the first time it is asked for. */
export async function openToday(app: AppState): Promise<void> {
  const name = dateKey(new Date()), path = `${name}.md`;
  if (app.workspace && await app.device.read(app.workspace, path).catch(() => null) !== null) app.open({ kind: "file", workspace: app.workspace, path });
  else await create(app, "note", "", name);
}

/** Making a new note, board or folder in the workspace, under a name nothing there has yet. */
import { dateKey } from "../../shared/ts/calendar";
import { FLOWCHART_START, flowchartFence } from "../../shared/ts/flowchart";
import { MIND_MAP_START, mindMapFence } from "../../shared/ts/mindMap";
import { newTodoDocument, serializeTodo } from "../../shared/ts/todo";
import { newWhiteboard, serializeWhiteboard } from "../../shared/ts/whiteboard";
import { settleDuplicates, type DuplicatePlace } from "../../shared/ts/duplicates";
import type { AppState } from "./App";
import { freeName, isTemplate, joinPath, nameOf, parentOf, titleOf } from "./paths";

export type Kind = "note" | "todo" | "whiteboard" | "mindmap" | "flowchart";
const KINDS: Record<Kind, { stem: string; ending: string; text: () => string }> = {
  note: { stem: "Untitled", ending: ".md", text: () => "" },
  todo: { stem: "To-do", ending: ".comet-todo", text: () => serializeTodo(newTodoDocument()) },
  whiteboard: { stem: "Edgeless", ending: ".edgeless", text: () => serializeWhiteboard(newWhiteboard()) },
  flowchart: { stem: "Flowchart", ending: ".flowchart", text: () => flowchartFence("", FLOWCHART_START) },
  mindmap: { stem: "Mind map", ending: ".mindmap", text: () => mindMapFence("", MIND_MAP_START) },
};
/** Where a new file goes: beside the file that is open, else at the top of the workspace. */
export const folderHere = (app: AppState) => (app.route.kind === "file" && app.route.workspace === app.workspace && !isTemplate(app.route.path) ? parentOf(app.route.path) : "");

/** What a folder has already; nothing when it is not there yet, for it is made along with its first file. */
const thingsIn = (app: AppState, folder: string, workspace = app.workspace) => app.device.list(workspace, folder).catch(() => []);
const namesIn = (app: AppState, folder: string) => thingsIn(app, folder).then((entries) => entries.map((entry) => entry.name));

/** Put a file where another one is. The old one steps aside first and is gone only once the new one is there: this device has no trash. */
async function inPlaceOf(app: AppState, workspace: string, old: string, put: () => Promise<string>): Promise<string> {
  const { device } = app, name = nameOf(old), dot = name.lastIndexOf(".");
  const aside = await device.rename(workspace, old, freeName((await thingsIn(app, parentOf(old), workspace)).map((entry) => entry.name), dot > 0 ? name.slice(0, dot) : name, dot > 0 ? name.slice(dot) : ""));
  let to: string;
  try { to = await put(); } catch (error) { await device.rename(workspace, aside, name); throw error; }
  await device.remove(workspace, aside);
  app.replaced(workspace, to);
  return to;
}
/** How a file or folder goes into another folder, after asking what to do when its name is taken there: the move itself, which says the new place. Null when it stays where it is. */
export async function moveInto(app: AppState, workspace: string, path: string, folder: string, dir: boolean): Promise<(() => Promise<string>) | null> {
  const { device } = app, here = await device.list(workspace, folder), beside = await device.list(workspace, parentOf(path));
  const place = await settleDuplicates(here, [{ name: nameOf(path), dir }], (question) => app.askDuplicate({ ...question, moving: true }), beside.map((entry) => entry.name))(0);
  if (!place) return null;
  await app.saveAll();
  const { name, replaces } = place;
  if (replaces) return () => inPlaceOf(app, workspace, joinPath(folder, replaces), () => device.move(workspace, path, folder));
  if (name === nameOf(path)) return () => device.move(workspace, path, folder);
  return async () => {
    const named = await device.rename(workspace, path, name);
    try { return await device.move(workspace, named, folder); } catch (error) { await device.rename(workspace, named, nameOf(path)); throw error; }
  };
}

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
/** A mind map or flowchart of a note or an edgeless, copied into a file of its own beside it. */
export async function saveDrawing(app: AppState, { text, name, ending }: { text: string; name: string; ending: string }): Promise<void> {
  const { workspace, device } = app, folder = folderHere(app);
  try {
    const path = joinPath(folder, freeName(await namesIn(app, folder), name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/^[\s.]+|[\s.]+$/g, "").slice(0, 80) || "Untitled", ending));
    await device.createNote(workspace, path, text);
    device.poke(workspace); app.filesChanged();
    app.say(`Saved a copy as "${titleOf(path)}". The one here stays where it is.`);
  } catch (error) { app.say(error instanceof Error ? error.message : "It couldn't be saved as a file."); }
}
/** A note that begins as this template does, called as it is called. */
export async function fromTemplate(app: AppState, template: string, folder = folderHere(app)): Promise<void> {
  const words = await app.device.read(app.workspace, template).catch(() => null);
  if (words === null) app.say("That template can't be read just now."); else await create(app, "note", folder, titleOf(template), words);
}
/** Put files picked on the device into the workspace, asking what to do where a name is taken. `into` is the note they are put in, which none of them can replace. Says where they went; what could not be brought in is told. */
export async function bringIn(app: AppState, files: readonly File[], folder = folderHere(app), into = ""): Promise<string[]> {
  const { workspace, device } = app, paths: string[] = [];
  const names = files.map((file) => {
    const dot = file.name.lastIndexOf(".");
    return ((dot > 0 ? file.name.slice(0, dot) : file.name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/^[\s.]+|[\s.]+$/g, "").slice(0, 120) || "File") + (dot > 0 ? file.name.slice(dot) : "");
  });
  const settle = settleDuplicates(await thingsIn(app, folder), names.map((name) => ({ name, keep: joinPath(folder, name) === into })), (question) => app.askDuplicate({ ...question, moving: false }));
  for (const [index, file] of files.entries()) {
    try {
      if (file.size > 500 * 1024 * 1024) throw new Error(`"${file.name}" is larger than 500 MB. Copy it with the Files app or bring it over with the sync.`);
      const place: DuplicatePlace | null = await settle(index);
      if (!place) continue;
      if (file.size > 10 * 1024 * 1024) app.say(`Bringing in "${file.name}"…`);
      await app.saveAll();
      const path = joinPath(folder, place.name), put = async () => { await device.addFile(workspace, path, file); return path; };
      paths.push(place.replaces ? await inPlaceOf(app, workspace, joinPath(folder, place.replaces), put) : await put());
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

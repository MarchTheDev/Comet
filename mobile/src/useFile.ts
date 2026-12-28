/**
 * A file of a workspace that is being worked on: its text, and the saving of
 * it. Whatever shows the text (a note, a to-do board, a whiteboard) gives the
 * new text to `change`; it is written a moment after the last change, before a
 * sync reads the folder, and when the page is left.
 *
 * When the file changes on another device while it is open here, the new
 * text is taken, unless something was typed here since the last save: then
 * the version that arrived is kept as a copy beside the file and this one
 * stays, which is what the desktop app does.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { conflictCopyPath, touchedBy } from "../../shared/ts/lanSync";
import { useApp } from "./App";

/** How long after the last change a file is saved. */
export const SAVE_AFTER = 800;

export interface OpenFile {
  /** Null until the file has been read. */
  text: string | null;
  /** Goes up when the text came from the file (first read, or a sync), not from `change`. */
  revision: number;
  problem: "" | "missing" | string;
  saving: "saved" | "waiting" | "failed";
  change(next: string, soon?: boolean): void;
  save(): Promise<void>;
  /** Give the file another name or folder: what was typed is written first, and what is typed meanwhile goes to its new place. Says that place. */
  move(change: () => Promise<string>): Promise<string>;
  /** The file is about to be removed: nothing more is written to it. */
  discard(): void;
}

export function useFile(workspace: string, path: string, enabled: boolean): OpenFile {
  const app = useApp();
  const { device } = app;
  const [text, setText] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [problem, setProblem] = useState<"" | "missing" | string>("");
  const [saving, setSaving] = useState<"saved" | "waiting" | "failed">("saved");
  /** What the file holds as far as this page knows, and what is shown. */
  const held = useRef(""), typed = useRef("");
  const queue = useRef<Promise<void>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closed = useRef(false);
  /** Where the file is. It can get another name while it is open, and is then written there. */
  const place = useRef(path);

  const save = useCallback((): Promise<void> => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    queue.current = queue.current.then(async () => {
      const now = typed.current;
      if (now === held.current) return;
      try {
        await device.write(workspace, place.current, now);
        held.current = now;
        device.poke(workspace);
        if (!closed.current) setSaving(typed.current === now ? "saved" : "waiting");
      } catch { if (!closed.current) setSaving("failed"); }
    });
    return queue.current;
  }, [device, workspace]);

  const change = useCallback((next: string, soon = false) => {
    if (next === typed.current) return;
    typed.current = next;
    setText(next);
    setSaving("waiting");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void save(); }, soon ? 0 : SAVE_AFTER);
  }, [save]);

  const move = useCallback((change: () => Promise<string>): Promise<string> => {
    const moved = save().then(change).then((to) => { place.current = to; return to; });
    queue.current = moved.then(() => undefined, () => undefined);
    return moved;
  }, [save]);
  const discard = useCallback(() => { typed.current = held.current; if (timer.current) { clearTimeout(timer.current); timer.current = null; } }, []);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    closed.current = false;
    device.read(workspace, place.current).then((found) => {
      if (!alive) return;
      if (found === null) { setProblem("missing"); return; }
      held.current = found; typed.current = found;
      setText(found); setRevision((count) => count + 1);
    }, (error: unknown) => { if (alive) setProblem(error instanceof Error ? error.message : "This file can't be opened."); });
    // Before a sync reads the folder, and when the page is left, what was changed is written.
    const forget = app.beforeSync(save);
    return () => { alive = false; closed.current = true; forget(); void save().then(() => app.filesChanged()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device, workspace, enabled]);

  // A sync changed this very file. Or the app was put aside and is looked at again: a sync may have run meanwhile
  // without this page hearing of it, and working on would then write the old text over what arrived.
  const syncCount = app.lastSync.count, woken = app.woken;
  const seen = useRef({ syncCount, woken });
  useEffect(() => {
    const before = seen.current;
    seen.current = { syncCount, woken };
    const bySync = syncCount !== before.syncCount && app.lastSync.workspace === workspace && touchedBy(app.lastSync.paths, place.current);
    if (!enabled || (!bySync && woken === before.woken)) return;
    let alive = true;
    // It waits its turn behind a save that is under way: a file half way to being written here is not a change from elsewhere.
    queue.current = queue.current.then(async () => {
      if (!alive || closed.current) return;
      const onDisk = await device.read(workspace, place.current);
      if (!alive || closed.current) return;
      if (onDisk === null) { setProblem("missing"); return; }
      if (onDisk === held.current) return;
      if (typed.current === held.current || typed.current === onDisk) { held.current = onDisk; typed.current = onDisk; setText(onDisk); setRevision((count) => count + 1); setSaving("saved"); return; }
      // Something was changed here since the last save: the version that arrived is kept beside the file, and this one stays.
      await device.createNote(workspace, conflictCopyPath(place.current, new Date()), onDisk).catch(() => undefined);
      held.current = onDisk;
      app.say("This file changed on another device while you were working on it. That version was kept as a copy beside it.");
      app.filesChanged();
      void save();
    }).catch(() => undefined);
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncCount, woken]);

  return { text, revision, problem, saving, change, save, move, discard };
}

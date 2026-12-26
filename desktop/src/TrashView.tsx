import { useCallback, useEffect, useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import { FileIcon } from "./FileIcon";
import { displayEntryName, parentPath, type Entry } from "./utils/vault";
import { deleteFromTrash, listTrash, TRASH_DAYS, type TrashedItem } from "./utils/trash";

const day = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "long", year: "numeric" });
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** What was deleted from the workspace, to put back or to delete for good. */
export function TrashView({ vault, entries, onRestore }: { vault: string; entries: readonly Entry[]; onRestore: (item: TrashedItem) => Promise<void> }) {
  const [items, setItems] = useState<TrashedItem[] | null>(null);
  // What the person is asked about before it goes for good: one item's id, or everything.
  const [asking, setAsking] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try { setItems(await listTrash(vault)); } catch (reason) { setItems([]); setError(message(reason)); }
  }, [vault]);
  // The files of the workspace change when something is put back or undone: the trash changed with them.
  useEffect(() => { void load(); }, [load, entries]);
  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError("");
    try { await work(); } catch (reason) { setError(message(reason)); }
    await load();
    setAsking(""); setBusy(false);
  };
  const removeForGood = (ids: string[]) => run(async () => { for (const id of ids) await deleteFromTrash(vault, id); });
  const confirm = (ids: string[], text: string) => <span className="trash-confirm" role="group" aria-label={text}>
    <span>{text}</span>
    <button type="button" className="secondary-button" autoFocus disabled={busy} onClick={() => setAsking("")}>Cancel</button>
    <button type="button" className="danger-button" disabled={busy} onClick={() => void removeForGood(ids)}>Delete for good</button>
  </span>;
  return <section className="overview-card trash-view" aria-labelledby="trash-title">
    <div className="overview-heading workspace-heading">
      <div><h2 id="trash-title">Trash</h2><p>What you delete stays here for {TRASH_DAYS} days, then goes for good.</p></div>
      {!!items?.length && (asking === "all" ? confirm(items.map((item) => item.id), "Delete everything here?") : <button type="button" className="secondary-button" disabled={busy} onClick={() => setAsking("all")}><Trash2 size={15} /> Empty trash</button>)}
    </div>
    {error && <div className="dialog-error" role="alert">{error}</div>}
    {items && !items.length && <div className="overview-empty"><span className="overview-empty-icon"><Trash2 size={24} /></span><h3>The trash is empty</h3><p>Deleted files and folders will wait here in case you want them back.</p></div>}
    <ul className="trash-list">{items?.map((item) => <li key={item.id}>
      <span className="overview-file-icon"><FileIcon entry={{ path: item.name, name: item.name, kind: item.kind }} size={18} /></span>
      <span className="trash-copy"><strong>{displayEntryName(item.name)}</strong><small>{parentPath(item.place) || "Workspace"} · deleted {day.format(item.deletedAt)}</small></span>
      {asking === item.id ? confirm([item.id], "This cannot be undone.") : <>
        <button type="button" className="secondary-button" disabled={busy} onClick={() => void run(() => onRestore(item))}><RotateCcw size={14} /> Restore</button>
        <button type="button" className="icon-button" disabled={busy} aria-label={`Delete ${item.name} for good`} title="Delete for good" onClick={() => setAsking(item.id)}><Trash2 size={16} /></button>
      </>}
    </li>)}</ul>
  </section>;
}

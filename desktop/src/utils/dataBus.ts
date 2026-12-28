/**
 * A place for the stores of workspace data (tags and pins, calendar, feeds,
 * positions, shortcuts) to say "this changed here", and for the windows to
 * hear "this arrived from another device", without the stores having to know
 * who listens.
 */
import type { DataKind } from "../../../shared/ts/workspaceData";
export type { DataKind };
type Listener = (kind: DataKind, vault: string) => void;

const changed = new Set<Listener>(), arrived = new Set<Listener>();
const tell = (listeners: Set<Listener>, kind: DataKind, vault: string) => { for (const listener of [...listeners]) { try { listener(kind, vault); } catch { /* one listener failing must not stop the others */ } } };

export const dataBus = {
  /** The store of `kind` for `vault` was changed on this device. Shortcuts and currencies belong to no workspace: leave `vault` empty. */
  touched(kind: DataKind, vault = ""): void { tell(changed, kind, vault); },
  onTouched(listener: Listener): () => void { changed.add(listener); return () => { changed.delete(listener); }; },
  /** The store of `kind` for `vault` was rewritten with what another device sent. */
  arrived(kind: DataKind, vault: string): void { tell(arrived, kind, vault); },
  onArrived(listener: Listener): () => void { arrived.add(listener); return () => { arrived.delete(listener); }; },
};

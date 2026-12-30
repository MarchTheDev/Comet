/** What a tapped link offers: the phone's own browser, or the address to copy. */
import { useApp } from "./App";
import { Sheet } from "./ui";

/** Whether the phone can be asked to open this: a web or mail address, never a file or another app's own. */
export const openable = (address: string) => /^(?:https?:\/\/|mailto:|tel:)/i.test(address);

export function openInBrowser(app: ReturnType<typeof useApp>, address: string): void {
  app.device.openUrl(address).catch(() => app.say("It couldn't be opened. Copy the address instead."));
}

export function LinkSheet({ address, onClose, copy, edit }: { address: string; onClose: () => void; copy: (address: string) => void; /** Where the link is being written: changing it. */ edit?: () => void }) {
  const app = useApp();
  const web = openable(address);
  return (
    <Sheet title="Link" onClose={onClose}>
      <div className="form">
        <p className="sheet-text link-address">{address}</p>
        <div className="form-actions is-stack">
          {web ? <button type="button" className="button is-main" onClick={() => { openInBrowser(app, address); onClose(); }}>Open in browser</button> : null}
          <button type="button" className={web ? "button" : "button is-main"} onClick={() => { copy(address); onClose(); }}>Copy the address</button>
          {edit ? <button type="button" className="button" onClick={() => { onClose(); edit(); }}>Edit the link</button> : null}
        </div>
      </div>
    </Sheet>
  );
}

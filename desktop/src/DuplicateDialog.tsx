import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Files } from "lucide-react";
import type { DuplicateAnswer, DuplicateChoice, DuplicateQuestion } from "../../shared/ts/duplicates";
import { TRASH_DAYS } from "./utils/trash";

export interface DuplicateAsked extends DuplicateQuestion {
  folder: string;
  /** It is moved within the workspace, not added to it. */
  moving: boolean;
  answer: (answer: DuplicateAnswer) => void;
}

/** Asks what to do with a file whose name is taken where it goes. */
export function DuplicateDialog({ asked }: { asked: DuplicateAsked }) {
  const { name, numbered, canReplace, rest, folder, moving } = asked;
  const box = useRef<HTMLDivElement>(null), first = useRef<HTMLButtonElement>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    first.current?.focus();
    return () => { if (previous?.isConnected) previous.focus(); };
  }, []);
  const answer = (choice: DuplicateChoice) => asked.answer({ choice, all });
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); answer("skip"); }
    if (event.key !== "Tab") return;
    const stops = [...box.current!.querySelectorAll<HTMLElement>("button, input")], end = event.shiftKey ? stops[0] : stops[stops.length - 1];
    if (document.activeElement === end) { event.preventDefault(); (event.shiftKey ? stops[stops.length - 1] : stops[0]).focus(); }
  };
  return <div className="modal-backdrop">
    <div ref={box} className="modal duplicate-dialog" role="alertdialog" aria-modal="true" aria-labelledby="duplicate-title" aria-describedby="duplicate-text" onKeyDown={onKeyDown}>
      <div className="modal-icon"><Files size={20} /></div>
      <h2 id="duplicate-title">“{name}” already exists</h2>
      <p id="duplicate-text"><strong>{folder}</strong> already has {canReplace ? "a file" : "an item"} with this name. What should Comet do with the {moving ? "one you are moving" : "new one"}?</p>
      <div className="duplicate-choices">
        <button ref={first} type="button" onClick={() => answer("number")}><strong>Keep both</strong><small>{moving ? "The moved one" : "The new one"} is named “{numbered}”</small></button>
        {canReplace && <button type="button" onClick={() => answer("replace")}><strong>Replace</strong><small>The old file goes to the trash for {TRASH_DAYS} days</small></button>}
        <button type="button" onClick={() => answer("skip")}><strong>{moving ? "Don't move" : "Don't add"}</strong><small>{moving ? "It stays where it is" : "The old file stays as it is"}</small></button>
      </div>
      {rest > 0 && <label className="duplicate-all"><input type="checkbox" checked={all} onChange={(event) => setAll(event.target.checked)} />Do the same for {rest === 1 ? "1 more file" : `${rest} more files`} with a taken name</label>}
    </div>
  </div>;
}

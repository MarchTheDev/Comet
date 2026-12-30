import { useRef, useState } from "react";
import type { DuplicateAnswer, DuplicateChoice, DuplicateQuestion } from "../../shared/ts/duplicates";
import { Sheet, Switch } from "./ui";

export interface DuplicateAsked extends DuplicateQuestion { /** It is moved within the workspace, not brought into it. */ moving: boolean }

/** Asks what to do with a file whose name is taken where it goes. Put away without an answer, nothing is done with it. */
export function DuplicateSheet({ question, answer }: { question: DuplicateAsked; answer: (answer: DuplicateAnswer) => void }) {
  const { name, numbered, canReplace, rest, moving } = question;
  const [all, setAll] = useState(false), done = useRef(false);
  const choose = (choice: DuplicateChoice) => { if (!done.current) { done.current = true; answer({ choice, all }); } };
  const more = `Do the same for ${rest === 1 ? "1 more file" : `${rest} more files`}`;
  return (
    <Sheet title={`"${name}" already exists`} onClose={() => choose("skip")} alert>
      <div className="form">
        <p className="sheet-text">There is {canReplace ? "a file" : "something"} with this name in the folder.{canReplace ? " Replacing removes the old one for good." : ""}</p>
        {rest > 0 ? <div className="duplicate-all"><span>{more}</span><Switch on={all} onChange={setAll} label={more} /></div> : null}
        <div className="form-actions is-stack">
          <button type="button" className="button is-main" onClick={() => choose("number")}>{`Keep both, as "${numbered}"`}</button>
          {canReplace ? <button type="button" className="button is-quiet-danger" onClick={() => choose("replace")}>Replace the old one</button> : null}
          <button type="button" className="button" onClick={() => choose("skip")}>{moving ? "Don't move" : "Don't add"}</button>
        </div>
      </div>
    </Sheet>
  );
}

/**
 * A to-do board, on a phone: the tasks as a list under their categories, to
 * tick, add, change and remove. A computer shows the same file as cards on a
 * wide board with lines between them; where each card lies there, and its
 * lines, are kept as they are.
 */
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { parseTodo, serializeTodo, todoId, type TodoDocument, type TodoTask } from "../../shared/ts/todo";
import { todoGroups, todoTally, withNewTask, withSubtask, withTask, withoutTask } from "./boards";
import { Icon } from "./icons";
import { TEXT_COLOURS } from "./WritingBar";
import { ConfirmSheet, Empty, Held, Sheet, TextField } from "./ui";

export interface BoardProps { text: string; revision: number; onChange(text: string, soon?: boolean): void; state: string; failed: boolean }

function Tick({ done, label, onChange }: { done: boolean; label: string; onChange(done: boolean): void }) {
  return <button type="button" role="checkbox" aria-checked={done} aria-label={label} className={done ? "tick is-done" : "tick"} onClick={(event) => { event.stopPropagation(); onChange(!done); }}>{done ? Icon.check() : null}</button>;
}

export function TodoPage({ place, text, revision, onChange, state, failed }: BoardProps & { place: string }) {
  // The board is read when the file was (first, or after a sync); between those, this page is what changes it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const read = useMemo(() => parseTodo(text), [revision]);
  const [board, setBoard] = useState<TodoDocument | null>(read);
  useEffect(() => { setBoard(read); }, [read]);
  const [draft, setDraft] = useState("");
  const [into, setInto] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ kind: "category"; id: string | null } | { kind: "clear" } | null>(null);
  if (!board) return <div className="scroll"><Empty title="This board can't be read" text="Its file isn't a to-do board Comet knows. Nothing in it was changed." /></div>;

  const put = (next: TodoDocument, soon = false) => { if (next === board) return; setBoard(next); onChange(serializeTodo(next), soon); };
  const add = (event: FormEvent) => { event.preventDefault(); const next = withNewTask(board, draft, into); if (next !== board) { put(next, true); setDraft(""); } };
  const groups = todoGroups(board);
  const task = open ? board.tasks.find((item) => item.id === open) ?? null : null;
  const doneCount = board.tasks.filter((item) => item.done).length;

  return (
    <>
      <Held className="scroll todo" place={place}>
        <form className="todo-add" onSubmit={add}>
          <input className="field-box" value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={500} aria-label="New to-do" enterKeyHint="done" />
          <button type="submit" className="button is-main" disabled={!draft.trim()}>Add</button>
        </form>
        {board.categories.length ? (
          <div className="chips" role="radiogroup" aria-label="Where a new to-do goes">
            <button type="button" role="radio" aria-checked={into === null} className={into === null ? "chip is-on" : "chip"} onClick={() => setInto(null)}>No category</button>
            {board.categories.map((category) => <button key={category.id} type="button" role="radio" aria-checked={into === category.id} className={into === category.id ? "chip is-on" : "chip"} onClick={() => setInto(category.id)}><i style={{ background: category.color }} />{category.title || "Category"}</button>)}
          </div>
        ) : null}
        {board.tasks.length === 0 ? <Empty title="Nothing to do yet" text="Write the first thing above." /> : null}
        {groups.map((group) => (group.tasks.length || group.category ? (
          <section key={group.category?.id ?? ""} className="todo-group">
            {group.category ? (
              <div className="section-row">
                <h2 className="section"><i className="dot" style={{ background: group.category.color }} />{group.category.title || "Category"}</h2>
                <button type="button" className="text-button" onClick={() => setSheet({ kind: "category", id: group.category!.id })}>Change</button>
              </div>
            ) : board.categories.length ? <h2 className="section">No category</h2> : null}
            {group.tasks.length ? (
              <ul className="rows">
                {group.tasks.map((item) => {
                  const parts = item.subtasks.length, partsDone = item.subtasks.filter((part) => part.done).length;
                  return (
                    <li key={item.id} className={item.done ? "row todo-row is-done" : "row todo-row"}>
                      <Tick done={item.done} label={item.done ? `Not done: ${item.text}` : `Done: ${item.text}`} onChange={(done) => put(withTask(board, item.id, { done }), true)} />
                      <button type="button" className="row-main" onClick={() => setOpen(item.id)}>
                        <span className="row-text">
                          <span className="row-title">{item.text || "To-do"}</span>
                          {parts || item.notes.trim() ? <span className="row-meta">{[parts ? `${partsDone} of ${parts}` : "", item.notes.trim() ? item.notes.trim().split("\n")[0] : ""].filter(Boolean).join(" · ")}</span> : null}
                        </span>
                        <span className="row-chevron">{Icon.chevron()}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : <p className="hint todo-none">Nothing here yet.</p>}
          </section>
        ) : null))}
        <p className="todo-tally hint">{todoTally(board)}</p>
        <div className="todo-ends">
          <button type="button" className="text-button" onClick={() => setSheet({ kind: "category", id: null })}>New category</button>
          {doneCount ? <button type="button" className="text-button" onClick={() => setSheet({ kind: "clear" })}>Remove the done ones</button> : null}
        </div>
      </Held>
      <p className={failed ? "save-state is-failed" : "save-state"} role="status">{state}</p>
      {task ? <TaskSheet board={board} task={task} put={put} onClose={() => setOpen(null)} /> : null}
      {sheet?.kind === "category" ? <CategorySheet board={board} id={sheet.id} put={put} onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === "clear" ? (
        <ConfirmSheet title="Remove the done ones" text={doneCount === 1 ? "The one to-do that is done is removed from the board." : `The ${doneCount} to-dos that are done are removed from the board.`} action="Remove" danger onClose={() => setSheet(null)}
          run={async () => { put(board.tasks.filter((item) => item.done).reduce((next, item) => withoutTask(next, item.id), board), true); }} />
      ) : null}
    </>
  );
}

function TaskSheet({ board, task, put, onClose }: { board: TodoDocument; task: TodoTask; put(next: TodoDocument, soon?: boolean): void; onClose(): void }) {
  const [part, setPart] = useState("");
  const change = (patch: Partial<TodoTask>, soon = false) => put(withTask(board, task.id, patch), soon);
  const addPart = (event: FormEvent) => { event.preventDefault(); const next = withSubtask(board, task.id, part); if (next !== board) { put(next, true); setPart(""); } };
  return (
    <Sheet title="To-do" onClose={onClose}>
      <div className="form">
        <TextField label="What" value={task.text} onChange={(value) => change({ text: value.slice(0, 500) })} />
        <TextField label="Notes" value={task.notes} onChange={(value) => change({ notes: value.slice(0, 200_000) })} multiline />
        {board.categories.length ? (
          <div className="field"><span>Category</span>
            <div className="chips">
              <button type="button" className={task.categoryId ? "chip" : "chip is-on"} onClick={() => change({ categoryId: null }, true)}>None</button>
              {board.categories.map((category) => <button key={category.id} type="button" className={task.categoryId === category.id ? "chip is-on" : "chip"} onClick={() => change({ categoryId: category.id }, true)}><i style={{ background: category.color }} />{category.title || "Category"}</button>)}
            </div>
          </div>
        ) : null}
        <div className="field"><span>Steps</span>
          {task.subtasks.length ? (
            <ul className="steps">
              {task.subtasks.map((step) => (
                <li key={step.id} className={step.done ? "is-done" : undefined}>
                  <Tick done={step.done} label={step.done ? `Not done: ${step.text}` : `Done: ${step.text}`} onChange={(done) => change({ subtasks: task.subtasks.map((item) => (item.id === step.id ? { ...item, done } : item)) }, true)} />
                  <span>{step.text}</span>
                  <button type="button" className="bar-button" aria-label={`Remove the step ${step.text}`} onClick={() => change({ subtasks: task.subtasks.filter((item) => item.id !== step.id) }, true)}>{Icon.close()}</button>
                </li>
              ))}
            </ul>
          ) : null}
          <form className="todo-add" onSubmit={addPart}>
            <input className="field-box" value={part} onChange={(event) => setPart(event.target.value)} maxLength={500} aria-label="New step" enterKeyHint="done" />
            <button type="submit" className="button" disabled={!part.trim()}>Add</button>
          </form>
        </div>
        <div className="form-actions">
          <button type="button" className="button is-danger" onClick={() => { onClose(); put(withoutTask(board, task.id), true); }}>Delete</button>
          <button type="button" className="button is-main" onClick={onClose}>Done</button>
        </div>
      </div>
    </Sheet>
  );
}

function CategorySheet({ board, id, put, onClose }: { board: TodoDocument; id: string | null; put(next: TodoDocument, soon?: boolean): void; onClose(): void }) {
  const known = id ? board.categories.find((category) => category.id === id) : undefined;
  const [title, setTitle] = useState(known?.title ?? "");
  const [colour, setColour] = useState(known?.color ?? TEXT_COLOURS[board.categories.length % TEXT_COLOURS.length]);
  const save = (event: FormEvent) => {
    event.preventDefault();
    const clean = title.trim().slice(0, 120);
    if (!clean) return;
    put(known ? { ...board, categories: board.categories.map((category) => (category.id === known.id ? { ...category, title: clean, color: colour } : category)) } : { ...board, categories: [...board.categories, { id: todoId(), title: clean, color: colour }] }, true);
    onClose();
  };
  return (
    <Sheet title={known ? "Category" : "New category"} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <TextField label="Name" value={title} onChange={setTitle} autoFocus={!known} />
        <div className="field"><span>Colour</span>
          <div className="swatches">{TEXT_COLOURS.map((choice) => <button key={choice} type="button" className={colour.toLowerCase() === choice ? "swatch is-on" : "swatch"} style={{ background: choice }} aria-label={`Colour ${choice}`} aria-pressed={colour.toLowerCase() === choice} onClick={() => setColour(choice)} />)}</div>
        </div>
        <div className="form-actions">
          {known ? <button type="button" className="button is-danger" onClick={() => { onClose(); put({ ...board, categories: board.categories.filter((category) => category.id !== known.id), tasks: board.tasks.map((item) => (item.categoryId === known.id ? { ...item, categoryId: null } : item)) }, true); }}>Delete</button> : null}
          <button type="submit" className="button is-main" disabled={!title.trim()}>{known ? "Save" : "Create"}</button>
        </div>
        {known ? <p className="hint">Deleting a category keeps its to-dos; they go under "No category".</p> : null}
      </form>
    </Sheet>
  );
}

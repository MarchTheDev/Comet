/** The to-dos of a card, written where they stand: Enter makes the next one, and rubbing out an empty one goes back to the one before. */
import { useLayoutEffect, useRef, useState } from "react";
import { newWhiteboardTodo, type WhiteboardItem } from "../../shared/ts/whiteboard";
import { cardTodos, type CardTodo } from "./boards";
import { Icon } from "./icons";

/** A field as high as what is written in it. */
export function Words({ value, onChange, label, className, begin, ...more }: { value: string; onChange: (value: string) => void; label: string; className?: string; /** It is written in right away. */ begin?: boolean } & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange" | "value">) {
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => { const box = field.current; if (box) { box.style.height = "auto"; box.style.height = `${box.scrollHeight}px`; } }, [value]);
  // During the tap itself: only then does the keyboard of an iPhone come up.
  useLayoutEffect(() => { const box = field.current; if (begin && box) { box.focus({ preventScroll: true }); box.setSelectionRange(box.value.length, box.value.length); } }, [begin]);
  return <textarea ref={field} rows={1} className={`words ${className ?? ""}`} value={value} aria-label={label} onChange={(event) => onChange(event.target.value)} autoCapitalize="sentences" {...more} />;
}

export function BoardTodos({ item, change }: { item: WhiteboardItem; change: (todos: CardTodo[]) => void }) {
  // The list is kept here while it is worked on, so a line is not lost the moment it is empty.
  const [todos, setTodos] = useState<CardTodo[]>(() => { const all = cardTodos(item).map((entry) => ({ ...entry, id: entry.id || newWhiteboardTodo().id })); return all.length ? all : [{ id: newWhiteboardTodo().id, text: "", done: false }]; });
  const [here, setHere] = useState(todos[todos.length - 1].id);
  const put = (next: CardTodo[]) => { setTodos(next); change(next); };
  const onKeyDown = (index: number) => (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (todos.length >= 200) return;
      const next = { id: newWhiteboardTodo().id, text: "", done: false };
      put([...todos.slice(0, index + 1), next, ...todos.slice(index + 1)]); setHere(next.id);
    } else if (event.key === "Backspace" && !todos[index].text && todos.length > 1) {
      event.preventDefault();
      setHere(todos[index ? index - 1 : 1].id); put(todos.filter((_, at) => at !== index));
    }
  };
  return (
    <ul className="card-todos card-grow">
      {todos.map((entry, index) => (
        <li key={entry.id} className={entry.done ? "is-done" : undefined}>
          <button type="button" role="checkbox" aria-checked={entry.done} aria-label={entry.done ? `Not done: ${entry.text}` : `Done: ${entry.text}`} className={entry.done ? "tick is-done" : "tick"} onClick={() => put(todos.map((other) => (other.id === entry.id ? { ...other, done: !other.done } : other)))}>{entry.done ? Icon.check() : null}</button>
          <Words label="To-do" value={entry.text} maxLength={2000} enterKeyHint="next" begin={here === entry.id} onFocus={() => setHere(entry.id)} onKeyDown={onKeyDown(index)} onChange={(text) => put(todos.map((other) => (other.id === entry.id ? { ...other, text: text.replace(/\n/g, " ") } : other)))} />
        </li>
      ))}
    </ul>
  );
}

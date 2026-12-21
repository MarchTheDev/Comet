import { useLayoutEffect, useRef, useState, type InputHTMLAttributes } from "react";
import { hasStruckText, isStrikeShortcut, splitStruckText, toggleStruck } from "./utils/inlineLinks";

/**
 * A one-line field that understands "~~struck~~" words.
 *
 * While it is being typed in it is an ordinary field showing exactly what is
 * saved. Otherwise words between "~~" are struck through and the marks are
 * hidden. Ctrl + Shift + S (or X) strikes the selected words, or the whole
 * line when nothing is selected, and takes the strike off again.
 */
export function StruckInput({
  value,
  onValue,
  className = "",
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> & {
  value: string;
  onValue: (text: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const selectAfter = useRef<[number, number] | null>(null);
  const struck = !editing && hasStruckText(value);

  useLayoutEffect(() => {
    const range = selectAfter.current;
    if (!range) return;
    selectAfter.current = null;
    field.current?.setSelectionRange(range[0], range[1]);
  }, [value]);

  return (
    <span className={`struck-input${struck ? " is-struck" : ""}`}>
      <input
        {...rest}
        ref={field}
        className={className}
        value={value}
        onChange={(event) => onValue(event.target.value)}
        onFocus={(event) => {
          setEditing(true);
          rest.onFocus?.(event);
        }}
        onBlur={(event) => {
          setEditing(false);
          rest.onBlur?.(event);
        }}
        onKeyDown={(event) => {
          if (!event.nativeEvent.isComposing && isStrikeShortcut(event)) {
            event.preventDefault();
            const input = event.currentTarget;
            const next = toggleStruck(value, input.selectionStart ?? 0, input.selectionEnd ?? 0);
            const limit = typeof rest.maxLength === "number" ? rest.maxLength : Infinity;
            if (next.text !== value && next.text.length <= limit) {
              selectAfter.current = [next.from, next.to];
              onValue(next.text);
            }
            return;
          }
          rest.onKeyDown?.(event);
        }}
      />
      {struck && (
        <span className={`struck-input-shown ${className}`} aria-hidden="true">
          {splitStruckText(value).map((piece) => (piece.struck ? <s key={piece.start}>{piece.text}</s> : piece.text))}
        </span>
      )}
    </span>
  );
}

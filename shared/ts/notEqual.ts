/** ≠ typed without the key for it: `!=`, or `=/=`. */
export const NOT_EQUAL = /(?:!=|=\/=)$/;

/** The same in a plain text field, such as a card of a mind map or a flowchart. */
export function notEqualIn(field: HTMLTextAreaElement): void {
  field.addEventListener("input", (event) => {
    const to = field.selectionStart, typed = (event as InputEvent).data === "=" && NOT_EQUAL.exec(field.value.slice(0, to));
    if (typed) field.setRangeText("≠", typed.index, to, "end");
  });
}

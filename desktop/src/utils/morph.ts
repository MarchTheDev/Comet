import { flushSync } from "react-dom";

type TransitionDocument = Document & {
  startViewTransition?: (update: () => void) => { finished: Promise<void>; skipTransition?: () => void };
};

/**
 * Make a change to the page and let the browser animate from how it looked
 * before to how it looks after (a panel growing to fill the window, a list
 * sliding away).
 *
 * `kind` is written on the root element for the length of the animation, so
 * the style sheet can say which parts move as one piece for that change.
 * Where the browser cannot do this, or the system asks for less movement, the
 * change simply happens.
 */
export function morph(kind: string, update: () => void): void {
  const page = typeof document === "undefined" ? null : (document as TransitionDocument);
  const still =
    !page ||
    typeof page.startViewTransition !== "function" ||
    typeof window.matchMedia !== "function" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
    page.documentElement.dataset.morph !== undefined;
  if (still) {
    update();
    return;
  }
  const root = page.documentElement;
  root.dataset.morph = kind;
  const done = () => {
    if (root.dataset.morph === kind) delete root.dataset.morph;
  };
  try {
    const transition = page.startViewTransition!(() => flushSync(update));
    transition.finished.then(done, done);
  } catch {
    done();
    update();
  }
}

/**
 * What happens to files that come to a folder where their name is taken: the
 * person is asked for each one, or once for all of them. Both apps ask through
 * this; each has its own window for the question and its own way of replacing.
 */
export type DuplicateChoice = "number" | "replace" | "skip";
export interface DuplicateQuestion {
  name: string;
  /** The name it gets when both are kept. */
  numbered: string;
  /** It is a folder that comes. */
  dir: boolean;
  /** Only a file can take the place of another file. */
  canReplace: boolean;
  /** How many of those still to come have a name that is taken too. */
  rest: number;
}
export interface DuplicateAnswer { choice: DuplicateChoice; all: boolean }
export type AskDuplicate = (question: DuplicateQuestion) => Promise<DuplicateAnswer>;

interface Item { name: string; dir?: boolean }
export interface Coming extends Item { /** It may never take the place of what is there, for that is the file itself or the note it goes into. */ keep?: boolean }
/** The name it gets, and the name of the file that makes room for it. */
export interface DuplicatePlace { name: string; replaces: string | null }

// "Plan.md" and "plan.md" are one file on Windows and on most Macs.
const key = (name: string) => name.toLowerCase();

/** Gives the place for each of `coming`, by its number and in their order; null when it is not to be added. `alsoTaken`: names a number must avoid as well. */
export function settleDuplicates(here: readonly Item[], coming: readonly Coming[], ask: AskDuplicate, alsoTaken: readonly string[] = []): (index: number) => Promise<DuplicatePlace | null> {
  const there = new Map(here.map((item) => [key(item.name), item]));
  const used = new Set([...there.keys(), ...alsoTaken.map(key)]);
  /** What came just now is never replaced by what comes with it. */
  const placed = new Set<string>();
  let always: DuplicateChoice | null = null;
  const take = (name: string, replaces: string | null = null): DuplicatePlace => { placed.add(key(name)); used.add(key(name)); return { name, replaces }; };
  return async (index) => {
    const { name, dir = false, keep = false } = coming[index], old = there.get(key(name));
    if (!old && !placed.has(key(name))) return take(name);
    const dot = dir ? -1 : name.lastIndexOf("."), stem = dot > 0 ? name.slice(0, dot) : name, ending = dot > 0 ? name.slice(dot) : "";
    let count = 2;
    while (used.has(key(`${stem} ${count}${ending}`))) count += 1;
    const numbered = `${stem} ${count}${ending}`;
    if (!old || placed.has(key(name))) return take(numbered);
    const canReplace = !dir && !old.dir && !keep;
    let choice = always;
    if (!choice || (choice === "replace" && !canReplace)) {
      const answer = await ask({ name, numbered, dir, canReplace, rest: coming.slice(index + 1).filter((item) => there.has(key(item.name))).length });
      choice = answer.choice;
      if (answer.all) always = choice;
    }
    return choice === "skip" ? null : choice === "replace" && canReplace ? take(name, old.name) : take(numbered);
  };
}

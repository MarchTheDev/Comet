/**
 * Takes the path of a one-colour mark apart into its closed shapes, so each
 * shape can be given its own colour (the two circles of Mastercard, the two
 * letters of PayPal). Every part starts at an absolute point, so it can be
 * drawn on its own; drawn together again, the parts are the mark as it was.
 * A path that cannot be read comes back as one part, unchanged.
 */
const VALUES: Record<string, number> = { M: 2, L: 2, T: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, A: 7, Z: 0 };

export function pathParts(path: string): string[] {
  const parts: string[][] = [];
  let at = 0, x = 0, y = 0, startX = 0, startY = 0, command = "", part: string[] | null = null;
  const skip = () => { while (at < path.length && /[\s,]/.test(path[at])) at += 1; };
  const number = () => {
    skip();
    const found = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/i.exec(path.slice(at));
    if (!found) throw new Error("number");
    at += found[0].length;
    return Number(found[0]);
  };
  // The two flags of an arc are single digits and may be written without a space after them.
  const flag = () => {
    skip();
    const digit = path[at];
    if (digit !== "0" && digit !== "1") throw new Error("flag");
    at += 1;
    return Number(digit);
  };
  const text = (value: number) => String(Math.round(value * 1000) / 1000);
  try {
    for (;;) {
      skip();
      if (at >= path.length) break;
      if (/[a-z]/i.test(path[at])) { command = path[at]; at += 1; }
      const kind = command.toUpperCase(), relative = command !== kind, count = VALUES[kind];
      if (count === undefined) throw new Error("command");
      if (kind === "Z") { part?.push("Z"); x = startX; y = startY; command = ""; continue; }
      const values: number[] = [];
      for (let index = 0; index < count; index += 1) values.push(kind === "A" && (index === 3 || index === 4) ? flag() : number());
      if (kind === "M") {
        x = relative ? x + values[0] : values[0]; y = relative ? y + values[1] : values[1];
        startX = x; startY = y;
        part = [`M${text(x)} ${text(y)}`]; parts.push(part);
        command = relative ? "l" : "L";
        continue;
      }
      if (!part) throw new Error("start");
      part.push(command + values.join(" "));
      if (kind === "H") x = relative ? x + values[0] : values[0];
      else if (kind === "V") y = relative ? y + values[0] : values[0];
      else { x = relative ? x + values[count - 2] : values[count - 2]; y = relative ? y + values[count - 1] : values[count - 1]; }
    }
  } catch {
    return [path];
  }
  return parts.length ? parts.map((entry) => entry.join("")) : [path];
}

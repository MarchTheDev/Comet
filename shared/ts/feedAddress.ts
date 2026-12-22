/**
 * The address of a feed, written one way on every device: the feeds of a
 * workspace are known by their address, so both apps must spell it the same.
 */
export function normalizeFeedUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  const withScheme = /^feed:https?:\/\//i.test(trimmed)
    ? trimmed.replace(/^feed:/i, "")
    : /^feed:\/\//i.test(trimmed)
      ? `https://${trimmed.slice("feed://".length)}`
      : /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
        ? trimmed
        : trimmed.includes(".") && !/\s/.test(trimmed)
          ? `https://${trimmed}`
          : "";
  if (!withScheme) return null;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password || !parsed.hostname.includes(".")) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

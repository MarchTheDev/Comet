/** Accept only ordinary web URLs; never allow script, file, or credentials. */
export function safeWebUrl(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.hostname || url.username || url.password) return null;
    return url.href;
  } catch { return null; }
}

/** Extract only well-formed YouTube IDs; no user-provided URL is placed into an iframe. */
export function youtubeIds(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>()\]]+/gi) ?? [];
  const ids = new Set<string>();
  for (const value of matches) {
    try {
      const url = new URL(value.replace(/[.,!?]+$/, ""));
      const host = url.hostname.toLowerCase().replace(/^www\./, "");
      let id = "";
      if (host === "youtu.be") id = url.pathname.split("/")[1] ?? "";
      else if (host === "youtube.com" || host === "m.youtube.com" || host === "youtube-nocookie.com") {
        id = url.pathname === "/watch" ? (url.searchParams.get("v") ?? "") : (/^\/(?:embed|shorts)\/([^/]+)/.exec(url.pathname)?.[1] ?? "");
      }
      if (/^[A-Za-z0-9_-]{11}$/.test(id)) ids.add(id);
    } catch {
      // Ignore incomplete URLs while the user is typing.
    }
  }
  return [...ids];
}

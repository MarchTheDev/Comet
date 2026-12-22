/** Accept only ordinary web URLs; never allow script, file, or credentials. */
export function safeWebUrl(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.hostname || url.username || url.password) return null;
    return url.href;
  } catch { return null; }
}

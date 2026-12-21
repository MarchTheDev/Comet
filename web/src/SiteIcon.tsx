import { useState, type ReactNode } from "react";
import { Globe } from "lucide-react";
import { siteIconSources } from "./utils/siteIcons";

/**
 * The logo of a website. A brand Comet carries a logo for is drawn from the
 * app itself, with no request. Otherwise the site's own icon is asked for from
 * an icon service, which is told the host name only; when that fails the next
 * service is tried, and at the end a plain globe is shown.
 */
export function SiteIcon({ website, clientId, size = 19, fallback }: { website: string; clientId?: string; size?: number; fallback?: ReactNode }) {
  const [attempt, setAttempt] = useState({ website, index: 0 });
  const index = attempt.website === website ? attempt.index : 0;
  const source = siteIconSources(website, clientId)[index];
  if (!source) return fallback !== undefined ? <>{fallback}</> : <Globe size={size} aria-hidden="true" />;
  if (source.kind === "local") return <svg className="site-logo" data-site-icon-source="local" viewBox="0 0 24 24" aria-hidden="true"><path fill={`#${source.icon.hex}`} d={source.icon.path} /></svg>;
  return <img key={source.url} className="site-logo" data-site-icon-source={source.kind} src={source.url} referrerPolicy={source.referrerPolicy} alt="" draggable={false} onError={() => setAttempt((previous) => ({ website, index: previous.website === website ? previous.index + 1 : 1 }))} />;
}

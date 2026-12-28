/**
 * The mark of a service or a website, in front of a subscription or a feed.
 *
 * A well-known brand is drawn from the logos the app carries (shared with the
 * desktop app, no connection needed). Otherwise the site's own icon is asked
 * for from an icon service, which is told the host name and nothing else, and
 * only when the settings allow it. When there is none, the first letter stands
 * in, in a colour of its own.
 */
import { useState } from "react";
import { brandIconForName, siteForName, siteIconSources, type SiteIconSource } from "../../shared/ts/siteIcons";
import { inkOn } from "../../shared/ts/subscriptions";
import { hueOf } from "./ui";

/** What is shown for a name and a website: a logo the app carries, pictures to try in turn, or nothing but the letter. */
export function markOf(name: string, website: string, online: boolean): { brand: { hex: string; path: string; title: string } | null; pictures: string[] } {
  const named = brandIconForName(name);
  if (named) return { brand: named, pictures: [] };
  const site = siteForName(name, website);
  const sources: SiteIconSource[] = site ? siteIconSources(site) : [];
  // A brand known by where it lives (a feed of github.com, say) is drawn from the app as well.
  const local = sources.find((source) => source.kind === "local");
  if (local && local.kind === "local") return { brand: local.icon, pictures: [] };
  return { brand: null, pictures: online ? sources.flatMap((source) => (source.kind === "local" ? [] : [source.url])) : [] };
}

export function SiteIcon({ name, website, online, hue }: { name: string; website: string; online: boolean; hue?: number }) {
  const mark = markOf(name, website, online);
  const key = mark.pictures.join("\n");
  const [failed, setFailed] = useState({ key, count: 0 });
  const tried = failed.key === key ? failed.count : 0;
  if (mark.brand) {
    return <span className="tile is-brand" style={{ background: `#${mark.brand.hex}` }} title={mark.brand.title} aria-hidden="true"><svg viewBox="0 0 24 24"><path fill={inkOn(mark.brand.hex)} d={mark.brand.path} /></svg></span>;
  }
  const picture = mark.pictures[tried];
  if (picture) {
    return <span className="tile is-site" aria-hidden="true"><img key={picture} src={picture} alt="" referrerPolicy="no-referrer" draggable={false} onError={() => setFailed({ key, count: tried + 1 })} /></span>;
  }
  return <span className="tile" style={{ background: `hsl(${hue ?? hueOf(name)} 55% 46%)`, color: "#fff" }} aria-hidden="true">{(name.trim()[0] ?? "?").toUpperCase()}</span>;
}

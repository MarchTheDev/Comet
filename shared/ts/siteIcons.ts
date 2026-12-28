import {
  si1password, siAirbnb, siAirtable, siAliexpress, siAnthropic, siApple, siApplearcade, siApplemusic,
  siAppletv, siAppstore, siAsana, siAudible, siAutodesk, siBackblaze, siBandcamp, siBattledotnet,
  siBitwarden, siBluesky, siBookingdotcom, siBrave, siClaude, siClickup, siCloudflare, siCoursera,
  siCrunchyroll, siCursor, siDashlane, siDazn, siDeepl, siDeezer, siDeliveroo, siDigitalocean, siDiscord,
  siDoordash, siDropbox, siDuolingo, siEa, siEbay, siEpicgames, siEtsy, siEvernote, siExpressvpn, siFacebook,
  siFigma, siFitbit, siFramer, siGarmin, siGithub, siGithubcopilot, siGitlab, siGlovo, siGmail, siGodaddy,
  siGoodreads, siGoogle, siGoogledrive, siGooglegemini, siGoogleplay, siGrammarly, siHbo, siHeadspace,
  siHellofresh, siHetzner, siHumblebundle, siIcloud, siIkea, siInstagram, siJetbrains, siJusteat, siKagi,
  siKick, siKofi, siKomoot, siLastdotfm, siLastpass, siLetterboxd, siLinear, siLoom, siLyft, siMailchimp,
  siMastodon, siMax, siMedium, siMega, siMiro, siMistralai, siMubi, siMullvad, siN26, siNamecheap, siNebula,
  siNetflix, siNetlify, siNextcloud, siNordvpn, siNotion, siNvidia, siObsidian, siOrange, siOvh, siPandora,
  siParamountplus, siPatreon, siPaypal, siPeloton, siPerplexity, siPinterest, siPlaystation, siPlex,
  siPocketcasts, siProton, siProtondrive, siProtonmail, siProtonvpn, siRakuten, siRaycast, siReddit,
  siRevolut, siRiotgames, siRoblox, siSetapp, siShopify, siSignal, siSketch, siSkillshare, siSky, siSnapchat,
  siSoundcloud, siSpotify, siSquarespace, siStackoverflow, siSteam, siStrava, siSubstack, siSurfshark,
  siTelegram, siTesla, siThreema, siTidal, siTiktok, siTinder, siTodoist, siTrakt, siTrello, siTuta,
  siTwitch, siUber, siUbereats, siUbisoft, siUdemy, siUnity, siVercel, siViaplay, siVimeo, siVinted,
  siVodafone, siWebflow, siWhatsapp, siWikipedia, siWise, siWix, siWordpress, siX, siYoutube, siYoutubemusic,
  siZalando, siZapier, siZoom,
  type SimpleIcon,
} from "simple-icons";

/** A web address that is safe to show and to take a host name from: http(s), no sign-in part. */
export function siteWebsite(value: string): string | null {
  try { const url = new URL(value.includes("://") ? value : `https://${value}`); if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || !url.hostname || url.hostname.length > 253) return null; return url.href; } catch { return null; }
}
/** Reject IPs and obvious local/reserved names before disclosing a hostname. */
export function siteIconHost(website: string): string | null {
  const safe = siteWebsite(website); if (!safe) return null;
  const host = new URL(safe).hostname.toLowerCase().replace(/\.$/, "");
  const labels = host.split(".");
  if (labels.length < 2 || host.startsWith("[") || /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
      labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
      /\.(?:local|internal|localhost|localdomain|lan|home|arpa|test|invalid|example|onion)$/.test(host)) return null;
  return host;
}
export function faviconUrl(website: string): string | null {
  const host = siteIconHost(website);
  return host ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64` : null;
}

// Locally bundled, so these work offline and need no external request. Each
// brand has the names people give its subscription and the hosts it is at;
// the explicit lists avoid guessing that unrelated sites share a brand.
// A more particular brand comes before the general one ("apple music" before "apple").
const BRANDS: Array<[SimpleIcon, string[], string[]]> = [
  [siGmail, ["gmail"], ["gmail.com", "mail.google.com"]],
  [siYoutubemusic, ["youtube music"], ["music.youtube.com"]],
  [siYoutube, ["youtube", "youtube premium"], ["youtube.com", "youtu.be"]],
  [siGoogledrive, ["google drive"], ["drive.google.com"]],
  [siGooglegemini, ["gemini", "google gemini"], ["gemini.google.com"]],
  [siGoogleplay, ["google play", "play store", "play pass"], ["play.google.com"]],
  [siGoogle, ["google", "google one", "google workspace"], ["google.com"]],
  [siIcloud, ["icloud", "icloud plus"], ["icloud.com"]],
  [siApplemusic, ["apple music"], ["music.apple.com"]],
  [siAppletv, ["apple tv", "apple tv plus"], ["tv.apple.com"]],
  [siApplearcade, ["apple arcade"], []],
  [siAppstore, ["app store"], ["apps.apple.com"]],
  [siApple, ["apple", "apple one", "applecare", "apple care"], ["apple.com"]],
  [siSpotify, ["spotify", "spotify premium"], ["spotify.com"]],
  [siNetflix, ["netflix"], ["netflix.com"]],
  [siHbo, ["hbo"], ["hbo.com"]],
  [siMax, ["hbo max"], ["max.com", "hbomax.com"]],
  [siParamountplus, ["paramount", "paramount plus"], ["paramountplus.com"]],
  [siDazn, ["dazn"], ["dazn.com"]],
  [siCrunchyroll, ["crunchyroll"], ["crunchyroll.com"]],
  [siSky, ["sky", "sky tv", "now tv"], ["sky.com", "sky.it", "nowtv.com", "nowtv.it"]],
  [siMubi, ["mubi"], ["mubi.com"]],
  [siNebula, ["nebula"], ["nebula.tv"]],
  [siViaplay, ["viaplay"], ["viaplay.com"]],
  [siRakuten, ["rakuten", "rakuten tv"], ["rakuten.com", "rakuten.tv"]],
  [siPlex, ["plex", "plex pass"], ["plex.tv"]],
  [siTwitch, ["twitch", "twitch turbo"], ["twitch.tv"]],
  [siKick, ["kick"], ["kick.com"]],
  [siVimeo, ["vimeo"], ["vimeo.com"]],
  [siAudible, ["audible"], ["audible.com", "audible.it", "audible.co.uk", "audible.de"]],
  [siTidal, ["tidal"], ["tidal.com"]],
  [siDeezer, ["deezer"], ["deezer.com"]],
  [siSoundcloud, ["soundcloud"], ["soundcloud.com"]],
  [siBandcamp, ["bandcamp"], ["bandcamp.com"]],
  [siPandora, ["pandora"], ["pandora.com"]],
  [siPocketcasts, ["pocket casts"], ["pocketcasts.com"]],
  [siLastdotfm, ["last fm", "lastfm"], ["last.fm"]],
  [siInstagram, ["instagram"], ["instagram.com"]],
  [siFacebook, ["facebook", "meta"], ["facebook.com", "fb.com"]],
  [siX, ["x premium", "twitter", "twitter blue"], ["x.com", "twitter.com"]],
  [siReddit, ["reddit", "reddit premium"], ["reddit.com"]],
  [siTiktok, ["tiktok"], ["tiktok.com"]],
  [siPinterest, ["pinterest"], ["pinterest.com"]],
  [siSnapchat, ["snapchat", "snapchat plus"], ["snapchat.com"]],
  [siMastodon, ["mastodon"], ["joinmastodon.org"]],
  [siBluesky, ["bluesky"], ["bsky.app"]],
  [siDiscord, ["discord", "discord nitro", "nitro"], ["discord.com", "discord.gg"]],
  [siTelegram, ["telegram", "telegram premium"], ["telegram.org", "t.me"]],
  [siSignal, ["signal"], ["signal.org"]],
  [siWhatsapp, ["whatsapp"], ["whatsapp.com"]],
  [siThreema, ["threema"], ["threema.ch"]],
  [siZoom, ["zoom"], ["zoom.us", "zoom.com"]],
  [siGithub, ["github", "github pro"], ["github.com"]],
  [siGithubcopilot, ["copilot", "github copilot"], []],
  [siGitlab, ["gitlab"], ["gitlab.com"]],
  [siJetbrains, ["jetbrains", "intellij", "webstorm", "pycharm", "rider"], ["jetbrains.com"]],
  [siCursor, ["cursor"], ["cursor.com", "cursor.sh"]],
  [siClaude, ["claude", "claude pro", "claude max"], ["claude.ai"]],
  [siAnthropic, ["anthropic"], ["anthropic.com"]],
  [siPerplexity, ["perplexity"], ["perplexity.ai"]],
  [siMistralai, ["mistral", "le chat"], ["mistral.ai"]],
  [siNotion, ["notion"], ["notion.so", "notion.com"]],
  [siObsidian, ["obsidian", "obsidian sync"], ["obsidian.md"]],
  [siEvernote, ["evernote"], ["evernote.com"]],
  [siTodoist, ["todoist"], ["todoist.com"]],
  [siTrello, ["trello"], ["trello.com"]],
  [siAsana, ["asana"], ["asana.com"]],
  [siClickup, ["clickup"], ["clickup.com"]],
  [siLinear, ["linear"], ["linear.app"]],
  [siAirtable, ["airtable"], ["airtable.com"]],
  [siMiro, ["miro"], ["miro.com"]],
  [siLoom, ["loom"], ["loom.com"]],
  [siRaycast, ["raycast"], ["raycast.com"]],
  [siSetapp, ["setapp"], ["setapp.com"]],
  [siFigma, ["figma"], ["figma.com"]],
  [siFramer, ["framer"], ["framer.com"]],
  [siSketch, ["sketch"], ["sketch.com"]],
  [siWebflow, ["webflow"], ["webflow.com"]],
  [siAutodesk, ["autodesk", "autocad", "fusion 360"], ["autodesk.com"]],
  [siUnity, ["unity"], ["unity.com"]],
  [siGrammarly, ["grammarly"], ["grammarly.com"]],
  [siDeepl, ["deepl"], ["deepl.com"]],
  [siDropbox, ["dropbox"], ["dropbox.com"]],
  [siMega, ["mega"], ["mega.nz", "mega.io"]],
  [siBackblaze, ["backblaze"], ["backblaze.com"]],
  [siNextcloud, ["nextcloud"], ["nextcloud.com"]],
  [siCloudflare, ["cloudflare"], ["cloudflare.com"]],
  [siVercel, ["vercel"], ["vercel.com"]],
  [siNetlify, ["netlify"], ["netlify.com"]],
  [siDigitalocean, ["digitalocean", "digital ocean"], ["digitalocean.com"]],
  [siHetzner, ["hetzner"], ["hetzner.com"]],
  [siOvh, ["ovh", "ovhcloud"], ["ovh.com", "ovhcloud.com"]],
  [siNamecheap, ["namecheap"], ["namecheap.com"]],
  [siGodaddy, ["godaddy"], ["godaddy.com"]],
  [siSquarespace, ["squarespace"], ["squarespace.com"]],
  [siWix, ["wix"], ["wix.com"]],
  [siWordpress, ["wordpress"], ["wordpress.com", "wordpress.org"]],
  [siShopify, ["shopify"], ["shopify.com"]],
  [siMailchimp, ["mailchimp"], ["mailchimp.com"]],
  [siZapier, ["zapier"], ["zapier.com"]],
  [siBitwarden, ["bitwarden"], ["bitwarden.com"]],
  [si1password, ["1password"], ["1password.com"]],
  [siDashlane, ["dashlane"], ["dashlane.com"]],
  [siLastpass, ["lastpass"], ["lastpass.com"]],
  [siProtonvpn, ["proton vpn", "protonvpn"], ["protonvpn.com"]],
  [siProtonmail, ["proton mail", "protonmail"], ["protonmail.com", "mail.proton.me"]],
  [siProtondrive, ["proton drive"], ["drive.proton.me"]],
  [siProton, ["proton", "proton unlimited"], ["proton.me"]],
  [siTuta, ["tuta", "tutanota"], ["tuta.com", "tutanota.com"]],
  [siNordvpn, ["nordvpn", "nord vpn"], ["nordvpn.com"]],
  [siExpressvpn, ["expressvpn", "express vpn"], ["expressvpn.com"]],
  [siSurfshark, ["surfshark"], ["surfshark.com"]],
  [siMullvad, ["mullvad"], ["mullvad.net"]],
  [siKagi, ["kagi"], ["kagi.com"]],
  [siBrave, ["brave"], ["brave.com"]],
  [siStackoverflow, ["stack overflow"], ["stackoverflow.com"]],
  [siSteam, ["steam"], ["steampowered.com", "steamcommunity.com"]],
  [siPlaystation, ["playstation", "playstation plus", "ps plus", "psn"], ["playstation.com"]],
  [siEa, ["ea play", "ea"], ["ea.com"]],
  [siUbisoft, ["ubisoft", "ubisoft plus"], ["ubisoft.com"]],
  [siEpicgames, ["epic games"], ["epicgames.com"]],
  [siRoblox, ["roblox"], ["roblox.com"]],
  [siRiotgames, ["riot games"], ["riotgames.com"]],
  [siBattledotnet, ["battle net", "blizzard", "world of warcraft"], ["battle.net", "blizzard.com"]],
  [siHumblebundle, ["humble bundle", "humble choice"], ["humblebundle.com"]],
  [siNvidia, ["nvidia", "geforce now"], ["nvidia.com"]],
  [siPatreon, ["patreon"], ["patreon.com"]],
  [siKofi, ["ko fi", "kofi"], ["ko-fi.com"]],
  [siMedium, ["medium"], ["medium.com"]],
  [siSubstack, ["substack"], ["substack.com"]],
  [siLetterboxd, ["letterboxd"], ["letterboxd.com"]],
  [siGoodreads, ["goodreads"], ["goodreads.com"]],
  [siTrakt, ["trakt"], ["trakt.tv"]],
  [siDuolingo, ["duolingo", "super duolingo"], ["duolingo.com"]],
  [siCoursera, ["coursera"], ["coursera.org"]],
  [siUdemy, ["udemy"], ["udemy.com"]],
  [siSkillshare, ["skillshare"], ["skillshare.com"]],
  [siHeadspace, ["headspace"], ["headspace.com"]],
  [siStrava, ["strava"], ["strava.com"]],
  [siPeloton, ["peloton"], ["onepeloton.com"]],
  [siFitbit, ["fitbit", "fitbit premium"], ["fitbit.com"]],
  [siGarmin, ["garmin"], ["garmin.com"]],
  [siKomoot, ["komoot"], ["komoot.com"]],
  [siTinder, ["tinder"], ["tinder.com"]],
  [siPaypal, ["paypal"], ["paypal.com"]],
  [siRevolut, ["revolut"], ["revolut.com"]],
  [siWise, ["wise"], ["wise.com"]],
  [siN26, ["n26"], ["n26.com"]],
  [siEbay, ["ebay"], ["ebay.com"]],
  [siEtsy, ["etsy"], ["etsy.com"]],
  [siAliexpress, ["aliexpress"], ["aliexpress.com"]],
  [siZalando, ["zalando", "zalando plus"], ["zalando.com", "zalando.it", "zalando.de"]],
  [siIkea, ["ikea"], ["ikea.com"]],
  [siVinted, ["vinted"], ["vinted.com", "vinted.it"]],
  [siAirbnb, ["airbnb"], ["airbnb.com"]],
  [siBookingdotcom, ["booking", "booking com"], ["booking.com"]],
  [siUber, ["uber", "uber one"], ["uber.com"]],
  [siUbereats, ["uber eats"], ["ubereats.com"]],
  [siDeliveroo, ["deliveroo", "deliveroo plus"], ["deliveroo.com", "deliveroo.it", "deliveroo.co.uk"]],
  [siGlovo, ["glovo", "glovo prime"], ["glovoapp.com"]],
  [siJusteat, ["just eat"], ["just-eat.com", "justeat.it", "just-eat.co.uk"]],
  [siDoordash, ["doordash", "dashpass"], ["doordash.com"]],
  [siHellofresh, ["hellofresh", "hello fresh"], ["hellofresh.com", "hellofresh.it"]],
  [siLyft, ["lyft"], ["lyft.com"]],
  [siVodafone, ["vodafone"], ["vodafone.com", "vodafone.it"]],
  [siOrange, ["orange"], ["orange.com", "orange.fr"]],
  [siTesla, ["tesla"], ["tesla.com"]],
  [siWikipedia, ["wikipedia", "wikimedia"], ["wikipedia.org"]],
];
const brands: Array<[string[], SimpleIcon]> = BRANDS.filter(([, , domains]) => domains.length).map(([icon, , domains]) => [domains, icon]);

const plainName = (name: string) => name.toLowerCase().replace(/\+/g, " plus ").replace(/&/g, " and ").normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();
/**
 * The bundled mark of a brand named in a subscription ("Netflix", "Spotify
 * Family", "YouTube Premium"). The name has to contain the brand as whole
 * words, and the longest name that fits wins, so "Apple Music" is not Apple.
 */
export function brandIconForName(name: string): SimpleIcon | null {
  const plain = ` ${plainName(name)} `;
  if (plain.trim().length < 1) return null;
  let best: SimpleIcon | null = null, length = 0;
  for (const [icon, names] of BRANDS) {
    for (const candidate of names) {
      if (candidate.length > length && plain.includes(` ${candidate} `)) { best = icon; length = candidate.length; }
    }
  }
  return best;
}

/**
 * Well-known services Comet has no mark for, and where they live, so that
 * their own icon can be asked for by host name when icons online are allowed.
 */
const SITES: Array<[string[], string]> = [
  [["amazon prime", "prime video", "amazon"], "amazon.com"], [["disney plus", "disney"], "disneyplus.com"],
  [["microsoft 365", "office 365", "microsoft", "onedrive", "office"], "microsoft.com"], [["xbox", "game pass"], "xbox.com"],
  [["nintendo", "nintendo switch online"], "nintendo.com"], [["adobe", "creative cloud", "photoshop", "lightroom"], "adobe.com"],
  [["chatgpt", "openai"], "openai.com"], [["canva"], "canva.com"], [["linkedin"], "linkedin.com"], [["slack"], "slack.com"],
  [["hulu"], "hulu.com"], [["kindle", "kindle unlimited"], "amazon.com"], [["minecraft"], "minecraft.net"],
  [["fastmail"], "fastmail.com"], [["storytel"], "storytel.com"], [["kobo"], "kobo.com"], [["qobuz"], "qobuz.com"],
  [["tim"], "tim.it"], [["iliad"], "iliad.it"], [["fastweb"], "fastweb.it"], [["enel"], "enel.it"], [["eni", "plenitude"], "eniplenitude.com"],
  [["trenitalia"], "trenitalia.com"], [["italo"], "italotreno.it"], [["flixbus"], "flixbus.com"], [["temu"], "temu.com"],
  [["zwift"], "zwift.com"], [["calm"], "calm.com"], [["bumble"], "bumble.com"], [["wolt"], "wolt.com"], [["pcloud"], "pcloud.com"],
  // Debrid and seedbox services: no mark of their own in Comet, and no
  // favicon either — but their hosts are known, and the icon services above
  // draw marks for them (TorBox among them), so they get their own sign now.
  [["torbox", "tor box"], "torbox.app"], [["real debrid", "realdebrid"], "real-debrid.com"],
  [["all debrid", "alldebrid"], "alldebrid.com"], [["put io", "putio"], "put.io"],
  [["premiumize"], "premiumize.me"], [["easynews"], "easynews.com"],
  [["windtre", "wind tre", "very mobile"], "windtre.it"], [["poste italiane", "postepay", "poste"], "poste.it"],
  [["ho mobile", "homobile"], "ho-mobile.it"], [["fastweb nexx"], "fastweb.it"],
];
/** Where a subscription's own icon can be asked for: the address given, or the known home of a named service. */
export function siteForName(name: string, website = ""): string {
  if (website.trim() && siteWebsite(website.trim())) return website.trim();
  const plain = ` ${plainName(name)} `;
  let best = "", length = 0;
  for (const [names, site] of SITES) for (const candidate of names) if (candidate.length > length && plain.includes(` ${candidate} `)) { best = site; length = candidate.length; }
  return best;
}

export type SiteIconSource =
  | { kind: "local"; icon: SimpleIcon }
  | { kind: "brandfetch" | "dashboard" | "duckduckgo" | "google"; url: string; referrerPolicy: "origin" | "no-referrer" };

/**
 * The Dashboard Icons slug for a host: the service's own name as the
 * registrable label of its domain (torbox.app → "torbox", youtube.com →
 * "youtube"). Dashboard Icons (homarr-labs) carries a drawn brand mark for
 * thousands of services — including ones with no bundled logo and no useful
 * favicon, TorBox among them — as an SVG where one exists and a PNG where
 * that is all there is. A slug that is not carried simply fails to load and
 * the next source takes over, like any other provider here.
 */
export function dashboardSlug(host: string): string | null {
  const labels = host.split(".");
  if (labels.length < 2) return null;
  let label = labels[labels.length - 2];
  // youtube.co.uk & friends: the service name sits one label further left.
  if (labels[labels.length - 1].length === 2 && ["co", "com", "org", "net", "ac", "gov", "edu"].includes(label) && labels.length >= 3) {
    label = labels[labels.length - 3];
  }
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label) ? label : null;
}

// This identifier is public, project-owned configuration, not a user secret.
// In tests or source builds import.meta.env may be absent.
const configuredClientId = import.meta.env?.VITE_BRANDFETCH_CLIENT_ID ?? "";

/** Ordered fallbacks; only the hostname from the website is included. */
export function siteIconSources(website: string, clientId = configuredClientId): SiteIconSource[] {
  const host = siteIconHost(website); if (!host) return [];
  const sources: SiteIconSource[] = [];
  // Brandfetch requires a client ID and an origin-bearing Referer, and must be
  // hotlinked. A 404 explicitly lets the next provider/local icon take over.
  if (/^[a-zA-Z0-9_-]{1,200}$/.test(clientId)) {
    sources.push({ kind: "brandfetch", url: `https://cdn.brandfetch.io/domain/${encodeURIComponent(host)}/w/64/h/64/fallback/404/icon?c=${encodeURIComponent(clientId)}`, referrerPolicy: "origin" });
  }
  const local = brands.find(([domains]) => domains.some((domain) => host === domain || host.endsWith(`.${domain}`)))?.[1];
  if (local) sources.push({ kind: "local", icon: local });
  const slug = dashboardSlug(host);
  if (slug) {
    sources.push({ kind: "dashboard", url: `https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/${slug}.svg`, referrerPolicy: "no-referrer" });
    sources.push({ kind: "dashboard", url: `https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/${slug}.png`, referrerPolicy: "no-referrer" });
  }
  sources.push({ kind: "duckduckgo", url: `https://icons.duckduckgo.com/ip3/${encodeURIComponent(host)}.ico`, referrerPolicy: "no-referrer" });
  const google = faviconUrl(website);
  if (google) sources.push({ kind: "google", url: google, referrerPolicy: "no-referrer" });
  return sources;
}

export const brandfetchConfigured = /^[a-zA-Z0-9_-]{1,200}$/.test(configuredClientId);

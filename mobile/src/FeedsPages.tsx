/**
 * Feeds: the sites a workspace follows, their articles, and one article to
 * read. Which feeds are followed travels with the workspace; the articles are
 * fetched by this device, and what was read or saved is remembered here.
 */
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { normalizeFeedUrl } from "../../shared/ts/feedAddress";
import { useApp, type AppState } from "./App";
import { SiteIcon } from "./SiteIcon";
import { NOTHING_KEPT, articleBlocks, fetchFeed, marked, readKept, saveKept, withFetched, withoutOthers, type Block, type Kept, type Run } from "./feedReader";
import { Icon, More as Art } from "./icons";
import { NoWorkspace, WorkspaceChoice } from "./ListPages";
import { whenText } from "./paths";
import { readFeeds, removeFeed, saveFeed, type Feed } from "./stores";
import { ChoiceSheet, ConfirmSheet, Empty, Fab, Header, IconButton, NameSheet, Sheet, TextField, Tile, hueOf } from "./ui";

// --- what this device has fetched: one copy in memory for the three pages that show it -------------------------------------
interface Shelf { kept: Map<string, Kept>; busy: Set<string>; problems: Map<string, string> }
const shelves = new WeakMap<object, Shelf>();
const NO_STORE = {};
let version = 0;
const listeners = new Set<() => void>();
const changed = () => { version += 1; for (const listener of [...listeners]) listener(); };
function shelf(): Shelf {
  let home: object = NO_STORE;
  try { if (typeof localStorage !== "undefined") home = localStorage; } catch { /* no storage: it is remembered until the app closes */ }
  let found = shelves.get(home);
  if (!found) { found = { kept: new Map(), busy: new Set(), problems: new Map() }; shelves.set(home, found); }
  return found;
}
function keptOf(workspace: string): Kept {
  if (!workspace) return NOTHING_KEPT;
  const mine = shelf();
  let kept = mine.kept.get(workspace);
  if (!kept) { kept = readKept(workspace); mine.kept.set(workspace, kept); }
  return kept;
}
function keep(workspace: string, change: (kept: Kept) => Kept): void {
  const held = keptOf(workspace), next = change(held);
  if (next === held) return;
  shelf().kept.set(workspace, next);
  saveKept(workspace, next);
  changed();
}
const mark = (workspace: string, id: string) => `${workspace}\n${id}`;
/** Draws the page again whenever what was fetched, read or saved changes. */
function useShelf(): Shelf {
  useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => version);
  return shelf();
}

/** Fetch these feeds again, a few at a time. A feed that fails keeps what it had; why it failed is shown beside it. */
async function refresh(app: Pick<AppState, "device">, workspace: string, feeds: readonly string[]): Promise<void> {
  const mine = shelf();
  const waiting = feeds.filter((feed) => !mine.busy.has(mark(workspace, feed)));
  if (!waiting.length) return;
  for (const feed of waiting) mine.busy.add(mark(workspace, feed));
  changed();
  const one = async (feed: string) => {
    try {
      const fetched = await fetchFeed(app.device, feed);
      // the articles stay under the address the feed is followed by, also when the site answered from another
      keep(workspace, (kept) => withFetched(kept, feed, fetched.feed.articles.map((article) => ({ ...article, feed })), Date.now()));
      mine.problems.delete(mark(workspace, feed));
    } catch (failure) { mine.problems.set(mark(workspace, feed), failure instanceof Error ? failure.message : "It couldn't be fetched."); }
    mine.busy.delete(mark(workspace, feed));
    changed();
  };
  const queue = [...waiting];
  await Promise.all(Array.from({ length: Math.min(3, queue.length) }, async () => { for (let feed = queue.shift(); feed; feed = queue.shift()) await one(feed); }));
}
const STALE = 30 * 60_000;

function useFeeds(): { workspace: string; feeds: Feed[] | null } {
  const app = useApp();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const feeds = useMemo(() => (app.workspace ? readFeeds(app.workspace) : []), [app.workspace, app.marksVersion]);
  return { workspace: app.workspace, feeds };
}
const hostOf = (address: string) => { try { return new URL(address).hostname.replace(/^www\./, ""); } catch { return address; } };
const ALL = "", SAVED = "saved";

// --- the feeds of the workspace ----------------------------------------------------------------------------------------------
export function FeedsPage() {
  const app = useApp();
  const { workspace, feeds } = useFeeds();
  const mine = useShelf();
  const kept = keptOf(workspace);
  const [sheet, setSheet] = useState<{ kind: "add" } | { kind: "more" | "rename" | "remove"; feed: Feed } | null>(null);
  const read = useMemo(() => new Set(kept.read), [kept.read]);
  const unread = (feed?: string) => kept.articles.filter((article) => (feed === undefined || article.feed === feed) && !read.has(article.id)).length;
  const addresses = (feeds ?? []).map((feed) => feed.url);
  const wanted = addresses.join("\n");
  // Opening the page fetches what has not been fetched for a while; articles of feeds no longer followed are let go.
  useEffect(() => {
    if (!workspace || feeds === null) return;
    const list = wanted ? wanted.split("\n") : [];
    keep(workspace, (held) => withoutOthers(held, list));
    const now = Date.now(), held = keptOf(workspace);
    void refresh(app, workspace, list.filter((feed) => now - (held.fetched[feed] ?? 0) > STALE));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace, wanted, feeds === null]);
  const busy = addresses.some((feed) => mine.busy.has(mark(workspace, feed)));
  const openList = (feed: string) => app.go({ kind: "articles", feed });
  const shownList = app.nav.lists.find((route) => route.kind === "articles")?.feed;
  return (
    <>
      <Header title="Feeds" large>
        <WorkspaceChoice />
        {addresses.length ? <IconButton label={busy ? "Fetching the feeds" : "Fetch the feeds again"} onClick={() => void refresh(app, workspace, addresses)}><span className={busy ? "spin" : undefined}>{Art.refresh()}</span></IconButton> : null}
      </Header>
      <div className="scroll has-fab">
        {!workspace ? <NoWorkspace what="Feeds" /> : feeds === null ? <p className="problem" role="alert">The feeds of this workspace couldn't be read just now.</p> : feeds.length === 0 ? (
          <Empty title="No feeds yet" text="Follow a site by its address: Comet finds its feed and brings its articles here. The feeds you follow are the same on every device this workspace syncs with.">
            <button type="button" className="button is-main" onClick={() => setSheet({ kind: "add" })}>Follow a site</button>
          </Empty>
        ) : (
          <>
            <ul className="rows">
              <FeedRow icon={<Tile tone="accent">{Art.inbox()}</Tile>} title="All articles" meta={`${kept.articles.length} fetched`} count={unread()} selected={app.wide && shownList === ALL} onOpen={() => openList(ALL)} />
              <FeedRow icon={<Tile tone="amber">{Art.bookmark(true)}</Tile>} title="Saved" meta="Kept until you let them go" count={0} tally={kept.saved.length} selected={app.wide && shownList === SAVED} onOpen={() => openList(SAVED)} />
            </ul>
            <h2 className="section">Following</h2>
            <ul className="rows">
              {feeds.map((feed) => {
                const problem = mine.problems.get(mark(workspace, feed.url));
                return <FeedRow key={feed.url} icon={<SiteIcon name={feed.name || hostOf(feed.url)} website={feed.siteUrl || feed.url} online={app.settings.iconsOnline} hue={hueOf(feed.name || feed.url)} />} title={feed.name || hostOf(feed.url)} meta={problem ?? hostOf(feed.url)} failed={!!problem} count={unread(feed.url)} selected={app.wide && shownList === feed.url} onOpen={() => openList(feed.url)} onMore={() => setSheet({ kind: "more", feed })} />;
              })}
            </ul>
          </>
        )}
      </div>
      {workspace && feeds?.length ? <Fab label="Follow a site" onClick={() => setSheet({ kind: "add" })}>{Icon.plus()}</Fab> : null}
      {sheet?.kind === "add" ? <AddFeedSheet workspace={workspace} taken={addresses} onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === "more" ? (
        <ChoiceSheet title={sheet.feed.name || hostOf(sheet.feed.url)} onClose={() => setSheet(null)} choices={[
          { label: "Mark all as read", icon: Icon.check(), run: () => keep(workspace, (held) => ({ ...held, read: [...new Set([...held.read, ...held.articles.filter((article) => article.feed === sheet.feed.url).map((article) => article.id)])] })) },
          { label: "Rename", icon: Icon.edit(), run: () => setSheet({ kind: "rename", feed: sheet.feed }) },
          { label: "Stop following", icon: Icon.close(), danger: true, run: () => setSheet({ kind: "remove", feed: sheet.feed }) },
        ]} />
      ) : null}
      {sheet?.kind === "rename" ? (
        <NameSheet title="Rename the feed" label="Name" action="Rename" initial={sheet.feed.name} onClose={() => setSheet(null)} check={(name) => (name.length > 120 ? "That name is too long." : "")}
          submit={async (name) => { if (!saveFeed(workspace, { ...sheet.feed, name })) throw new Error("That couldn't be kept just now."); app.dataChanged(workspace, "feeds"); }} />
      ) : null}
      {sheet?.kind === "remove" ? (
        <ConfirmSheet title={`Stop following "${sheet.feed.name || hostOf(sheet.feed.url)}"?`} text="Its articles are removed from this device, the saved ones too. It is no longer followed on any device this workspace syncs with." action="Stop following" danger onClose={() => setSheet(null)}
          run={async () => { if (!removeFeed(workspace, sheet.feed.url)) throw new Error("That couldn't be done just now."); app.dataChanged(workspace, "feeds"); }} />
      ) : null}
    </>
  );
}

function FeedRow({ icon, title, meta, count, tally, selected, failed, onOpen, onMore }: { icon: ReactNode; title: string; meta: string; count: number; tally?: number; selected?: boolean; failed?: boolean; onOpen: () => void; onMore?: () => void }) {
  return (
    <li className={selected ? "row is-selected" : "row"}>
      <button type="button" className="row-main" onClick={onOpen}>
        <span className="row-icon">{icon}</span>
        <span className="row-text"><span className="row-title">{title}</span><span className={failed ? "row-meta is-failed" : "row-meta"}>{meta}</span></span>
        {count ? <span className="count" aria-label={`${count} not read`}>{count > 99 ? "99+" : count}</span> : tally ? <span className="count is-quiet">{tally}</span> : null}
      </button>
      {onMore ? <button type="button" className="row-more" onClick={onMore} aria-label={`More for ${title}`}>{Icon.more()}</button> : null}
    </li>
  );
}

function AddFeedSheet({ workspace, taken, onClose }: { workspace: string; taken: readonly string[]; onClose: () => void }) {
  const app = useApp();
  const [address, setAddress] = useState("");
  const [problem, setProblem] = useState(""), [busy, setBusy] = useState(false);
  const go = async () => {
    const wanted = normalizeFeedUrl(address);
    if (!wanted) { setProblem("That is not a web address. Try the site's address, like example.com."); return; }
    setBusy(true);
    try {
      const found = await fetchFeed(app.device, wanted);
      const url = normalizeFeedUrl(found.url) ?? wanted;
      if (taken.includes(url)) throw new Error("This workspace already follows that feed.");
      if (!saveFeed(workspace, { url, name: found.feed.title || hostOf(url), siteUrl: found.feed.siteUrl, color: "" })) throw new Error("The feed couldn't be kept just now.");
      keep(workspace, (kept) => withFetched(kept, url, found.feed.articles.map((article) => ({ ...article, feed: url })), Date.now()));
      app.dataChanged(workspace, "feeds");
      onClose();
      app.go({ kind: "articles", feed: url });
    } catch (failure) { setProblem(failure instanceof Error ? failure.message : "That didn't work."); setBusy(false); }
  };
  return (
    <Sheet title="Follow a site" onClose={onClose}>
      {/* The address is checked here, not by the system: "example.com" is a good enough address for a person to type. */}
      <form className="form" noValidate onSubmit={(event) => { event.preventDefault(); void go(); }}>
        <TextField label="Address of the site, or of its feed" value={address} onChange={(value) => { setAddress(value); setProblem(""); }} inputMode="url" placeholder="example.com" autoFocus />
        <p className="hint">Comet looks for the feed the site offers (RSS, Atom or JSON Feed).</p>
        {problem ? <p className="problem" role="alert">{problem}</p> : null}
        <div className="form-actions">
          <button type="button" className="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="button is-main" disabled={busy || !address.trim()}>{busy ? "Looking…" : "Follow"}</button>
        </div>
      </form>
    </Sheet>
  );
}

// --- the articles of one feed, of all of them, or the saved ones ---------------------------------------------------------------
export function ArticlesPage({ feed }: { feed: string }) {
  const app = useApp();
  const { workspace, feeds } = useFeeds();
  const mine = useShelf();
  const kept = keptOf(workspace);
  const names = useMemo(() => new Map((feeds ?? []).map((item) => [item.url, item.name || hostOf(item.url)])), [feeds]);
  const read = useMemo(() => new Set(kept.read), [kept.read]);
  const saved = useMemo(() => new Set(kept.saved), [kept.saved]);
  const shown = useMemo(() => kept.articles.filter((article) => (feed === SAVED ? saved.has(article.id) : feed === ALL ? names.has(article.feed) : article.feed === feed)).sort((a, b) => b.date - a.date), [kept.articles, feed, saved, names]);
  const title = feed === ALL ? "All articles" : feed === SAVED ? "Saved" : names.get(feed) ?? hostOf(feed);
  const which = feed === ALL || feed === SAVED ? [...names.keys()] : [feed];
  const busy = which.some((address) => mine.busy.has(mark(workspace, address)));
  const problem = feed !== ALL && feed !== SAVED ? mine.problems.get(mark(workspace, feed)) : undefined;
  const unread = shown.filter((article) => !read.has(article.id));
  const open = app.nav.detail?.kind === "article" ? app.nav.detail.id : "";
  const now = Date.now();
  return (
    <>
      <Header title={title} subtitle={unread.length ? `${unread.length} not read` : undefined} onBack={app.goBack}>
        {unread.length ? <IconButton label="Mark all as read" onClick={() => keep(workspace, (held) => ({ ...held, read: [...new Set([...held.read, ...shown.map((article) => article.id)])] }))}>{Icon.check()}</IconButton> : null}
        {feed !== SAVED ? <IconButton label={busy ? "Fetching" : "Fetch again"} onClick={() => void refresh(app, workspace, which)}><span className={busy ? "spin" : undefined}>{Art.refresh()}</span></IconButton> : null}
      </Header>
      <div className="scroll">
        {problem ? <p className="problem" role="alert">{problem}</p> : null}
        {shown.length === 0 ? <Empty title={busy ? "Fetching…" : feed === SAVED ? "Nothing saved" : "No articles"} text={busy ? undefined : feed === SAVED ? "Save an article with the bookmark at its top, and it stays here." : "Nothing has been fetched from here yet."} /> : (
          <ul className="articles">
            {shown.map((article) => (
              <li key={article.id}>
                <button type="button" className={`article${read.has(article.id) ? " is-read" : ""}${app.wide && open === article.id ? " is-selected" : ""}`} onClick={() => app.open({ kind: "article", id: article.id })}>
                  <span className="article-source">{feed === ALL || feed === SAVED ? `${names.get(article.feed) ?? hostOf(article.feed)} · ` : ""}{article.date ? whenText(article.date, now) : ""}{saved.has(article.id) ? <span className="article-saved" aria-label="Saved">{Art.bookmark(true)}</span> : null}</span>
                  <span className="article-title row-title">{article.title}</span>
                  {article.summary ? <span className="article-summary">{article.summary}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

// --- one article -------------------------------------------------------------------------------------------------------------------
export function ArticlePage({ id }: { id: string }) {
  const app = useApp();
  const { workspace, feeds } = useFeeds();
  useShelf();
  const kept = keptOf(workspace);
  const article = kept.articles.find((item) => item.id === id);
  const [sheet, setSheet] = useState<{ kind: "more" } | { kind: "link"; address: string } | null>(null);
  const isSaved = kept.saved.includes(id);
  // Reading it is what marks it read.
  useEffect(() => { if (article && !keptOf(workspace).read.includes(id)) keep(workspace, (held) => ({ ...held, read: marked(held.read, id, true) })); }, [workspace, id, !!article]); // eslint-disable-line react-hooks/exhaustive-deps
  const blocks = useMemo(() => (article ? articleBlocks(article.html, article.link || article.feed) : []), [article]);
  const copy = useCallback((address: string) => { void navigator.clipboard?.writeText(address).then(() => app.say("The address was copied."), () => app.say("It couldn't be copied.")); }, [app]);
  if (!article) return <><Header title="Article" onBack={app.closeDetail} /><Empty title="This article is no longer here" text="Its feed was removed, or it grew too old to be kept." /></>;
  const source = feeds?.find((feed) => feed.url === article.feed)?.name || hostOf(article.feed);
  // The picture a feed gives beside an article is shown first, unless the article starts with a picture itself.
  const lead = article.image && blocks[0]?.kind !== "image" ? article.image : "";
  return (
    <>
      <Header title={source} onBack={app.closeDetail}>
        <IconButton label={isSaved ? "Saved. Let it go" : "Save"} active={isSaved} onClick={() => keep(workspace, (held) => ({ ...held, saved: marked(held.saved, id, !isSaved) }))}>{Art.bookmark(isSaved)}</IconButton>
        <IconButton label="More" onClick={() => setSheet({ kind: "more" })}>{Icon.more()}</IconButton>
      </Header>
      <div className="scroll note-scroll">
        <article className="note-reading reading">
          <p className="reading-source">{[source, article.date ? new Intl.DateTimeFormat(undefined, { dateStyle: "long" }).format(article.date) : ""].filter(Boolean).join(" · ")}</p>
          <h1>{article.title}</h1>
          {lead ? <WebPicture src={lead} alt="" referer={article.link} /> : null}
          {blocks.length ? blocks.map((block, index) => <BlockView key={index} block={block} referer={article.link} onLink={(address) => setSheet({ kind: "link", address })} />) : <p>{article.summary || "The feed carries only the title of this article."}</p>}
          {article.link ? (
            <div className="reading-end">
              <p className="hint">{blocks.length ? "Feeds often carry only part of an article." : "The feed carries only the beginning."} The whole article is on the site.</p>
              <button type="button" className="button" onClick={() => copy(article.link)}>{Art.link()} Copy the address</button>
            </div>
          ) : null}
        </article>
      </div>
      {sheet?.kind === "more" ? (
        <ChoiceSheet title={article.title} onClose={() => setSheet(null)} choices={[
          ...(article.link ? [{ label: "Copy the address", icon: Art.link(), run: () => copy(article.link) }] : []),
          { label: "Mark as not read", icon: Art.inbox(), run: () => { keep(workspace, (held) => ({ ...held, read: marked(held.read, id, false) })); app.closeDetail(); } },
        ]} />
      ) : null}
      {sheet?.kind === "link" ? (
        <Sheet title="Link" onClose={() => setSheet(null)}>
          <div className="form">
            <p className="link-address">{sheet.address}</p>
            <div className="form-actions"><button type="button" className="button is-main" onClick={() => { copy(sheet.address); setSheet(null); }}>Copy the address</button></div>
          </div>
        </Sheet>
      ) : null}
    </>
  );
}

function Runs({ runs, onLink }: { runs: Run[]; onLink: (address: string) => void }) {
  return (
    <>
      {runs.map((run, index) => {
        let piece: ReactNode = run.text;
        if (run.code) piece = <code>{piece}</code>;
        if (run.italic) piece = <em>{piece}</em>;
        if (run.bold) piece = <strong>{piece}</strong>;
        return run.href ? <button key={index} type="button" className="note-link" onClick={() => onLink(run.href!)}>{piece}</button> : <span key={index}>{piece}</span>;
      })}
    </>
  );
}
function BlockView({ block, referer, onLink }: { block: Block; referer: string; onLink: (address: string) => void }) {
  if (block.kind === "rule") return <hr />;
  if (block.kind === "pre") return <pre><code>{block.text}</code></pre>;
  if (block.kind === "image") return <WebPicture src={block.src} alt={block.alt} referer={referer} />;
  const inside = <Runs runs={block.runs} onLink={onLink} />;
  const body = block.level === 2 ? <h2>{inside}</h2> : block.level === 3 ? <h3>{inside}</h3> : block.level === 4 ? <h4>{inside}</h4> : block.bullet ? <p className="reading-item"><span aria-hidden="true">{block.bullet}</span><span>{inside}</span></p> : <p>{inside}</p>;
  return block.quote ? <blockquote>{body}</blockquote> : body;
}

/** A picture from the web. The device fetches it, so the site is asked only for public addresses; one that can't be had is left out. */
const pictures = new Map<string, Promise<string>>();
function WebPicture({ src, alt, referer }: { src: string; alt: string; referer: string }) {
  const app = useApp();
  const [shown, setShown] = useState("");
  useEffect(() => {
    let alive = true;
    let asked = pictures.get(src);
    if (!asked) { asked = app.device.fetchImage(src, referer || undefined); pictures.set(src, asked); if (pictures.size > 60) pictures.delete(pictures.keys().next().value as string); }
    asked.then((address) => { if (alive) setShown(address); }, () => undefined);
    return () => { alive = false; };
  }, [src, referer, app.device]);
  return shown ? <img className="note-picture" src={shown} alt={alt} /> : null;
}

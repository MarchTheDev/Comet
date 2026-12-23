/** Settings: how the app looks and behaves, where the files are, and which version this is. */
import { APP_VERSION } from "virtual:comet-mobile-version";
import { useApp } from "./App";
import { Icon } from "./icons";
import { NOTE_SIZES, THEMES, type Settings, type StartPart } from "./settings";
import { Header, SelectField, Switch } from "./ui";

/** The few colours a theme is shown by in the list: its page, its panel, its text and its accent. */
export const THEME_LOOKS: Record<string, [string, string, string, string]> = {
  light: ["#eef2f5", "#ffffff", "#25394a", "#4f7d99"],
  dark: ["#0e141a", "#18212a", "#e4ecf0", "#8fbdd2"],
  emerald: ["#0e1b19", "#152723", "#e0f0e8", "#7acaa0"],
  rubellite: ["#20171c", "#2c1c25", "#f3e4eb", "#e49ab9"],
  navy: ["#101725", "#19263a", "#e2ebf9", "#8bb7ec"],
  "0807-light": ["#f6f8fc", "#fff", "#333f5c", "#e25c5c"],
  "0807-dark": ["#1d2331", "#262e42", "#e9edf6", "#f0837c"],
  sakura: ["#f4d3e0", "#fdeef4", "#38222e", "#cc2f6b"],
  matcha: ["#dce8c2", "#f2f7e2", "#22301b", "#47701f"],
  ember: ["#201a17", "#2b231e", "#f2e7dd", "#f08c4a"],
  gothic: ["#14101c", "#1d1729", "#e6dff2", "#b34a75"],
  frog: ["#111a10", "#1a2618", "#eaf3e2", "#72c14e"],
  nightjar: ["#07080d", "#10131c", "#e6efff", "#00a3e8"],
  onyx: ["#050505", "#0e0e0e", "#e9e6df", "#d8cfbc"],
};

const STARTS: ReadonlyArray<{ id: StartPart; label: string }> = [{ id: "home", label: "Home" }, { id: "notes", label: "Workspaces" }, { id: "feeds", label: "Feeds" }, { id: "calendar", label: "Calendar" }, { id: "tools", label: "Tools" }];

export function SettingsPage() {
  const app = useApp();
  const { settings } = app;
  const set = (change: Partial<Settings>) => app.changeSettings(change);
  const apple = /iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent);
  return (
    <>
      <Header title="Settings" onBack={app.closeDetail} />
      <div className="scroll">
        <h2 className="section">Theme</h2>
        <div className="themes" role="radiogroup" aria-label="Theme">
          {THEMES.map((theme) => {
            const look = THEME_LOOKS[theme.id];
            return (
              <button key={theme.id} type="button" role="radio" aria-checked={settings.theme === theme.id} className={settings.theme === theme.id ? "theme is-on" : "theme"} onClick={() => set({ theme: theme.id })}>
                {look
                  ? <span className="theme-look" style={{ background: look[0] }}><i style={{ background: look[1] }}><b style={{ background: look[2] }} /><b style={{ background: look[3] }} /></i></span>
                  : <span className="theme-look is-both"><i><b /><b /></i></span>}
                <span className="theme-name">{theme.label}<small>{theme.hint}</small></span>
                {settings.theme === theme.id ? <span className="theme-check">{Icon.check()}</span> : null}
              </button>
            );
          })}
        </div>

        <h2 className="section">Home</h2>
        <div className="card">
          <div className="setting"><div><strong>The Matterhorn</strong><small>The mountain at the top of Home.</small></div><Switch label="The Matterhorn at the top of Home" on={settings.mountain} onChange={(mountain) => set({ mountain })} /></div>
          <SelectField label="Comet opens on" value={settings.start} onChange={(start) => set({ start: start as StartPart })} options={STARTS} />
        </div>

        <h2 className="section">Notes</h2>
        <div className="card">
          <div className="field"><span>Size of a note's text</span>
            <div className="segments" role="radiogroup" aria-label="Size of a note's text">
              {NOTE_SIZES.map((size) => <button key={size} type="button" role="radio" aria-checked={settings.noteSize === size} className={settings.noteSize === size ? "segment is-on" : "segment"} onClick={() => set({ noteSize: size })}>{size === 15 ? "Small" : size === 17 ? "Normal" : size === 19 ? "Large" : "Larger"}</button>)}
            </div>
            <p className="size-sample" style={{ fontSize: settings.noteSize }}>A note reads like this.</p>
          </div>
          <div className="setting"><div><strong>Open notes ready to write</strong><small>Otherwise a note opens to be read, and "Edit" lets you write. An empty note always opens ready to write.</small></div><Switch label="Open notes ready to write" on={settings.writeFirst} onChange={(writeFirst) => set({ writeFirst })} /></div>
        </div>

        <h2 className="section">Icons and moving about</h2>
        <div className="card">
          <div className="setting"><div><strong>Icons of websites</strong><small>Feeds and subscriptions show the icon of their site. To get it, the name of the site (nothing else) is sent to an icon service. Off, they show a letter; the logos of well-known brands are part of the app and need no connection.</small></div><Switch label="Icons of websites" on={settings.iconsOnline} onChange={(iconsOnline) => set({ iconsOnline })} /></div>
          <div className="setting"><div><strong>Swipe from the left edge to go back</strong><small>{apple ? "As in other apps on an iPhone or iPad. The page follows your finger, like theirs." : "Android's own back gesture and button work either way; this adds the iPhone's edge swipe too."}</small></div><Switch label="Swipe from the left edge to go back" on={settings.swipeBack} onChange={(swipeBack) => set({ swipeBack })} /></div>
          <div className="setting"><div><strong>Show a back button</strong><small>Off on a phone, so going back is the system's own gesture or button, as in other apps. On a tablet the button is always there. Turn this on to bring the arrow back on a phone too.</small></div><Switch label="Show a back button" on={settings.showBackButton} onChange={(showBackButton) => set({ showBackButton })} /></div>
          <div className="setting"><div><strong>Animations</strong><small>Pages slide and fade as you move about, and sheets rise from the bottom. Off leaves every movement out, whatever the system setting says.</small></div><Switch label="Animations" on={settings.animations} onChange={(animations) => set({ animations })} /></div>
        </div>

        <h2 className="section">Where your files are</h2>
        <div className="card">
          {app.device.sample
            ? <p>This is a preview in a browser: the sample notes are kept in this browser only.</p>
            : apple
              ? <p>Your workspaces are ordinary folders in Comet's own space on this device. The Files app shows them under <strong>On My iPhone</strong> (or iPad), in <strong>Comet</strong>.</p>
              : <p>Your workspaces are ordinary folders in Comet's own space on this device. With the device connected to a computer they are in <strong>Android › data › com.comet.mobile › files › Documents</strong>.</p>}
          {app.device.sample ? null : <p className="hint">Removing the app removes these folders too. A workspace that syncs with a computer is still there.</p>}
        </div>

        <h2 className="section">About</h2>
        <div className="card">
          <p><strong>Comet Mobile {APP_VERSION}</strong></p>
          <p className="hint">Notes, to-do boards and whiteboards; folders, favorites and pins, search, a tree and a map of each workspace; the feeds you follow; the calendar; the calculator, dates, percentages, units and subscriptions; and sync with Comet on your computers over your own network.</p>
        </div>
      </div>
    </>
  );
}

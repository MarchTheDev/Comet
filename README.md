<div align="center">

<img src="assets/icon/comet.svg" alt="Comet" width="128" height="128" />

# Comet

**A local-first workspace for notes and files.**

Point Comet at a folder on your computer. Your notes, boards and files stay
there as ordinary files — no account, no database, nothing to export.

[Download the latest release](https://github.com/MarchTheDev/Comet/releases/latest)

  <img width="1980" height="1080" alt="Comet_W1ymGj5cOo" src="https://github.com/user-attachments/assets/96b6ccd8-3150-4987-b792-1563de9092ab" />


</div>

## What it does

**Write:** Markdown that saves as you type, with a rich editor and a plain
source view when you want it.

**Organise:** Files and folders on disk, with list, gallery, tree and brain
views, plus tags, pins and favorites.

**Search:** Filenames, note contents and tags from one window (`Ctrl/Cmd + K`).

**Boards:** To-do boards and whiteboards that open beside your notes and save
straight into the folder.

**Read:** Images, a keyboard-driven audio and video player, PDFs, and EPUB
books in a built-in reader.

**Calendar:** A calendar for each workspace with events, notes and `.ics`
export, kept on this device.

**RSS:** Custom RSS, Atom and JSON feeds with custom names and icons, full-post
reading with images and tables, and OPML import/export.

**Subscriptions:** A list of what you pay for regularly, opened from the
sidebar: what each costs per month and per year, the day it is paid, what you
pay it with and, if you like, the payments on the calendar.

**Tools:** Calculator, date calculator, percent and tax calculator and unit
converter.

**Sync:** Keep a workspace the same on your own computers. They talk to each
other directly over your home or office network, encrypted, after you pair
them once with a code. No account, no server, nothing over the internet.

**Make it yours:** 14 palettes plus System, interface scaling, a
width-adjustable sidebar and rebindable shortcuts.

**Stay out of the way:** Tray, launch at login, close to tray, and a workspace
that reopens where you left it.

## Install

| System | File |
| --- | --- |
| Windows 10/11 | `Comet-<version>-windows-setup.exe`, or the `.msi` |
| Linux (any distribution) | `Comet-<version>-x86_64.AppImage` |
| Debian, Ubuntu, Mint | `comet_<version>_amd64.deb` |
| Fedora, RHEL, openSUSE | `comet-<version>-1.x86_64.rpm` |
| Arch | `comet-<version>-1-x86_64.pkg.tar.zst`, with `pacman -U` |
| Any Linux, no package manager | `Comet-<version>-linux-portable.tar.gz` |

Windows 10 and 11 already have the WebView2 runtime Comet draws its interface
with. On Linux, install WebKitGTK 4.1; each bundle's readme lists the
GStreamer packages needed for sound.

## Where your files live

Your notes and files stay in the workspace folder you choose — Comet never
moves them into a database.

Tags, pins, favorites, the order you put files in, calendar events, the list of
RSS feeds, the positions in the brain view and the keyboard shortcuts you
changed are kept in Comet's local profile (`%LOCALAPPDATA%\com.comet` on
Windows, `~/.local/share/com.comet` on Linux) and also written to small
readable files in the workspace, in its `.comet` folder: `organization.json`,
`calendar.json`, `feeds.json`, `layout.json` and `shortcuts.json`, next to
`subscriptions.json`. So they travel with the workspace and sync with it.
Files are named in them by their place inside the workspace, so the workspace
can sit in a different folder on each computer.

What stays on the device: the articles fetched from your feeds and which ones
you read or saved, the theme and the other settings, window layout, and which
workspaces you opened.

## Sync between your computers

In Settings, under Sync, turn sync on, on each computer. On one choose "Show a
code", on the other "Type a code": that pairs the two, once. Then turn on "Sync
this workspace" on the computer that has it, and choose "Get a workspace" on
the other. From then on changes travel both ways while Comet is open on both
and they are on the same network.

- Nothing leaves your network. The computers find each other with a local
  broadcast (UDP 47821) and talk over TCP 47820; a firewall has to allow both
  on your private network. If they don't find each other, type the address the
  code is shown with.
- Everything sent is encrypted and signed with a key only the paired computers
  have (AES-256 with HMAC-SHA-256). The pairing code proves both sides are
  yours; it is good for ten minutes and for one computer.
- A file changed on both computers is kept twice, one copy with "conflict" in
  its name. A file the sync replaces or removes is put aside for 30 days
  (Settings, Sync, Replaced files) instead of being destroyed.
- Tags, pins, favorites, calendar events, feeds, brain view positions and
  shortcuts are the exception to "kept twice": Comet puts the two versions
  together itself, entry by entry. What you added on either computer is kept,
  what you removed on one is removed on the other, and when the same entry was
  changed on both the later change stands (by each computer's clock).
- The pairing keys are stored in Comet's settings folder in your user profile
  (on Linux the file is readable by your account only).
- On Windows, the firewall may ask the first time whether Comet may be reached:
  allow it on private networks.

## Layout

```
web/
  src/
    App.tsx                the workspace shell: explorer, editor, navigation
    SettingsPage.tsx       appearance, themes, shortcuts, updates
    ExploreViews.tsx       list, gallery, tree and brain views
    TodoBoard.tsx          to-do boards
    Whiteboard.tsx         whiteboards
    CalendarView.tsx       the local calendar
    RssView.tsx            custom RSS feeds and built-in article reader
    ToolsView.tsx          calculator, converters, date tools
    SubscriptionsTool.tsx  the Subscriptions page: cost, payment days, ways of paying
    SyncSettings.tsx       pairing computers and choosing what syncs
    utils/                 markdown, search, RSS parsing, storage and helpers
  src-tauri/
    src/lib.rs             filesystem commands, window and tray
    src/upload.rs          streamed file imports
    src/rss.rs             RSS, full-article fetching and OPML export
    src/link_preview.rs    link metadata and public URL checks
    src/lan_sync/          sync between computers on the same network
    src/update.rs          the Windows and Linux update handoff
    tauri.conf.json        window, bundle and Linux packaging
  tests/                   front-end checks run by CI
packaging/
  linux/                   desktop entries, AppImage entry point, package checks
  arch/PKGBUILD            Arch package
  windows/                 installer artwork
assets/icon/               the icon source and its exported PNG
.github/workflows/         CI, checks and the draft-release build
```

## License

GPL-3.0. See [LICENSE](LICENSE).

Icons come from [Lucide](https://lucide.dev) and
[Simple Icons](https://simpleicons.org). The marks of services and payment
methods belong to their owners and are shown only to identify them.

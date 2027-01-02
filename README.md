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
source view when you want it. Spelling is checked as you type in English (US
and UK), Italian, Spanish, French and German, with corrections in the
right-click menu. The dictionaries are part of the app, so what you write never
leaves the computer.

**Organise:** Files and folders on disk, with list, gallery, tree and brain
views, plus tags and favorites. What you delete waits in the workspace's
trash for 30 days, and can be put back from there.

**Find and do:** One window (`Ctrl/Cmd + K`) finds filenames, note contents and
tags, lists what you opened last, runs commands ("calendar", "new to-do board")
and makes a new note from what you typed. `Ctrl/Cmd + N` opens a blank note at
once and names it after its first line. Lists sort by name or date and filter
by type or tag.

**Boards:** To-do boards and edgeless surfaces that open beside your notes and
save straight into the folder. A mind map (`.mindmap`) and a flowchart
(`.flowchart`) can be files of their own too, plain text inside, and one in a
note or on an edgeless can be saved out as one. Flowcharts are kept as Mermaid,
so GitHub and other editors draw them as well.

**Read:** Images, a keyboard-driven audio and video player, PDFs,
spreadsheets (`.xlsx`, `.xlsm` and `.ods`, with formulas shown beside their
values), and EPUB books in a built-in reader.

**In a note:** Drop a picture, a PDF, a video or a song into a note, or choose
one from the `/` menu. Pictures and PDFs can be resized, a PDF can show only
some of its pages, and players fold to one line. They are ordinary Markdown
pictures; files from elsewhere are copied into the workspace's
hidden `.comet/files` folder, so they sync but stay out of the file list.

**Blocks and links:** Notes carry tables, to-do lists, equations and mind
maps, and two menus that appear as you type: `/` for blocks (headings, lists, quotes, tables,
mind maps, code, dividers) and `@` for linking other files, tags and dates, or for showing a file in the
note itself (a flowchart, an edgeless, a mind map, a picture, a PDF, another note). A
note can begin from a template, and has its own edgeless surface, one press
away in its top bar (Page and Edgeless): the note itself sits in the middle, still written in place, and
what you put around it — notes, mind maps, shapes, lines, pictures, files —
lives there. The surface is the note's
second view rather than a second file, so it is kept in the workspace's own
`.comet` folder and never appears among your files.
Its ⋯ menu saves a copy as an ordinary `.edgeless` file, and the note keeps
its own.

**Callouts:** Type `[!` and a name for a callout. `Tab` goes between its three
forms: a block, a heading and a word in the text. A name without a type offers to
make one at once, with an icon and color that fit it ("recipe" gets a chef's
hat). Selected text becomes a callout from its toolbar, and pressing a callout's
icon changes its form or type. Settings, Callouts holds the types, with their
names, colors, icons and other words, and shows which notes use each one. Notes
keep the ordinary `> [!type] Title` form, which Obsidian and GitHub read as well.

**Code blocks:** Type three backticks, with a language after them if you like, and
`Enter`. The bar over the code picks the language, copies, collapses and adds a
caption; its ⋮ menu turns line numbers off, copies the block as Markdown,
duplicates or deletes it. These choices are kept after the language in the
block's first line, so other apps still read it as ordinary code.

**Moving lines in and out:** `Tab` puts a line, a list or a code block one
step under what stands above it, and `Shift + Tab` or `Backspace` at its start
brings it back. In a code block `Tab` moves the code, unless the caret is at
its very start. In the file a step is only spaces, so other apps read the
note as before.

**Several at once:** Tabs for files and folders (middle click, or `Ctrl/Cmd + T`)
and a split view with a second file beside the one you are in, both open for
writing. A long note has an outline of its headings and find and replace
(`Ctrl/Cmd + F`), and under every note are the notes that link to it.

**Calendar:** A calendar for each workspace with events and notes, kept on this
device.

**RSS:** Custom RSS, Atom and JSON feeds with custom names and icons, full-post
reading with images and tables, and OPML import/export.

**Subscriptions:** A list of what you pay for regularly, opened from the
sidebar: what each costs per month and per year, the day it is paid, what you
pay it with and, if you like, the payments on the calendar.

**Tools:** Calculator, date calculator, percent and tax calculator, unit
converter and currency exchange. Currency exchange converts between any two
currencies at live market rates, and shows the ones you starred below. The rates
come from Coinbase's public service and are fetched again every minute while the
page is open; without a connection the last ones are used.

**Sync:** Keep a workspace the same on your own computers. They talk to each
other directly over your home or office network, encrypted, after you pair
them once with a code. No account, no server, nothing over the internet.

**AI assistants:** In Settings, Assistants, you can let an assistant on your
computer (Claude Desktop, Claude Code, or any other that supports MCP servers)
search and read a workspace, and make notes, mind maps, flowcharts, to-do
boards, tags and calendar events in it. It is off until you turn it on, for each
workspace by itself, for reading only or for changes too. An assistant can't
delete, rename or move files, and how a file was before it changed it is kept in
the trash. The assistant's app starts `comet --mcp` itself and talks to it
directly, without a network port. What an assistant reads goes to the company
that runs it.

**Make it yours:** 14 palettes plus System, interface scaling (also with
`Ctrl/Cmd` and the mouse wheel), a width-adjustable sidebar whose entries you choose and order, and rebindable shortcuts.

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
RSS feeds, the positions in the brain view, the keyboard shortcuts you changed
and your favorite currencies are kept in Comet's local profile (`%LOCALAPPDATA%\com.comet` on
Windows, `~/.local/share/com.comet` on Linux) and also written to small
readable files in the workspace, in its `.comet` folder: `organization.json`,
`calendar.json`, `feeds.json`, `layout.json`, `shortcuts.json` and
`currencies.json`, next to `subscriptions.json`. So they travel with the workspace and sync with it.
Files are named in them by their place inside the workspace, so the workspace
can sit in a different folder on each computer.

What stays on the device: the articles fetched from your feeds and which ones
you read or saved, the theme and the other settings, window layout, the place
you last looked at in each document, and which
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

## Comet Mobile

Comet for a phone or tablet is a separate app in this repository, in
`mobile/`. It is one page with a drawer at each side. Swipe right, or press the
button at the top left, for the workspace, laid out like the sidebar of the
desktop app: search and +, every part of the app, then favorites, tags and
all the files as a tree, each kind in its colour and in the order it has on the
computer. Hold a file and pull it to put it elsewhere, into a folder
included. A folder is chosen in a window of them, in the sidebar's order and with the files in each, both to move something and to say where a new file
goes. Going back from a file brings the drawer over it, with the file
still open behind. Swipe left in a note for its outline
and the links to it and from it, or press the button at the top right. A sheet
can be pulled down to put it away. A swipe that begins at the left edge goes back,
and a page below another, like an article, also has a button for it at its top
left. On a tablet the drawers stand beside the page,
under a row of tabs.

- **Notes** are written with the same editor as on a computer. A tap on the
  text starts writing, and scrolling up puts the keyboard away. A bar lies over
  the keyboard while it is out: the paperclip (photos, a scanned page, a drawing,
  a file), links, undo and redo, and three buttons that take the keyboard's
  place. **Aa** shapes the text, the **gamepad** has a pad that moves the caret,
  one that moves or indents the line, and keys for blocks, the selection, or the
  table the caret is in, and the last one holds everything **/** offers.
- **PDFs**, **videos and music** open too: a PDF page by page, larger with two
  fingers, and the rest with the player of the phone. In a note a video or music
  plays where it stands, a PDF can be read page by page, and a mind map is drawn
  as on a computer. Any other file can be handed to another app.
- **Spreadsheets** can be read, sheet by sheet.
- **Mind maps** kept as files open on a surface of their own: one finger moves
  it, two zoom, and a button writes in the chosen card. In a note a map is zoomed with two
  fingers or its two buttons.
- **Templates** have a place of their own, apart from the files, as on a
  computer. A new note can begin from one, and **/** puts one into a note.
- **Edgeless**: cards, to-dos, shapes, pictures and a pen. A tap chooses a card,
  another writes in it where it lies; two taps on an empty place make a new one. A pencil draws at once, and
  thicker the harder it is pressed; fingers then move the surface.
- **To-do boards** with their categories, notes and steps, and the **Brain**, a
  map of the notes of a workspace and the links between them.
- **Search**, in the bar at the bottom, finds files, words in notes, and things
  to do. The number beside it shows the pages that are open; swiping along the
  bar goes from one to the next.
- **Calendar** (swipe across the month for the next one), **Feeds** (articles as
  plain text and pictures, never as the page the site wrote),
  **Subscriptions**, and **Tools**: a calculator, dates, percentages and tax,
  a unit converter and currency exchange.

A long press on a file offers to rename, move, pin or delete it; the three dots
of an open note also find words in it, copy or share it. Holding
the number of open pages lists the pages before this one, and brings back the
one that was closed last. With a keyboard, Ctrl or Cmd with K searches, N makes a note and
\ shows the drawer. The settings hold the fifteen themes of the desktop app,
the size of a note's text, and what Comet opens on.

A surface drawn on with a pencil's pressure opens in versions of Comet for the
computer from 1.1 on; an older one doesn't open it, and leaves it as it is.

It syncs with Comet on your computers over your own network, with the same
pairing codes. The events of the calendar, the feeds followed and the
subscriptions are files of the workspace, so they are the same on every device
it syncs with; which articles were read or saved is kept on each device.

Not on the phone yet: the trash (what is deleted there is gone for good), a
note's own edgeless surface, spell check by Comet itself, adding links or files
to a whiteboard, and making or changing the lines between cards and between
tasks. What a board made on a computer has of these is shown, and kept when
the board is changed on the phone.

A feed or a subscription shows the icon of its site. To get it, the name of
the site, and nothing else, is sent to an icon service (DuckDuckGo, then
Google); the settings turn that off. The logos of well-known services are part
of the app.

- Android: `Comet-Mobile-<version>.apk`.
- iPhone and iPad: `Comet-Mobile-<version>.ipa`. It is not
  signed, because that needs an Apple developer account. An iPhone does not
  install it as it is; tools such as AltStore or Sideloadly sign it with your
  own Apple ID.
  To update, install the new one over the old one with the same tool and the
  same Apple ID: everything stays. If the app was removed first, its pairing
  comes back from the iPhone's keychain and the workspaces that synced are
  fetched again from the computer; a workspace that didn't sync is gone.

Mobile releases are tagged `mobile-v<version>`. The desktop app only looks at
releases tagged `v<version>`, so it never offers a mobile release as an update.
When publishing a mobile release, untick "Set as the latest release", so that
the download link at the top of this page keeps leading to the desktop app.
When both are published at once, publish the mobile one first.

## Layout

Two apps and what they share. Nothing in `desktop/` is used by `mobile/` or
the other way round; each has its own version, its own tests and its own
release workflow. A change in `shared/` reaches both.

```
desktop/                   the desktop app (Windows and Linux)
  VERSION                  its version; a change here is a desktop release
  src/
    App.tsx                the workspace shell: explorer, editor, navigation
    SettingsPage.tsx       appearance, themes, shortcuts, updates
    ExploreViews.tsx       list, gallery, tree and brain views
    TodoBoard.tsx          to-do boards
    Whiteboard.tsx         edgeless surfaces
    MindMapPage.tsx        a mind map kept as a file
    TabBar.tsx             tabs
    SidePane.tsx           the second file of a split view
    TrashView.tsx          what was deleted in the last 30 days
    CalendarView.tsx       the local calendar
    RssView.tsx            custom RSS feeds and built-in article reader
    ToolsView.tsx          calculator, converters, date tools
    SubscriptionsTool.tsx  the Subscriptions page: cost, payment days, ways of paying
    SyncSettings.tsx       pairing computers and choosing what syncs
    utils/                 search, RSS parsing, storage and helpers
  src-tauri/
    src/lib.rs             filesystem commands, window and tray
    src/upload.rs          streamed file imports
    src/rss.rs             RSS, full-article fetching and OPML export
    src/spelling.rs        spell check
    src/link_preview.rs    link metadata and public URL checks
    src/lan_sync.rs        what the window can ask of the sync engine
    src/update.rs          the Windows and Linux update handoff
    tauri.conf.json        window, bundle and Linux packaging
  tests/                   front-end checks run by CI
  packaging/
    linux/                 desktop entries, AppImage entry point, package checks
    arch/PKGBUILD          Arch package
    windows/               installer artwork

mobile/                    Comet Mobile (Android, iPhone, iPad)
  VERSION                  its version; names the files of a mobile release
  src/
    App.tsx                the shell: where the person is, back, phone and tablet layout
    HomePage.tsx           the first page: the parts, the notes last worked on
    Sidebar.tsx            the drawer: parts, favorites, tags and the files as a tree
    WorkspacesPage.tsx     the workspaces on the device
    TabsView.tsx           the pages that are open
    QuickSheet.tsx         search, and things to do
    FilePage.tsx           one file: a note, a board, a picture
    PdfPage.tsx            a PDF, drawn by PDF.js
    MediaPage.tsx          a video or music
    TemplatesPage.tsx      the notes to begin others from
    NoteEditor.tsx         a note, read and written with the desktop's editor
    TodoPage.tsx           a to-do board
    WhiteboardPage.tsx     a whiteboard
    WritingBar.tsx         the bar over the keyboard, Aa and the gamepad
    MindMapPage.tsx        a mind map kept as a file
    SpreadsheetPage.tsx    a workbook, for reading
    BrainPage.tsx          a workspace as a map of its notes
    FeedsPages.tsx         feeds and their articles
    CalendarPage.tsx       the calendar
    ToolsPages.tsx         calculator, dates, percentages, units, currency
    SubscriptionsPage.tsx  subscriptions
    SyncPage.tsx           pairing and choosing what syncs
    SettingsPage.tsx       themes, text size, where the files are, version
    device.ts              the door to the phone's files and the sync engine
    standIn.ts             sample notes for looking at the app in a browser
  src-tauri/
    src/files.rs           the files of the workspaces kept on the device
    src/sync.rs            what the window can ask of the sync engine
    src/keychain.rs        the pairing, kept on an iPhone when the app is removed
    tauri.conf.json        identifier, icons, Android and iOS settings
    Info.ios.plist         what the app tells iOS it needs
  packaging/android/       the Android screen that keeps clear of the system's bars
  tests/                   its own checks, run by CI

shared/                    what both apps are built from
  sync/                    the sync engine (Rust): pairing, encryption, comparing and sending files
  ts/markdown.ts           what a note's Markdown means
  ts/portable.ts           putting two versions of tags, pins and the like together
  ts/workspaceData.ts      keeping a device's own store and the workspace's files in step
  ts/organization.ts       how tags, pins and favorites are written down
  ts/lanSync.ts            what a window knows about the sync
  ts/noteExtensions.ts     the editor of a note: what both apps understand in one
  ts/noteIndent.ts         Tab, and where Backspace stops
  ts/richText.ts           sizes, colours and highlight of a note's text
  ts/noteMedia.ts          pictures, PDFs, video and music in a note
  ts/mindMap.ts            what a mind map is, and its file
  ts/flowchart.ts          what a flowchart is, its text, and where its steps stand
  ts/flowRoute.ts          how its arrows run once steps were put somewhere by hand
  ts/spreadsheet.ts        reading a workbook
  ts/todo.ts               the file of a to-do board
  ts/whiteboard.ts         the file of a whiteboard
  ts/siteIcons.ts          the icon of a service or a site
  ts/calendar.ts           the workspace's calendar file
  ts/subscriptions.ts      the workspace's subscriptions file
  ts/currency.ts           currency exchange: live rates, favorites
  ts/toolsMath.ts          the calculator and the converters

assets/icon/               the icon source and its exported PNG
.github/workflows/
  checks.yml               the tests of both apps, on every push
  release.yml              builds the desktop app; drafts the release v<version>
  mobile.yml               builds Comet Mobile; drafts the release mobile-v<version>
```

## License

GPL-3.0. See [LICENSE](LICENSE).

Icons come from [Lucide](https://lucide.dev) and
[Simple Icons](https://simpleicons.org). The marks of services and payment
methods belong to their owners and are shown only to identify them.

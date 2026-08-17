# QuickNotes

A fast, offline-first Chrome extension for saving small snippets of text and
copying them back in one click. Manifest V3, no build step, no account, no
network requests.

**Core workflows**
- `Open → Find note → Copy → Done`
- `Select text on any page → Save to QuickNotes → Done`

## Load it in Chrome

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top-right toggle).
3. Click **Load unpacked**.
4. Select the `quicknotes/` folder (the one containing `manifest.json`).
5. Pin the QuickNotes icon to your toolbar for one-click access.

No build tools, no `npm install` — the extension runs directly from source.

## Using it

- Click the toolbar icon to open the popup and browse, search, pin, favorite,
  tag, and copy notes.
- Highlight text on any webpage, right-click, and choose **Save to
  QuickNotes** — it's saved immediately and opens the editor pre-filled with
  the selection (plus the source page, if enabled in Settings).
- Turn on **Settings → Web Clipping → Floating "Save Note" button** if you'd
  rather see a small button appear next to any text you highlight, instead of
  using the right-click menu.
- **Quick Copy** (left sidebar) shows every note as a compact row with just a
  Copy button — the fastest way to grab something you've saved before.

### Keyboard shortcuts (inside the popup)

| Shortcut | Action |
|---|---|
| `⌘/Ctrl + K` | Focus search |
| `⌘/Ctrl + N` | New note |
| `⌘/Ctrl + Shift + C` | Copy the note currently open in the editor |
| `Esc` | Close the editor |

There's also an `Alt+Shift+N` global shortcut to open the popup itself,
which you can remap at `chrome://extensions/shortcuts`.

## Architecture

```
quicknotes/
├── manifest.json          Manifest V3 config
├── icons/                 Toolbar/store icons (16/32/48/128)
├── assets/fonts/           Sora + Plus Jakarta Sans, bundled locally (no
│                            external font requests — stays offline-first)
├── src/
│   ├── background.js       Service worker: context menu + message routing
│   ├── content/             Content script: optional floating save button
│   │   ├── content.js
│   │   └── content.css
│   ├── popup/                Toolbar popup: the main notes UI
│   │   ├── popup.html
│   │   ├── popup.css
│   │   └── popup.js
│   ├── options/               Settings page (chrome://extensions → Details
│   │   │                       → Extension options)
│   │   ├── options.html
│   │   ├── options.css
│   │   └── options.js
│   └── shared/                 Code shared by popup/options/background
│       ├── storage.js           chrome.storage.local wrapper, import/export
│       ├── utils.js             search, formatting, clipboard, sorting
│       ├── theme.js              light/dark/system theme application
│       └── tokens.css            design tokens: color, type, radius, shadow
└── README.md
```

Plain HTML/CSS/JS with ES modules was used instead of a React/Vite build so
the extension can be loaded unpacked immediately with no compile step —
useful while you're iterating, and one less thing that can go stale. The
`src/shared` modules keep logic out of the UI files so it stays easy to
extend (swap in a framework later if you want one; the storage/utils layer
doesn't care).

## Data model

```js
Note {
  id, title, content, tags: [],
  pinned, favorite, archived,
  createdAt, updatedAt, lastCopiedAt,
  sourceUrl, sourceTitle
}
```

Everything lives in `chrome.storage.local` under two keys (`qn_notes`,
`qn_settings`), so reads/writes stay simple and notes survive browser,
extension, and computer restarts.

## Permissions — and why

- **storage** — save notes and settings locally, on-device only.
- **contextMenus** — adds the right-click "Save to QuickNotes" item.

That's it. No `host_permissions`, no analytics, no external requests. The
optional floating save button runs from a content script declared directly
in the manifest (scoped to reading the current text selection only) rather
than through a broader on-demand injection permission.

## Import / export

Settings → Data lets you export all notes as JSON (full backup, safe to
re-import) or Markdown (for reading/archiving elsewhere), and import a JSON
backup back in. Imports are validated before anything is written, and
notes that exactly match an existing title+content pair are skipped so
re-importing a backup won't duplicate everything.

## Known limitations

- `chrome.action.openPopup()` (used to jump straight into the editor after a
  right-click save) needs Chrome 127+. On older Chrome versions the note is
  still saved immediately — you just open the popup yourself afterward to
  see it, rather than it opening automatically.
- Markdown support in the editor is intentionally left as plain text with a
  monospace preview — it keeps paste-and-copy fidelity simple and avoids a
  markdown renderer turning "one click copy" into "copy, then clean up."

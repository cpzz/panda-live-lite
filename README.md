# Panda Live Lite

[简体中文](README.zh-CN.md) | English

Panda Live Lite is a small, read-only Markdown viewer built with Wails 2 (Go + system WebView2) and React/TypeScript. It is the lightweight companion to Panda Live: local preview only, with no editor, Git, export or diagram rendering.

## Highlights

- **Read-only Markdown preview** — GFM tables and task lists, math via KaTeX, MathML, heading anchors and in-page navigation, MyST tab sets, and sanitized HTML.
- **Syntax highlighting** — Shiki with an explicit language allowlist; unknown languages fall back to plain text instead of loading extra grammars.
- **Workspace** — multiple folder roots, lazy-loaded file tree filtered to Markdown, drag and drop of files and folders onto the window.
- **Session restore** — remembers workspace folders, open document tabs (including lock state and order) and the active file; restores them on launch and skips paths that no longer exist. Stored in `%APPDATA%\Panda Live Lite\session.json`.
- **Document tabs** — multiple open documents with lock/unlock; a locked tab cannot be closed or replaced. The file icon precedes the name; grouped left/right buttons scroll the tab strip when it overflows. The All tabs icon button opens a scrollable document list with a fixed Close all footer; closing asks for confirmation and keeps locked tabs.
- **Window and title bar** — frameless custom title bar: drag to move the window, with minimize / maximize (restore) / close controls on the right.
- **Navigation** — sidebar with Workspace and Outline tabs, collapsible sidebar; the status bar has the settings action at the far left, followed by a `|` divider, the full path of the active document, and its file size and last modified time.
- **Find** — `Ctrl+F` opens the find toolbar with case-sensitive, whole-word and regex options; changes are applied as CSS custom highlights without modifying the rendered DOM.
- **Settings** — appearance, math, privacy and about; persisted to `%APPDATA%\Panda Live Lite\settings.json`.
- **Bilingual UI** — Simplified Chinese and English.

## Scope

Supported: `.md` and `.markdown` files only (case-insensitive), up to 32 MiB each. Shebang-based format detection is intentionally not used.

Not included: editing, source view, Git, HTML/PDF export, diagrams, PDF/Office preview, extensions.

## Requirements

| Component | Requirement |
|---|---|
| OS | Windows 10/11 with the WebView2 Runtime (included in Windows 11 and up-to-date Windows 10) |
| Go | 1.26 or newer |
| Node.js / npm | Node 20.19+ or 22.12+ (validated with 22.23.4 / 10.9.9) |
| Wails CLI | v2.17.1 |
| NSIS | Only for `wails build -nsis`; `makensis` must be on `PATH` |

No MSVC or gcc toolchain is needed on Windows.

## Build from source

```bash
# 1. Install the Wails CLI (make sure %USERPROFILE%\go\bin is on PATH)
go install github.com/wailsapp/wails/v2/cmd/wails@v2.17.1

# If the official Go proxy is unreachable, use a mirror first:
go env -w GOPROXY=https://goproxy.cn,direct

# 2. Install frontend dependencies
cd frontend
npm install
cd ..

# 3. Verify the toolchain
wails doctor

# 4. Development mode (hot reload, native window and Go bindings)
wails dev

# 5. Production executable
wails build
# -> build/bin/panda-live-lite.exe (about 15 MiB)

# 6. Optional NSIS installer (bundles the WebView2 bootstrapper)
wails build -nsis
# -> build/bin/panda-live-lite-amd64-installer.exe (about 7 MiB)
```

`npm run dev` inside `frontend/` only starts Vite in a browser. It has no `window.panda` bridge, no native dialogs and no native drag and drop, so it is not a runnable build of the application. Use `wails dev` or the executable instead.

## Tests

```bash
go test ./...
go vet ./...

cd frontend
npm test
npm run build
```

## Project layout

```text
panda-live-lite/
├── main.go, app.go          # Wails entry point and Go backend bindings
├── wails.json               # Wails project configuration
├── build/                   # Icons, Windows installer assets, build/bin output
├── doc/plan.md              # Implementation plan and verification record
└── frontend/
    ├── src/app/             # Layout, sidebar, tabs, preview, settings, icons
    ├── src/formats/markdown/# Markdown parsing and MyST directives
    ├── src/render/          # Shiki highlighting and KaTeX setup
    ├── src/services/        # Settings store, outline, find, theme
    ├── src/shared/          # window.panda bridge, settings types
    ├── src/styles/          # Theme variables and Markdown styles
    └── test/unit/           # Vitest tests
```

## Runtime dependencies

The executable embeds the frontend assets and needs no Node.js, Go or third-party runtime libraries. The only system dependency is the WebView2 Runtime. The NSIS installer ships `MicrosoftEdgeWebview2Setup.exe` and installs the runtime when it is missing; a standalone exe requires it to be present already.

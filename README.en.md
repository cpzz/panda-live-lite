# Panda Live Lite

[简体中文](README.md) | English

Panda Live Lite is a local Markdown reader with GFM, math, syntax highlighting, PlantUML/Mermaid diagrams and MyST support, plus multi-folder workspaces, tabbed documents, outline navigation, find, and session restore.

## Highlights

- **Complete rendering** — GFM tables and task lists, math and MathML, heading anchors and in-page navigation, MyST tab sets.
- **Syntax highlighting** — all Shiki languages loaded on demand; unknown languages fall back to plain text.
- **Diagram rendering** — `plantuml` / `puml` / `uml` and `mermaid` / `mmd` fences render as SVG in an isolated sandbox; `svg` fences are sanitized and rendered inline. Sources are validated and output is sanitized.
- **Inline images** — local images by document-relative path and remote images are displayed; images and diagrams open in an enlarge viewer with zoom, drag panning and fit-to-width.
- **Workspace** — multiple folder roots with per-root refresh and remove actions, file tree filtered to Markdown, drag and drop of files and folders onto the window.
- **Session restore** — remembers workspace folders, open document tabs (including lock state and order) and the active file; restores them on launch and skips paths that no longer exist.
- **Document tabs** — multiple open documents with lock/unlock; a locked tab cannot be closed or replaced. Tabs can be dragged to reorder; locked tabs stay pinned on the left and can be reordered within their group, with the order saved in the session. Opening the same file from the workspace or a document link reuses one tab instead of duplicating it. The file icon precedes the name; grouped left/right buttons scroll the tab strip when it overflows. The All tabs icon button opens a scrollable document list with a fixed Close all footer; closing asks for confirmation and keeps locked tabs.
- **External change reload** — open documents refresh automatically when another program changes them on disk, keeping the current scroll position. Deleted or renamed files keep their tab and last rendered content, with the status bar marking the file unavailable.
- **Window and title bar** — frameless title bar: drag to move the window, with minimize / maximize (restore) / close controls on the right; closing asks for confirmation.
- **Navigation** — sidebar with Workspace and Outline tabs, collapsible sidebar; the status bar has the settings action at the far left, followed by a `|` divider, the full path of the active document, and its file size and last modified time.
- **Find** — `Ctrl+F` opens the find toolbar with case-sensitive, whole-word and regex options.
- **Settings** — appearance, math, privacy and about; changes apply immediately.
- **Bilingual UI** — Simplified Chinese and English.

## Scope

Supported: `.md` and `.markdown` files only (case-insensitive).

Not included: editing, source view, Git, HTML/PDF export, PDF/Office preview, extensions.

## Requirements

| Component | Requirement |
|---|---|
| OS | Windows 10/11 with the WebView2 Runtime (included in Windows 11 and up-to-date Windows 10) |
| Go | 1.26 or newer |
| Node.js / npm | Node 20.19+ or 22.12+ (validated with 22.23.4 / 10.9.9) |
| Wails CLI | v2.17.1 |

No MSVC or gcc toolchain is needed on Windows.

## Build from source

```bash
# Install the Wails CLI (make sure %USERPROFILE%\go\bin is on PATH)
go install github.com/wailsapp/wails/v2/cmd/wails@v2.17.1

# If the official Go proxy is unreachable, use a mirror first:
go env -w GOPROXY=https://goproxy.cn,direct

# Build the executable. Wails installs frontend dependencies and regenerates
# the JS/TS bindings automatically, so no separate frontend build is needed.
wails build
# -> build/bin/panda-live-lite.exe (about 15 MiB)
```

## Tests

```bash
go test ./...
go vet ./...
```

Frontend tests need the generated bindings; run `wails build` once first, then:

```bash
cd frontend
npm test
```

## Project layout

```text
panda-live-lite/
├── main.go                  # Minimal entry point calling backend.Run()
├── wails.json               # Wails project configuration
├── build/                   # Icons, Windows build assets, build/bin output
├── backend/                 # Go backend implementation package
│   ├── run.go, app.go       # Wails startup configuration and bindings
│   └── frontend/dist/       # Vite output embedded by the Go backend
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

The executable embeds the frontend assets and needs no Node.js, Go or third-party runtime libraries. The only system dependency is the WebView2 Runtime, which must be present on the target machine.

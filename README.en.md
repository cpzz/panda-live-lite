# Panda Live Lite

[简体中文](README.md) | English

Panda Live Lite is a local text reader and editor with full Markdown rendering (GFM, math, syntax highlighting, PlantUML/Mermaid diagrams, MyST) and editing for every text format mapped by Shiki, plus multi-folder workspaces, tabbed documents, outline navigation, find and replace, and session restore.

## Highlights

- **Complete rendering** — GFM tables and task lists, math and MathML, heading anchors and in-page navigation, MyST tab sets.
- **Syntax highlighting** — all Shiki languages loaded on demand for preview and source editing; files over 200k characters skip decorations to stay responsive, and unmapped extensions are edited as plain text.
- **Diagram rendering** — `plantuml` / `puml` / `uml` and `mermaid` / `mmd` fences render as SVG in an isolated sandbox; `svg` fences are sanitized and rendered inline. Sources are validated and output is sanitized.
- **Inline images** — local images by document-relative path and remote images are displayed; images and diagrams open in an enlarge viewer with zoom, drag panning and fit-to-width.
- **Workspace** — multiple folder roots with per-root refresh and remove actions, file tree filtered to editable text files, drag and drop of files and folders onto the window.
- **Session restore** — remembers workspace folders, open document tabs (including lock state and order) and the active file; restores them on launch and skips paths that no longer exist.
- **Document tabs** — multiple open documents with lock/unlock; a locked tab cannot be closed or replaced. Tabs can be dragged to reorder; locked tabs stay pinned on the left and can be reordered within their group, with the order saved in the session. Opening the same file from the workspace or a document link reuses one tab instead of duplicating it. The file icon precedes the name; grouped left/right buttons scroll the tab strip when it overflows. The All tabs icon button sits at the far left of the strip and opens a scrollable document list with a fixed Close all footer; closing asks for confirmation and keeps locked tabs.
- **View modes** — preview, edit and split; the switcher sits at the far right of the tab strip, separated from the tab buttons by a `|` divider. Each tab remembers its own mode, and a newly opened or reopened file starts in preview. Plain text files (such as `.txt` and source code without a dedicated renderer) are edit-only with preview and split disabled; the mode switcher is hidden for them. The edit pane uses CodeMirror 6: Markdown folds headings and fenced blocks, other text files fold delimiters and indentation, typing indents from the preceding structure, and closing delimiters reindent automatically. It also has line numbers, syntax highlighting, find/replace and Tab settings. Markdown split view keeps both panes aligned at a 1/3 viewport marker, and the divider can be dragged to change the ratio.
- **Explicit save** — `Ctrl+S` writes directly to disk while preserving EOL, BOM and file permissions. A saved document keeps showing "Saved" until it is edited again, and unsaved tabs show a dot. Closing or quitting offers save, discard or cancel. When another program changes the same file while local edits exist, a dialog offers overwrite or reload.
- **External change reload** — clean open documents refresh automatically when another program changes them on disk, keeping the current scroll position. Deleted or renamed files keep their tab and last rendered content, with the status bar marking the file unavailable.
- **Window and title bar** — frameless title bar: drag to move the window, with minimize / maximize (restore) / close controls on the right; closing asks for confirmation.
- **Navigation** — sidebar with Workspace and Outline tabs, collapsible sidebar; the All tabs button sits at the far left of the tab strip with a small gap before the first tab; the settings button sits in the title bar before the minimize button, sized to match the window controls. The status bar keeps the full document path on the left, with save state, cursor line/column, total lines and file size right-aligned on the right.
- **Find** — the find/replace widget floats at the top-right of the pane as a rounded card and never steals a document row. `Ctrl+F` opens the read-only preview find bar; in edit and split modes the widget uses Lucide icon buttons, with `Ctrl+F` showing the find row and `Ctrl+H` showing both find and replace rows. It supports case-sensitive, whole-word and regex matching, previous/next match, replace and replace all; read-only files hide the replace row.
- **Settings** — appearance, editor, math, privacy and about; changes apply immediately.
- **Bilingual UI** — Simplified Chinese and English.
- **Confirmation dialogs** — Save conflicts, unsaved changes, close and quit prompts are all drawn in-app instead of using native message boxes: 15px title, 13px body and 13px buttons, with a question icon for neutral choices and a triangle warning for potentially destructive ones. Enter confirms; Escape cancels.
- **New document** — the workspace toolbar New button opens a dialog to type a full file name (extension included). A fixed slot next to the name field shows a read-only type tag only when the extension is recognized by Shiki (e.g. JSON, Rust); a bare name gets `.md` appended, while an unrecognized extension is preserved and edited as plain text. Neither case shows a type tag. The save location is a dropdown listing workspace folders, with Browse available to add other folders. Files are created exclusively so existing documents are never overwritten. Escape closes the dialog.
- **Untitled document** — `Ctrl+N` opens an in-memory untitled Markdown tab, matching panda-live. The first save asks for a directory and creates `untitled.md`, `untitled-2.md`, ... exclusively so existing files are never overwritten. Untitled content is stored in the session and restored on restart.

## Scope

Supported: every text format mapped by Shiki's bundled languages (including `.md` / `.markdown`, source code, JSON/YAML/CSS/XML/TOML and other configuration or markup files, `.svg` and `.txt`; extension matching is case-insensitive). The snapshot lives in `frontend/src/shared/shiki-languages.json` and the Go backend validates against the same data.

Preview rendering is dispatched by type: Markdown uses the full layout pipeline; `.html` / `.htm` / `.xhtml` render as full pages in a sandboxed iframe served by a local loopback service, filling the preview pane and keeping the edit/split mode switcher; HTML pages with `data-theme` styles follow the app theme (pages without theme styles stay unchanged); `.png` / `.jpg` / `.jpeg` / `.gif` / `.webp` / `.bmp` / `.ico` render as read-only bitmaps with no mode switcher; `.svg` renders inline graphics; `.mmd` / `.mermaid` / `.puml` / `.uml` / `.plantuml` render as diagrams in the sandbox; `.tex` / `.latex` render math through KaTeX while the document structure is handled by a built-in lightweight parser: preamble commands (`\documentclass` / `\usepackage`) are skipped, `\title` / `\author` / `\date` and `\maketitle` render a header, `\section` family renders headings, `$...$` renders inline math, `\[...\]` / `equation` / `align` render display math, `itemize` / `enumerate` render lists, and `lstlisting` / `verbatim` render code blocks with Shiki highlighting. It also expands simple `\newcommand` macros and renders `tabular` tables, `\href` / `\url`, `\footnote`, single-file `\label` / `\ref` / `\eqref`, plus relative `\input` / `\include` and `\includegraphics` from the current document directory. Body paragraphs are justified by default as in LaTeX, with `\centering` / `\raggedright` / `\raggedleft` and `center` / `flushleft` / `flushright` environments supported; document previews use the page background instead of the generic standalone card. This is a readable preview, not a full TeX engine: packages, TikZ, BibTeX, complex cross-references and multi-file projects remain out of scope, and bare formula files still render as one KaTeX formula; `.mathml` / `.mml` render native MathML; CSV/TSV show tables. `.pdf` opens as a read-only document rendered by PDF.js with continuous/single-page modes, page navigation and zoom; PDF bookmarks appear in the sidebar outline and jump to their page. Markdown, HTML and bitmaps use whole-page CSS zoom (with reflow); standalone previews use proportional scaling. Every renderable file starts at the smaller of natural size and page width. The status bar offers default view, fit-to-width and zoom controls, with Ctrl+wheel zooming and a horizontal scrollbar when content exceeds the page width. All other text formats (including JSON/YAML) are edit-only and hide the mode switcher. `.puml` / `.uml` / `.plantuml` are edited as plain text because Shiki has no grammar for them. Windows file association still covers `.md` / `.markdown` only.

An export dropdown at the far right of the tab strip exports standalone HTML and PDF for every document except PDFs (including unsaved edits, with inlined images, diagrams and KaTeX fonts, rendered output for previewable code fences, so the output works offline). Documents with an outline also get a collapsible outline sidebar, and PDF exports include native bookmarks. PDF export uses system Edge headless printing and requires Edge to be installed.

Not included: Git, Office preview, extensions.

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

# Panda Live Lite（Wails 版）实施计划

> 状态：P0 已完成（2026-12-04）。路线由 Tauri 改为 **Wails 2（Go + 系统 WebView2）**，原因：本机安装 MSVC 受限，而 `wails doctor` 实测确认 Windows 上 Wails 仅需 WebView2 + Node，无需 MSVC/gcc。后续按 P1–P5 实施。

## 1. 目标与范围

基于 `panda-live` 的 Lite 档位（`doc/panda-live-lite-plan.md` 已确认的范围），用 **Wails 2 + 系统 WebView2** 新建独立项目 `panda-live-lite`，替代 Electron Lite 档位，把安装包从 ~118 MB 降到 10–20 MB 量级。

### 功能范围（沿用 Lite 档位决策）

- 仅 Markdown 文件；非 Markdown 文件拒绝打开。初始档位为只读预览，后续迭代已扩展为阅读与编辑（预览/编辑/分栏三模式与显式保存）。
- 后续迭代（2026-12-08）按 Shiki 内置语言映射放开所有文本格式编辑：扩展名映射快照由 `frontend/src/shared/shiki-languages.json` 与 `backend/shiki_languages.go` 共享。
- 后续迭代（2026-12-09）新增非 Markdown 独立预览：`.svg` 内联图形、`.mmd`/`.mermaid`/`.puml`/`.uml`/`.plantuml` 沙箱图表、`.tex`/`.latex` 整篇 KaTeX 公式、CSV/TSV 表格；JSON/YAML 树形预览因与原文档差异有限而撤销，回归纯编辑；`puml`/`uml`/`plantuml` 作为纯文本补入映射。
- 后续迭代（2026-12-10）TeX 文档预览：新增 `render/tex/tex-document.ts` 轻量解析器，公式交给现有 `renderKatex`，其余自行渲染；`isTexDocument` 区分纯公式与文档，前者保持整篇显示公式，后者解析导言区（`\documentclass` / `\usepackage` 跳过、`\title` / `\author` / `\date` / `\maketitle` 输出标题区）、`\section` 系列标题、`$...$` 行内公式、`\[...\]` / `equation` / `align` 显示公式、`itemize` / `enumerate` 列表、`lstlisting` / `verbatim` 代码块（复用 Shiki 高亮），注释跳过、文本 HTML 转义、公式失败局部降级。所有输出经 DOMPurify 消毒。
- 后续迭代（2026-12-10）TeX 子集扩展：新增简单 `\newcommand` / `\renewcommand` 宏展开（含编号参数、禁止递归、跳过 `verbatim` / `lstlisting`）、`tabular` 基础表格（列对齐与 `\hline` 降级）、`\href` / `\url` 安全链接、`\footnote` 脚注列表、单文件两遍 `\label` / `\ref` / `\eqref` 编号，以及基于当前文档目录与路径白名单的 `\input` / `\include` 文本文件包含和 `\includegraphics` 图片读取（本地桥接返回 data URL，DOMPurify 放行图片 data URI）。正文段落按 LaTeX 习惯默认两端对齐，支持 `\centering` / `\raggedright` / `\raggedleft` 声明与 `center` / `flushleft` / `flushright` 环境；`tex-document` 覆盖独立预览通用样式，移除灰色卡片背景与边框，标题区保持居中。宏包、TikZ、BibTeX、复杂交叉引用与多文件工程仍不在支持范围。
- 后续迭代（2026-12-09）独立预览交互：不支持渲染的文件与未打开文件时隐藏模式按钮组；独立预览默认取自然尺寸与页宽较小者，状态栏在「行」信息前提供缩放与默认/页宽控件（以 `|` 分隔），支持 Ctrl+滚轮缩放，超出页宽时显示水平滚动条；预览模式不显示行信息，空状态仅保留居中的欢迎标题。
- 后续迭代（2026-12-09）新增 `.mathml` / `.mml` 独立预览：消毒后原生渲染 MathML，支持预览/分栏/编辑与统一缩放。Windows 文件关联仍只覆盖 `.md` / `.markdown`。
- 后续迭代（2026-12-09）新增页面级预览：位图（PNG/JPG/JPEG/GIF/WEBP/BMP/ICO）只读显示且不显示模式按钮组；HTML（HTML/HTM/XHTML）通过后端回环 HTTP 服务在沙箱 iframe 中渲染完整页面并保留编辑/分栏，iframe 铺满预览区，自带 `data-theme` 样式的文档经 postMessage 跟随应用主题；Markdown、HTML 与位图采用页面整体 CSS 缩放（整页重排），沿用自然尺寸与页宽取较小者、默认/页宽与状态栏缩放控件。SVG 保持可编辑文本 + 独立预览。
- 后续迭代（2026-12-10）状态栏信息分组：缩放组移到保存状态之后、光标行列之前，行数与文件大小成组且两者间无分隔符；状态栏字号由 12px 调为 11px。
- 后续迭代（2026-12-10）确认对话框全部自绘：新增 `confirmStore` 与 `ConfirmDialog`，`bridge.ui.confirm` / `confirmChoice` 由原生消息框改为前端 Promise 驱动；标题 15px、正文/按钮 13px，按语义使用问号或三角警告图标；退出钩子（含无未保存文档场景）改为 emit 事件交给前端，原生对话框绑定保留兼容。
- 后续迭代（2026-12-10）新建文档：工作区工具栏「新建」按钮打开自绘 `NewDocumentDialog`，直接填写完整名称（可含扩展名），名称栏后预留固定尺寸的类型标签槽以避免显示/隐藏时布局跳动；仅扩展名命中 Shiki 映射时显示具体识别语言（如 JSON、Rust），无扩展名自动补 `.md`、未识别扩展名原样保留并按纯文本编辑，两种情况都不显示类型标签。保存位置改为下拉栏，列出工作区目录并支持浏览添加其他目录；对话框支持 `Esc` 关闭，确认对话框在窗口级捕获 `Esc` 并取消；后端 `CreateDocument` 用 `O_CREATE|O_EXCL` 独占创建空文件并返回状态，已存在时返回 `E_FILE_EXISTS` 由前端提示改名；创建后刷新文件树、打开文档并切到编辑模式。后端 `isEditableTextPath` 将非图片路径（含无扩展名与未知扩展名）按纯文本读写，使未识别扩展名文件仍可编辑。语言显示名映射由 Shiki `bundledLanguagesInfo` 生成到 `frontend/src/shared/shiki-languages.json`。
- 后续迭代（2026-12-10）未命名文档：`Ctrl+N` 改为按 panda-live 方式创建内存未命名 Markdown 标签（不写盘），工具栏按钮仍打开新建对话框。虚拟路径 `untitled:/<name>` 仅作渲染层标识，所有后端文件操作以 `isUntitledPath` 排除；首次保存选择目录后以 `CreateDocument` 独占创建 `untitled.md` / `untitled-2.md`，再写入内容并迁移标签、编辑器状态、模式与监视器。session 新增 `drafts` 保存未命名文档内容与标签状态，`restoreSession` 在启动时还原；未命名文档关闭或保存后草稿随文档列表移除。
- 保留：KaTeX 数学（含宏定义、单美元内联公式）、MathML、代码高亮（Shiki 白名单按需加载）、标题 slug 锚点与页内跳转、GFM 表格/任务列表。
- 不识别 shebang：Markdown 仍按 `.md` / `.markdown` 扩展名判定，其他文本格式按 Shiki 扩展名映射判定。
- 设置窗口保留：外观、编辑器、数学、隐私、关于（编辑器分区为后续迭代新增）。
- 不提供：所见即所得、Git、扩展系统、Office 预览。图表渲染、源码/分栏视图与 HTML/PDF 导出为后续迭代新增。

## 2. 技术选型

| 项 | 选型 | 理由 |
|---|---|---|
| 壳 | Tauri 2（Rust） | 官方插件覆盖窗口/文件对话框/状态持久化；系统 WebView2，无 Chromium 捆绑 |
| 前端 | React 19 + TypeScript + Vite | 与 panda-live 一致，模块可直接移植 |
| Markdown | remark/rehype + remark-gfm + remark-math + rehype-katex + DOMPurify | 直接移植 `panda-live/src/formats/markdown/preview.ts` |
| 代码高亮 | Shiki（`shiki/core` + 常用语言白名单） | 见 §5 体积优化 |
| 样式 | 移植 `markdown.css` + `base.css` 子集 | 剔除 Git/Office 相关规则；编辑与图表样式按需补回 |
| i18n | 移植 `src/i18n`（中文为 key + 英文表） | 零耦合 |
| 设置存储 | Tauri `store` 插件（JSON 持久化） | 替代 Electron 的 settings IPC |

### 前置条件（已就绪）

- **Go 工具链**：Go 1.27.4（winget `GoLang.Go`，用户自行安装）。
- **Wails CLI**：v2.17.1（`go install github.com/wailsapp/wails/v2/cmd/wails@latest`，GOPROXY 用 goproxy.cn）。
- **WebView2 运行时**：本机已具备（158.0.4370.45），`wails doctor` 确认 Installed。
- **Node/npm**：22.23.4 / 10.9.9，`wails doctor` 确认 Installed。
- **无需 MSVC / gcc**：`wails doctor` 与 `wails build` 实测确认 Windows 上 Wails 不依赖 MSVC 或 MinGW。

## 3. 目录结构（规划）

```
panda-live-lite/
├── doc/
│   └── plan.md              # 本文档
├── main.go                  # Wails 入口（窗口配置、Bind）
├── app.go                   # Go 后端方法（文件读取、设置、对话框）
├── go.mod / go.sum
├── wails.json               # Wails 配置（outputfilename 等）
├── build/                   # 图标、打包资源、构建产物（build/bin）
└── frontend/                # 前端（React + TS + Vite）
    ├── index.html
    ├── package.json / vite.config.ts / tsconfig.json
    ├── wailsjs/             # Wails 自动生成的 Go 绑定
    └── src/
        ├── app/             # App.tsx、SettingsDialog、标签栏、文件树、大纲
        ├── render/          # code-highlight.ts、math/（katex/mathml）
        ├── formats/         # markdown/（preview/myst/md-node）
        ├── services/        # settings-store、theme、document-manager（文件与文档读写简化版）
        ├── shared/          # slug.ts、settings.ts
        ├── i18n/            # 移植
        └── styles/          # markdown.css、base.css 子集
```

## 4. 实施阶段

### P0 工具链与骨架 ✅（2026-12-04 完成）

1. 安装 Go 1.27.4 与 Wails CLI v2.17.1（GOPROXY 用 goproxy.cn，官方代理被拒）。
2. `wails init -t react-ts` 生成骨架（临时目录初始化后合并，保留 doc/）。
3. 修正 `wails.json` 的 `outputfilename` 与 `main.go` 窗口标题为 Panda Live Lite。
4. 验证：`npm install` + `npm run build` 通过；`go build` 与 `wails build` 均成功，产物 `build/bin/panda-live-lite.exe` 约 **12 MB**（前端 dist 仅 385 KB）。`wails doctor` 确认无需 MSVC/gcc。

### P1 桥接层与设置

1. 在 `app.go` 实现 Go 后端方法：打开/读取 Markdown 文件、设置读写（持久化到 `%APPDATA%`）、文件选择对话框、外部链接打开。
2. 前端通过 `wailsjs` 生成的绑定调用；定义 `window.panda` 兼容层以复用 panda-live 模块。
3. 移植 `settings-store`（改走 Go 后端）、`shared/settings.ts`、`theme.ts`。
4. 验证：设置持久化、主题切换、打开文件。

### P2 移植渲染管线

1. 复制 `formats/markdown/preview.ts`、`myst.ts`、`md-node.ts`、`render/code-highlight.ts`、`render/math/*`、`shared/slug.ts`。
2. Shiki 改为语言白名单（见 §5）。
3. 移植 `markdown.css` 与 `base.css` 子集。
4. 验证：单元级——同一 Markdown 输入在 panda-live 与 lite 渲染结果一致（抽查数学/代码/表格/锚点）。

### P3 UI

1. 标签栏（打开/关闭/锁定/拖动排序；未保存标记为后续迭代新增）、文件树（仅 Markdown 过滤）、预览面板、大纲（Markdown 标题）、设置窗口（初始 4 分区，后续新增编辑器分区）、状态栏。
2. 拒绝非 Markdown：文件对话框过滤 + 打开时校验。
3. 验证：手动走查 + 截图。

**P3 实施结果（2026-12-05）**：标签栏（多文档打开/切换/关闭）、Markdown 文件树（目录按需加载）、预览面板、标题大纲（点击定位）、四分区设置窗口（外观/数学/隐私/关于）、状态栏均已落地。Go 侧新增 `OpenDirectoryDialog` 供文件树选择根目录；主题变量移植到 `styles/theme.css`（light/dark + 8 款 glass）。`go vet`、`tsc --noEmit`、`wails build` 通过；产物 15 MB（前端 dist 3.6 MB）。运行时手动走查与截图尚未执行。后续迭代在此基座上增加了编辑、源码/分栏模式、图表渲染与五分区设置。

### P4 构建与打包

1. `wails build` 已验证可产出单文件 exe。
2. `wails build -nsis` 生成安装包。Wails 只检查 `makensis` 是否在 PATH；直接复用 electron-builder 缓存的 NSIS 3.0.4.1（`%LOCALAPPDATA%\electron-builder\cache\nsis-3.0.4.1\nsis-3.0.4.1-w8az6`），**未新装软件、未改 wails.json 配置**。
3. 实测体积（2026-12-05）：

| 产物 | 字节 | MiB |
|---|---:|---:|
| Wails Lite 安装包 `panda-live-lite-amd64-installer.exe` | 7,167,420 | 6.84 |
| Wails Lite 单文件 exe | 15,463,936 | 14.75 |
| Electron Lite 安装包（早前实测，产物已清理） | 124,141,367 | 118.39 |
| Electron Full 安装包 | 141,723,455 | 135.16 |

对比 Electron Lite：安装包缩小约 **17.3 倍**，节省约 **111.6 MiB**。安装包内已包含 WebView2 bootstrapper（`MicrosoftEdgeWebview2Setup.exe`，1.8 MB），用于旧机器缺失运行时时引导安装。
4. 待验证：安装包实际安装与运行（需在桌面环境手动执行）。

### P5 测试与文档（完成）

1. 按 M55 断言拆成分层测试，不引入 Electron/Playwright：
   - `app_test.go`（6 项）：Markdown 扩展名读取（含大小写与 `.markdown`）、非 Markdown/无扩展名拒绝、读取不修改源文件、目录只列 Markdown 与子目录、设置持久化、外链协议白名单。
   - `frontend/test/unit/bridge.test.ts`（2 项）：`window.panda` 单一实例、桥接面只包含已授权的文档读写/监听与会话能力，无文件管理通道。
   - `frontend/test/unit/render-markdown.test.ts`（4 项）：标题 slug 与大纲、KaTeX 数学、GFM 表格、非白名单围栏保留纯文本、原始 HTML 脚本消毒。
   - `frontend/test/unit/code-highlight.test.ts`（3 项）：语言别名、白名单高亮、白名单外退化纯文本。
   - `frontend/test/unit/settings.test.ts`（3 项）：设置分组、范围校验、局部补丁；后续补入编辑器分组断言。
   - `frontend/test/unit/ui.test.tsx`（3 项）：设置分区、状态栏、标签栏动作；后续补入编辑器分区与未保存圆点断言。
2. 运行方式：根目录 `go test ./...`；前端 `cd frontend && npm test`（Vitest 5.1.2 + jsdom 31.0.1，均为本地 devDependency）。
3. 验证结果：Go 6/6、前端 15/15 通过；`go vet`、`tsc --noEmit`、`npm run build`、`wails build` 通过。产物 exe 15 MB、前端 dist 3.6 MB；构建仍提示单 chunk 超过 500 kB，属已知打包结构。
4. 运行时手动走查与 NSIS 安装包实际安装仍待桌面执行；项目未初始化 git。

## 5. 体积优化：Shiki 语言白名单

Electron Lite 的 13 MB 产物中约 9.3 MB 是 Shiki 全量语言分包（309 个 chunk，含 emacs-lisp、vue-vine 等）。Wails 版改用 `shiki/core` + 显式导入常用语言：

- 白名单（初版）：javascript, typescript, tsx, jsx, python, java, c, cpp, csharp, go, rust, json, yaml, toml, xml, html, css, scss, sql, bash/shell, markdown, latex, php, ruby, swift, kotlin。
- 白名单外语言退化为纯文本（`codeToHtml` 前校验）。
- 预计前端 JS 从 ~10.5 MiB 降到 ~2–3 MiB。

## 6. 风险与对策

| 风险 | 对策 |
|---|---|
| Go 模块代理被拒（官方 proxy 已实测 Bad Gateway） | 使用 goproxy.cn 镜像 |
| WebView2 运行时缺失（旧机器） | Wails 内置引导；文档注明 |
| 移植模块存在隐藏 Electron 依赖 | P1/P2 逐文件 grep `window.panda`，逐个适配 |
| Shiki 白名单遗漏常用语言 | 白名单可配置；退化纯文本不报错 |
| 体积仍不达标 | 检查 Wails 打包选项（压缩 UPX、资源剔除） |

## 7. 不做的事

- 不修改 `panda-live` 现有代码（除非移植时发现必须修复的 bug，先报告）。
- 初始版本不引入 Git、导出能力；编辑能力为后续确认扩展，保持显式保存且不做草稿。导出能力后续新增，PDF 导出依赖系统 Edge 无头打印。
- 不做自动更新（后续可评估 Wails 生态的更新方案）。
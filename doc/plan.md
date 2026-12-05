# Panda Live Lite（Wails 版）实施计划

> 状态：P0 已完成（2026-12-04）。路线由 Tauri 改为 **Wails 2（Go + 系统 WebView2）**，原因：本机安装 MSVC 受限，而 `wails doctor` 实测确认 Windows 上 Wails 仅需 WebView2 + Node，无需 MSVC/gcc。后续按 P1–P5 实施。

## 1. 目标与范围

基于 `panda-live` 的 Lite 档位（`doc/panda-live-lite-plan.md` 已确认的范围），用 **Wails 2 + 系统 WebView2** 新建独立项目 `panda-live-lite`，替代 Electron Lite 档位，把安装包从 ~118 MB 降到 10–20 MB 量级。

### 功能范围（沿用 Lite 档位决策）

- 仅 Markdown 只读预览；非 Markdown 文件拒绝打开。
- 保留：KaTeX 数学（含宏定义、单美元内联公式）、MathML、代码高亮（Shiki 白名单按需加载）、标题 slug 锚点与页内跳转、GFM 表格/任务列表。
- 不识别 shebang：仅按 `.md` / `.markdown` 扩展名判定 Markdown（与 `panda-live-lite-implementation.patch` 中已确认的 Lite 范围一致）。
- 设置窗口仅保留：外观、数学、隐私、关于（与 Electron Lite 收敛一致）。
- 不提供：编辑、源码视图、分栏、所见即所得、图表渲染、HTML/PDF 导出、Git、扩展系统、PDF/Office 预览。

## 2. 技术选型

| 项 | 选型 | 理由 |
|---|---|---|
| 壳 | Tauri 2（Rust） | 官方插件覆盖窗口/文件对话框/状态持久化；系统 WebView2，无 Chromium 捆绑 |
| 前端 | React 19 + TypeScript + Vite | 与 panda-live 一致，模块可直接移植 |
| Markdown | remark/rehype + remark-gfm + remark-math + rehype-katex + DOMPurify | 直接移植 `panda-live/src/formats/markdown/preview.ts` |
| 代码高亮 | Shiki（`shiki/core` + 常用语言白名单） | 见 §5 体积优化 |
| 样式 | 移植 `markdown.css` + `base.css` 子集 | 剔除编辑/Git/图表相关规则 |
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
        ├── services/        # settings-store、theme、document-manager（只读简化版）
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

1. 标签栏（打开/关闭/未保存标记不需要——只读）、文件树（仅 Markdown 过滤）、预览面板、大纲（Markdown 标题）、设置窗口（4 分区）、只读状态栏。
2. 拒绝非 Markdown：文件对话框过滤 + 打开时校验。
3. 验证：手动走查 + 截图。

**P3 实施结果（2026-12-05）**：标签栏（多文档打开/切换/关闭）、Markdown 文件树（目录按需加载）、预览面板、标题大纲（点击定位）、四分区设置窗口（外观/数学/隐私/关于）、只读状态栏均已落地。Go 侧新增 `OpenDirectoryDialog` 供文件树选择根目录；主题变量移植到 `styles/theme.css`（light/dark + 8 款 glass）。`go vet`、`tsc --noEmit`、`wails build` 通过；产物 15 MB（前端 dist 3.6 MB）。运行时手动走查与截图尚未执行。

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
   - `frontend/test/unit/bridge.test.ts`（2 项）：`window.panda` 单一实例、仅暴露 `fs`/`settings`/`shell` 只读面，无写入/保存/删除通道。
   - `frontend/test/unit/render-markdown.test.ts`（4 项）：标题 slug 与大纲、KaTeX 数学、GFM 表格、非白名单围栏保留纯文本、原始 HTML 脚本消毒。
   - `frontend/test/unit/code-highlight.test.ts`（3 项）：语言别名、白名单高亮、白名单外退化纯文本。
   - `frontend/test/unit/settings.test.ts`（3 项）：设置分组仅外观/数学/隐私、范围校验、局部补丁。
   - `frontend/test/unit/ui.test.tsx`（3 项）：设置四分区且无禁用项、只读状态栏、标签栏仅打开/文件夹/设置动作。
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
- 不引入 Git、编辑、导出能力。
- 不做自动更新（后续可评估 Wails 生态的更新方案）。
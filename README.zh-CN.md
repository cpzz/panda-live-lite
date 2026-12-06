# Panda Live Lite

[English](README.md) | 简体中文

Panda Live Lite 是基于 Wails 2（Go + 系统 WebView2）与 React/TypeScript 的轻量级只读 Markdown 预览器，是 Panda Live 的轻量版本：只做本地预览，不含编辑器、Git、导出和图表渲染。

## 主要特性

- **只读 Markdown 预览** —— GFM 表格与任务列表、KaTeX 数学公式、MathML、标题锚点与页内跳转、MyST 页签，以及经过消毒的 HTML。
- **代码高亮** —— Shiki 使用显式语言白名单；白名单外的语言退化为纯文本，不额外加载语法包。
- **工作区** —— 支持多个文件夹根目录，文件树按需加载且只显示 Markdown；支持把文件或文件夹拖入窗口打开。
- **会话恢复** —— 自动记住上次打开的工作区文件夹、文档标签（含锁定状态与顺序）和当前文件；重启后自动恢复，已失效的路径会跳过。会话保存在 `%APPDATA%\Panda Live Lite\session.json`。
- **文档标签** —— 可同时打开多个文档并锁定/解锁；锁定的标签不可关闭，也不会被新文件替换。文件图标显示在名称前；标签超出宽度时使用右侧成组的左右按钮滚动；「全部标签」图标按钮可打开可滚动的文档列表，底部固定「关闭全部」，关闭前会确认并保留锁定标签。
- **窗口与标题栏** —— 无边框自绘标题栏，可拖动窗口，右上角提供最小化 / 最大化（还原）/ 关闭按钮。
- **导航** —— 边栏提供「工作区 / 大纲」双标签且可折叠；状态栏最左侧是设置入口，后接 `|` 分隔栏、当前文档的完整路径，以及文件大小与最后修改时间。
- **查找** —— `Ctrl+F` 打开查找工具栏，支持区分大小写、全词匹配与正则；高亮通过 CSS Custom Highlight 实现，不修改渲染后的 DOM。
- **设置** —— 外观、数学、隐私、关于四个分区，持久化到 `%APPDATA%\Panda Live Lite\settings.json`。
- **双语界面** —— 简体中文与英文。

## 功能范围

仅支持 `.md` 与 `.markdown` 文件（扩展名大小写不敏感），单文件上限 32 MiB。按设计不识别 shebang。

不包含：编辑与源码视图、Git、HTML/PDF 导出、图表渲染、PDF/Office 预览、扩展系统。

## 环境要求

| 组件 | 要求 |
|---|---|
| 操作系统 | Windows 10/11，需 WebView2 Runtime（Windows 11 与较新的 Windows 10 已自带） |
| Go | 1.26 或更高 |
| Node.js / npm | Node 20.19+ 或 22.12+（已在 22.23.4 / 10.9.9 验证） |
| Wails CLI | v2.17.1 |
| NSIS | 仅 `wails build -nsis` 需要，要求 `makensis` 在 `PATH` 中 |

Windows 上不需要 MSVC 或 gcc 工具链。

## 从源码编译

```bash
# 1. 安装 Wails CLI（确保 %USERPROFILE%\go\bin 在 PATH 中）
go install github.com/wailsapp/wails/v2/cmd/wails@v2.17.1

# 若官方 Go 代理不可达，可先设置镜像：
go env -w GOPROXY=https://goproxy.cn,direct

# 2. 安装前端依赖
cd frontend
npm install
cd ..

# 3. 检查环境
wails doctor

# 4. 开发模式（热更新，原生窗口 + Go 绑定）
wails dev

# 5. 生成生产版 exe
wails build
# -> build/bin/panda-live-lite.exe（约 15 MiB）

# 6. 可选：生成 NSIS 安装包（内含 WebView2 引导程序）
wails build -nsis
# -> build/bin/panda-live-lite-amd64-installer.exe（约 7 MiB）
```

注意：`frontend/` 目录下的 `npm run dev` 只是在浏览器中启动 Vite，没有 `window.panda` 桥接、没有原生文件对话框，也不支持原生拖放，不能当作应用运行。请使用 `wails dev` 或生成的 exe。

## 测试

```bash
go test ./...
go vet ./...

cd frontend
npm test
npm run build
```

## 目录结构

```text
panda-live-lite/
├── main.go, app.go          # Wails 入口与 Go 后端绑定
├── wails.json               # Wails 项目配置
├── build/                   # 图标、Windows 安装包资源、build/bin 产物
├── doc/plan.md              # 实施计划与验证记录
└── frontend/
    ├── src/app/             # 布局、边栏、标签、预览、设置、图标
    ├── src/formats/markdown/# Markdown 解析与 MyST 指令
    ├── src/render/          # Shiki 高亮与 KaTeX 配置
    ├── src/services/        # 设置存储、大纲、查找、主题
    ├── src/shared/          # window.panda 桥接、设置类型
    ├── src/styles/          # 主题变量与 Markdown 样式
    └── test/unit/           # Vitest 单元测试
```

## 运行时依赖

exe 已内嵌前端资源，不需要 Node.js、Go 或第三方运行库。唯一系统依赖是 WebView2 Runtime：NSIS 安装包内附 `MicrosoftEdgeWebview2Setup.exe`，检测到缺失时会自动引导安装；单独分发 exe 时，目标机器需预先具备该运行时。

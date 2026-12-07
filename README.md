# Panda Live Lite

[English](README.en.md) | 简体中文

Panda Live Lite 是一款本地 Markdown 阅读工具，支持 GFM、数学公式、代码高亮、PlantUML/Mermaid 图表与 MyST 扩展，提供多文件夹工作区、多文档标签、大纲导航、查找和会话恢复。

## 主要特性

- **完整排版** —— GFM 表格与任务列表、数学公式与 MathML、标题锚点与页内跳转、MyST 页签。
- **代码高亮** —— 按需加载 Shiki 全部语言；未知语言以纯文本显示。
- **图表渲染** —— `plantuml` / `puml` / `uml` 与 `mermaid` / `mmd` 代码块在隔离沙箱中渲染为 SVG；`svg` 代码块消毒后直接内联显示，来源均经安全校验。
- **内嵌图片** —— 自动加载文档相对路径的本地图片与网络图片；图片与图表可通过悬停按钮放大查看，支持缩放、拖拽平移与页宽适配。
- **工作区** —— 支持多个文件夹根目录，每个根目录可单独刷新或移除；文件树只显示 Markdown 文件；支持把文件或文件夹拖入窗口打开。
- **会话恢复** —— 自动记住上次打开的工作区文件夹、文档标签（含锁定状态与顺序）和当前文件；重启后自动恢复，已失效的路径会跳过。
- **文档标签** —— 可同时打开多个文档并锁定/解锁；锁定的标签不可关闭，也不会被新文件替换。标签可拖动排序，锁定标签始终置顶且可在锁定组内排序；顺序随会话保存。同一文件从工作区或文档链接打开时复用同一个标签，不会重复。文件图标显示在名称前；标签超出宽度时使用右侧成组的左右按钮滚动；「全部标签」图标按钮可打开可滚动的文档列表，底部固定「关闭全部」，关闭前会确认并保留锁定标签。
- **外部变更自动重载** —— 已打开文档在磁盘上被其他程序修改后会自动刷新显示，并保留当前滚动位置；文件被删除或改名时保留标签和最后渲染内容，状态栏显示文件不可用。
- **窗口与标题栏** —— 无边框标题栏，可拖动窗口，右上角提供最小化 / 最大化（还原）/ 关闭按钮，关闭时会确认。
- **导航** —— 边栏提供「工作区 / 大纲」双标签且可折叠；状态栏最左侧是设置入口，后接 `|` 分隔栏、当前文档的完整路径，以及文件大小与最后修改时间。
- **查找** —— `Ctrl+F` 打开查找工具栏，支持区分大小写、全词匹配与正则。
- **设置** —— 外观、数学、隐私、关于四个分区，改动即时生效。
- **双语界面** —— 简体中文与英文。

## 功能范围

仅支持 `.md` 与 `.markdown` 文件（扩展名大小写不敏感）。

不包含：编辑与源码视图、Git、HTML/PDF 导出、PDF/Office 预览、扩展系统。

## 环境要求

| 组件 | 要求 |
|---|---|
| 操作系统 | Windows 10/11，需 WebView2 Runtime（Windows 11 与较新的 Windows 10 已自带） |
| Go | 1.26 或更高 |
| Node.js / npm | Node 20.19+ 或 22.12+（已在 22.23.4 / 10.9.9 验证） |
| Wails CLI | v2.17.1 |

Windows 上不需要 MSVC 或 gcc 工具链。

## 从源码编译

```bash
# 安装 Wails CLI（确保 %USERPROFILE%\go\bin 在 PATH 中）
go install github.com/wailsapp/wails/v2/cmd/wails@v2.17.1

# 若官方 Go 代理不可达，可先设置镜像：
go env -w GOPROXY=https://goproxy.cn,direct

# 生成 exe：Wails 会自动安装前端依赖并重新生成 JS/TS 绑定，
# 无需单独执行前端构建命令。
wails build
# -> build/bin/panda-live-lite.exe（约 15 MiB）
```

## 测试

```bash
go test ./...
go vet ./...
```

前端测试依赖生成的绑定，需先运行一次 `wails build`，然后：

```bash
cd frontend
npm test
```

## 目录结构

```text
panda-live-lite/
├── main.go                  # 极简入口，调用 backend.Run()
├── wails.json               # Wails 项目配置
├── build/                   # 图标、Windows 构建资源、build/bin 产物
├── backend/                 # Go 后端实现包
│   ├── run.go, app.go       # Wails 启动配置与绑定方法
│   └── frontend/dist/       # Vite 生成并由 Go 嵌入的前端资源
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

exe 已内嵌前端资源，不需要 Node.js、Go 或第三方运行库。唯一系统依赖是 WebView2 Runtime，目标机器需预先具备该运行时。

---
title: 嵌入 HTML 的 Markdown 写法示范
tags: [markdown, html, 预览, 示范]
version: 1
---

# 嵌入 HTML 的 Markdown 写法示范

在 **Panda Live Lite** 里，Markdown 中的 HTML 有两条渲染通道，本文件逐项示范。

## 两种嵌入方式一览

| 方式 | 写法 | 渲染结果 | 适用场景 |
| --- | --- | --- | --- |
| 代码块围栏 | ` ```html ` 包裹完整 HTML | 沙箱 iframe 实时预览，`<style>` / `<script>` 全支持 | 交互演示、组件原型、完整页面 |
| 原生行内 HTML | 直接写 `<div>`、`<table>` 等标签 | 经 DOMPurify 消毒后内联渲染 | 表格、折叠块、排版微调 |

> 围栏语言大小写不敏感：` ```html `、` ```HTML `、` ```Html ` 都会进入 iframe 预览。

## 一、```html 代码块：iframe 实时预览

每个 ```html 围栏都会开启一个独立的本地会话，内容渲染进沙箱 iframe（`allow-scripts allow-same-origin allow-forms`），高度自动贴合内容，并随编辑器主题切换重绘。

### 1.1 完整 HTML 文档（含样式与脚本）

```html
<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: system-ui, sans-serif; margin: 16px; }
    .card { border: 1px solid #d0d7de; border-radius: 8px; padding: 16px; }
    button { padding: 6px 14px; border-radius: 6px; border: 1px solid #d0d7de; cursor: pointer; }
    #count { font-weight: 700; color: #0969da; }
  </style>
</head>
<body>
  <div class="card">
    <h3>计数器演示</h3>
    <p>当前计数：<span id="count">0</span></p>
    <button id="btn">点我 +1</button>
  </div>
  <script>
    let n = 0;
    document.getElementById("btn").addEventListener("click", () => {
      n += 1;
      document.getElementById("count").textContent = String(n);
    });
  </script>
</body>
</html>
```

### 1.2 同一文件中的第二个代码块（各自独立会话）

```html
<div style="display:flex;gap:8px;flex-wrap:wrap">
  <span style="background:#dbeafe;padding:4px 10px;border-radius:999px">标签 A</span>
  <span style="background:#dcfce7;padding:4px 10px;border-radius:999px">标签 B</span>
  <span style="background:#fef9c3;padding:4px 10px;border-radius:999px">标签 C</span>
</div>
```

## 二、原生行内 HTML：消毒后内联渲染

不放在代码块里、直接写在 Markdown 正文中的 HTML 标签会保留语义并内联渲染。

### 2.1 折叠块（details/summary）

<details>
<summary>点击展开隐藏内容</summary>

这是被折叠的正文，支持 **Markdown 之外的原生 HTML 排版**。

</details>

### 2.2 排版辅助标签

- 下划线：<u>带下划线的文字</u>
- 高亮：<mark>被标记的文字</mark>
- 键盘按键：<kbd>Ctrl</kbd> + <kbd>S</kbd>
- 上标下标：H<sub>2</sub>O，x<sup>2</sup>

### 2.3 消毒规则（DOMPurify）

| 标签/属性 | 结果 |
| --- | --- |
| `<div>` `<table>` `<details>` `<u>` `<mark>` `<kbd>` | 保留 |
| `<script>` `<style>` `<iframe>` `<object>` `<embed>` `<form>` `<base>` | 移除 |
| `onclick` 等事件属性 | 移除 |
| `srcdoc` 属性 | 移除 |

> 提示：行内 HTML 里的 `<style>`、`<script>` 会被消毒移除，需要样式和脚本时请改用 ```html 代码块。

## 三、相对路径引用本地资源

iframe 会话以 **Markdown 文件所在目录**为根目录，因此块内引用相对路径的本地资源可以正常加载。下面这张图引用的是 `examples/assets/local-image.png`：

```html
<figure style="margin:0">
  <img src="assets/local-image.png" alt="本地图片" style="max-width:100%;border-radius:8px">
  <figcaption style="color:#656d76;font-size:13px;margin-top:6px">相对路径 assets/local-image.png</figcaption>
</figure>
```

同理，块内可以写 `<link rel="stylesheet" href="assets/site.css">`、`<script src="assets/app.js"></script>`，只要文件位于 Markdown 文件目录（或其子目录）下即可。

## 四、常见写法速查

1. **完整页面**：```html 内写 `<!doctype html>` 开头的完整文档，样式脚本全可用。
2. **片段**：```html 内只写 `<div>` 片段，iframe 会自动补齐基础文档结构。
3. **大小写**：` ```HTML ` 与 ` ```html ` 等价，围栏语言统一按小写匹配。
4. **高度**：iframe 高度自动贴合内容（80–4000px），无需手动指定。
5. **未保存文档**：未命名文档中的 ```html 块同样可以预览，会话文件名自动生成为 `untitled.html`。
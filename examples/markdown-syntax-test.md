---
title: Markdown 语法验收文档
tags: [markdown, wails, lite, 验收]
version: 1
---

# Markdown 语法验收文档

本文件用于在 **Panda Live Lite** 中逐项验证 Markdown 预览管线的正确性。建议在「工作区」中打开 `examples` 目录，再打开本文件；左侧大纲可用于定位章节。

## 检查方法

1. 按「测试目录」中的编号顺序执行；点击编号会跳转到对应的测试位置。
2. 每个测试位置都有 **期望（Tx.y）** 说明，对照预览的实际显示逐项判断。
3. 在「测试目录」的「实际结果」列填写 `√` / `×`；不符项在同一单元格写明现象。
4. 需要联网的项目已单独标注；离线时网络图片显示破图属于环境限制，不是渲染错误。
5. 代码高亮、公式、图表会随主题（浅色/深色）切换重绘；在「设置 → 外观」切换主题后回到本文件复查。

## 测试目录

| 编号 | 测试内容 | 期望结果（摘要） | 实际结果 |
| --- | --- | --- | --- |
| [T1.1](#t1-1) | 标题层级、大纲、重复标题 slug | H1–H6 层级正确、大纲齐全；重复标题第二项锚点为 `重复标题-1`；页内跳转定位并高亮 |  |
| [T1.2](#t1-2) | 行内格式、转义、实体、硬换行 | 强调/删除线/行内代码正确；转义按字面显示、实体解码；硬换行生效；`kbd` / `mark` 保留语义 |  |
| [T1.3](#t1-3) | 多级列表与任务列表 | 有序/无序列表缩进正确；任务列表显示复选框但不可点击 |  |
| [T1.4](#t1-4) | 引用、分隔线、表格 | 嵌套引用与三列对齐表格正常；超宽表格横向滚动，不撑破面板 |  |
| [T1.5](#t1-5) | 脚注 | 正文出现上标引用；文末 `Footnotes` 区块及返回箭头可用 |  |
| [T1.6](#t1-6) | 原始 HTML 与消毒 | `details` 可折叠；`kbd` / `mark` / `u` 保留；`<script>`、事件属性被移除，无弹窗 |  |
| [T2.1](#t2-1) | 页内跳转 | 中文 slug 保留汉字；`-1` 后缀正确；HTML 锚点可跳转；`#` 回到顶部 |  |
| [T2.2](#t2-2) | 本地文件跳转 | 中文路径（编码/原始写法）与上级、子目录 Markdown 都在新标签页打开 |  |
| [T2.3](#t2-3) | 外部与系统链接 | 外部链接弹确认后用默认浏览器打开；裸链接自动识别；`mailto` / `tel` 交给系统 |  |
| [T2.4](#t2-4) | 被拒绝的链接 | `javascript:` 的 href 被移除；根路径被拦截；点击无反应 |  |
| [T3.1](#t3-1) | 本地/网络/data URL/SVG 图片 | 相对路径按当前文档目录解析；本地 SVG 消毒后显示；网络图片需联网；缺失图片显示破图 |  |
| [T3.2](#t3-2) | 大图占位与手动加载 | 超过 1 MB 的本地图片显示占位与加载按钮；点击后加载原图并出现放大按钮 |  |
| [T3.3](#t3-3) | 图片链接与悬停放大 | 点击图片触发外链确认；悬停出现放大按钮；点击按钮打开查看器 |  |
| [T4.1](#t4-1) | 图片与图表查看器 | 默认 100% 且最大化；30%–1000% 缩放、快捷键、拖拽平移、页宽适配、`Esc` 关闭；PNG/SVG 均支持 |  |
| [T5.1](#t5-1) | Shiki 代码高亮 | 主流语言与别名正确着色；无语言/未知语言保持纯文本；复制按钮可用；主题切换后颜色更新 |  |
| [T6.1](#t6-1) | PlantUML | 完整标记、自动包裹、`puml` / `uml` 别名均渲染为 SVG |  |
| [T6.2](#t6-2) | Mermaid | flowchart、sequence、`mmd` 别名均渲染为 SVG |  |
| [T6.3](#t6-3) | 图表错误与安全校验 | 非法语法、`!include`、外部 `click` 外链显示错误卡片，其他内容正常 |  |
| [T6.4](#t6-4) | 内联 SVG 围栏 | `svg` 代码块消毒后内联显示；脚本与外部链接被移除；悬停可放大查看 |  |
| [T7.1](#t7-1) | 数学公式 | 行内/块级/多行公式排版正确；KaTeX 带可访问结构；原始 MathML 保留；错误公式可见；`\(...\)` 不解析 |  |
| [T8.1](#t8-1) | 反引号围栏 MyST tab-set | 页签可切换；页签内 Markdown（含代码块）正常渲染 |  |
| [T8.2](#t8-2) | 冒号围栏 MyST tab-set | 三个页签可切换，内容与围栏边界正确 |  |
| [T8.3](#t8-3) | MyST grid | 按 3 列排布并显示边框；列内 Markdown 正常 |  |
| [T8.4](#t8-4) | 不支持的 MyST 指令 | `{note}` 等指令原样显示，不丢失内容 |  |
| [T9.1](#t9-1) | 已知边界 | 边界表中的各项均按描述降级，不崩溃 |  |

---

## 1. 文本与结构

### 1.1 标题与大纲

H1/H2/H3 已用于本文档的章节结构，下面列出 H4/H5/H6；各级标题都应出现在右侧「大纲」面板中，层级与字号递减。

#### H4 标题

##### H5 标题

###### H6 标题

重复标题（第一次）：本段所在标题的锚点应为 `重复标题`。

重复标题（第二次仅用于 slug 后缀测试时，也可直接复制本行观察 `-1`）：见下方两个同名标题。

### 重复标题

第一个同名标题。

### 重复标题

第二个同名标题：锚点应为 `重复标题-1`。

- [跳到第二个「重复标题」](#重复标题-1)
- [跳到显式 HTML 锚点](#jump-target)
- [回到文档顶部](#)

<a id="jump-target"></a>

<a id="t1-1"></a>

**期望（T1.1）**：H1–H6 层级与字号递减并出现在右侧「大纲」；重复标题第二次的锚点为 `重复标题-1`。点击以上链接后视图平滑滚动到目标，目标短暂高亮；「回到文档顶部」滚动到文章起始处。

### 1.2 行内格式与换行

普通文本、**加粗**、*斜体*、***加粗斜体***、~~删除线~~、`行内代码`、<kbd>Ctrl</kbd>、<mark>高亮</mark>。

这一行用反斜杠强制换行：\
这是反斜杠换行后的第二行。

（两个空格结尾的硬换行会留下尾随空格，为避免版本控制告警，本文改用上面的反斜杠写法验证硬换行。）

转义符：\*这不是斜体\*、\[这不是链接\]、\`这不是代码\`。

实体：`&amp;`、`&lt;`、`&gt;`、`&copy;`、`&#169;`。

<a id="t1-2"></a>

**期望（T1.2）**：加粗/斜体/删除线/行内代码正确渲染；硬换行生效；转义符号按字面显示、实体解码；`kbd` / `mark` 保留 HTML 语义。

### 1.3 列表

无序列表：

- 一级项目 A
- 一级项目 B
  - 二级项目 B1
  - 二级项目 B2
    - 三级项目 B2a
- 一级项目 C

有序列表：

1. 第一步
2. 第二步
   1. 子步骤 2.1
   2. 子步骤 2.2
3. 第三步

任务列表（只用于展示状态，预览中复选框不可点击）：

- [x] 完成项
- [ ] 未完成项
  - [x] 嵌套完成项

<a id="t1-3"></a>

**期望（T1.3）**：无序与有序列表的多级缩进正确、序号连续；任务列表显示勾选状态，但预览中复选框不可点击。

### 1.4 引用、分隔线与表格

> 一级引用
>
> > 嵌套引用
> >
> > - 引用中的列表
> > - 第二项

---

| 左对齐 | 居中 | 右对齐 |
| :--- | :---: | ---: |
| `代码` | **加粗** | [链接](https://example.com) |
| 中文内容 | 123 | -4.5 |
| 含 `\|` 转义竖线 | 长文本自动适应 | 单元格 3 |

<a id="t1-4"></a>

**期望（T1.4）**：嵌套引用与分隔线正常；表格按左/中/右对齐排列；超宽表格在预览内横向滚动，不撑破面板。

### 1.5 脚注

这里引用脚注[^note-1]，以及第二个脚注[^note-2]。

[^note-1]: 这是脚注内容，支持 **加粗** 与 `代码`。
[^note-2]: 第二个脚注，应生成返回引用标记的箭头。

<a id="t1-5"></a>

**期望（T1.5）**：正文出现上标引用；文末出现 `Footnotes` 区块，点击箭头可跳回引用处。

### 1.6 原始 HTML 与消毒

<div><kbd>Ctrl</kbd> + <kbd>F</kbd> 可用于查找；<mark>mark</mark> 与下划线<u>underline</u>应正常显示。</div>

<details>
<summary>可折叠区域（details / summary）</summary>

折叠内容本身也是 Markdown，**加粗** 生效。

</details>

下面这段包含危险属性与脚本，预期 **只显示「安全文本」**：

<div onclick="alert('clicked')">安全文本</div><script>alert('script')</script><img src="x" onerror="alert('error')">

<a id="html-anchor">显式 HTML 锚点</a>

<a id="t1-6"></a>

**期望（T1.6）**：`<details>` 可折叠；`<kbd>` / `<mark>` / `<u>` 保留语义；`<script>`、`onclick`、`onerror` 全部被移除，页面不弹出任何对话框。

---

## 2. 跳转链接

### 2.1 页内跳转

- [跳到「重复标题」第二次](#重复标题-1)
- [跳到 HTML 锚点](#html-anchor)
- [回到顶部](#)

<a id="t2-1"></a>

**期望（T2.1）**：中文标题 slug 保留汉字；重复标题第二次追加 `-1`；percent-encoded href 能正确解码并定位；HTML 锚点与 `#` 顶部跳转生效。

### 2.2 本地文件跳转

- [打开中文链接目标](./assets/%E9%93%BE%E6%8E%A5%E7%9B%AE%E6%A0%87.md)
- [打开中文链接目标（原始路径）](./assets/链接目标.md)
- [打开上级目录 README](../README.md)
- [打开工作区同级 Markdown](./assets/子目录/本地目标.md)

<a id="t2-2"></a>

**期望（T2.2）**：以上链接都在当前应用新标签页打开对应 Markdown；中文路径（编码写法与原始写法）不报「系统找不到指定的文件」。

### 2.3 外部与系统链接

- [示例站点](https://example.com "外部链接标题")
- 裸链接自动识别：https://example.com 与 www.example.com
- 邮件：<mailto:test@example.com> 与 [电话](tel:+8613800000000)

<a id="t2-3"></a>

**期望（T2.3）**：首次点击外部链接弹出确认，确认后由默认浏览器打开；两个裸链接自动识别为可点击链接；邮件/电话交给系统处理器。

### 2.4 被拒绝的链接

- [危险协议（不应跳转）](javascript:alert(1))
- [根路径（不应跳转）](/etc/passwd)

<a id="t2-4"></a>

**期望（T2.4）**：`javascript:` 链接在消毒阶段被去掉 `href`，点击无反应；根路径链接被拦截，不打开任何文件。

---

## 3. 内嵌图片

### 3.1 本地与网络图片

![本地 PNG：渐变色块](./assets/local-image.png "本地图片标题")

![相对路径含中文目录与文件名](./assets/%E5%AD%90%E7%9B%AE%E5%BD%95/%E5%AD%90%E7%9B%AE%E5%BD%95%E5%9B%BE%E7%89%87.png)

![相对路径含中文目录与文件名（原始写法）](./assets/子目录/子目录图片.png)

![本地 SVG：消毒后显示](./assets/local-diagram.svg)

![本地 SVG：脚本与外链被移除](./assets/unsafe-diagram.svg)

![网络 PNG：W3C HTML5 Logo（需要联网）](https://www.w3.org/html/logo/downloads/HTML5_Logo_256.png)

![1x1 data URL PNG](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==)

![不存在的图片：预期显示破图占位](./assets/not-found.png)

<a id="t3-1"></a>

**期望（T3.1）**：本地相对路径按当前 Markdown 所在目录解析，中文目录/文件名（编码与原始写法）均可显示；本地 SVG 经消毒后仍可见，脚本、事件与外部链接被剥离；data URL 直接显示；网络图片依赖可访问外网；缺失文件只显示破图，不影响其余内容。

### 3.2 大图占位与手动加载

![大图：超过 1 MB 时不自动加载](./assets/large-image.png)

<a id="t3-2"></a>

**期望（T3.2）**：首次打开显示「图片较大（N MB），未自动加载」与「加载图片」按钮；点击后加载原图，并出现「放大查看」按钮。

### 3.3 图片作为链接

[![点击图片打开外部链接（需要联网）](./assets/local-image.png)](https://example.com)

<a id="t3-3"></a>

**期望（T3.3）**：悬停图片出现放大按钮；点击图片本身触发外部链接确认，点击右上角放大按钮打开查看器。

---

## 4. 图片与图表查看器

对上一节的本地 PNG、本地 SVG、下方任一图表，悬停时右上角会出现「放大查看」按钮。打开后逐项验证：

1. 默认 100% 显示；对话框默认最大化，可用标题栏按钮还原/最大化，`Esc` 关闭。
2. 工具栏百分比输入框可输入 30–1000 之间的数值；滑块步进 10%。
3. `Ctrl` + `+` / `-` / `0` 分别放大、缩小、恢复 100%；`Ctrl` + 滚轮同样生效。
4. 放大后按住内容拖拽可平移；双击内容重置偏移。
5. 「页宽显示」按视口宽度自动计算缩放；改变窗口大小后继续适配。
6. 「默认显示」恢复 100%；还原状态下可拖动右下角调整对话框大小。
7. 图片与图表（SVG）都支持上述操作。

<a id="t4-1"></a>

**期望（T4.1）**：以上 7 项全部成立；若任一项不符，在结果表中记录对应编号与现象（例如「Ctrl+滚轮未缩放」）。

---

## 5. 代码块高亮

每个代码块右上角悬停出现「复制代码」按钮，点击后短暂显示对勾。已知语言由 Shiki 按主题着色；别名会映射到规范语言；未知语言保留纯文本。

TypeScript（`ts` 别名）：

```ts
export function greet(name: string): string {
  return `Hello, ${name}!`;
}
```

JavaScript：

```js
const sum = (a, b) => a + b;
console.log(sum(1, 2));
```

Python（`py` 别名）：

```py
def fib(n: int) -> int:
    return n if n < 2 else fib(n - 1) + fib(n - 2)
```

Go：

```go
package main

import "fmt"

func main() { fmt.Println("panda") }
```

Rust：

```rust
fn main() {
    let items = vec![1, 2, 3];
    println!("{:?}", items.iter().map(|x| x * 2).collect::<Vec<_>>());
}
```

C：

```c
#include <stdio.h>

int main(void) { printf("%s\n", "hello"); return 0; }
```

C++：

```cpp
#include <vector>

int main() { std::vector<int> v{1, 2, 3}; return v.size(); }
```

C#：

```csharp
using System;

class Program { static void Main() => Console.WriteLine("hi"); }
```

Java：

```java
public class Main {
    public static void main(String[] args) { System.out.println("hi"); }
}
```

Bash（`sh` / `zsh` 走同一别名）：

```bash
#!/usr/bin/env bash
for f in *.md; do echo "$f"; done
```

SQL：

```sql
SELECT id, title FROM docs WHERE title LIKE '%panda%' ORDER BY id DESC;
```

JSON：

```json
{
  "name": "panda-live-lite",
  "features": ["markdown", "diagram", "image"],
  "enabled": true
}
```

YAML（`yml` 别名）：

```yaml
title: config
items:
  - one
  - two
```

HTML：

```html
<!doctype html>
<html lang="zh-CN"><body><p>hello</p></body></html>
```

CSS：

```css
.markdown-body img {
  max-width: 100%;
  height: auto;
}
```

XML：

```xml
<root id="1"><item>value</item></root>
```

Markdown（`md` 别名）：

```md
# 标题

- 列表
```

Diff：

```diff
- old line
+ new line
```

Dockerfile：

```dockerfile
FROM alpine:3.20
RUN echo hello
```

INI：

```ini
[server]
port = 8080
```

TOML：

```toml
[package]
name = "lite"
version = "1.0.0"
```

LaTeX：

```latex
\documentclass{article}
\begin{document}Hello\end{document}
```

PHP：

```php
<?php
echo "hello\n";
```

Ruby：

```ruby
[1, 2, 3].each { |n| puts n * 2 }
```

Kotlin：

```kotlin
fun main() = println("hello")
```

Swift：

```swift
let numbers = [1, 2, 3]
print(numbers.map { $0 * 2 })
```

R：

```r
x <- c(1, 2, 3)
print(sum(x))
```

Scala：

```scala
val xs = List(1, 2, 3)
println(xs.map(_ * 2))
```

Lua：

```lua
for i = 1, 3 do print(i) end
```

Perl：

```perl
use strict;
print "hello\n";
```

Dart：

```dart
void main() => print('hello');
```

Objective-C：

```objective-c
#import <Foundation/Foundation.h>
int main() { @autoreleasepool { NSLog(@"hello"); } return 0; }
```

无语言标记的代码块（不强制高亮）：

```
plain text without language
```

未知语言（保持纯文本，不高亮）：

```not-a-real-language
this should stay plain text
```

<a id="t5-1"></a>

**期望（T5.1）**：以上主流语言与别名按 Shiki 主题着色；无语言标记与 `not-a-real-language` 仅显示纯文本；悬停出现复制按钮且点击后短暂显示对勾；切换深浅主题后颜色随之变化。

---

## 6. PlantUML 与 Mermaid

### 6.1 PlantUML

完整标记：

```plantuml
@startuml
actor 用户
participant "编辑器" as Editor
participant "渲染管线" as Pipeline

用户 -> Editor: 输入内容
Editor -> Pipeline: 防抖重渲染
Pipeline --> Editor: HTML / SVG
Editor --> 用户: 分栏预览
@enduml
```

自动包裹（省略 `@startuml` / `@enduml`）：

```plantuml
Alice -> Bob: Hello
Bob --> Alice: OK
```

`puml` 别名：

```puml
@startuml
class Markdown {
  +parse()
  +render()
}
class Preview
Markdown --> Preview : HTML
@enduml
```

`uml` 别名：

```uml
@startuml
start
:打开文档;
if (是否 Markdown?) then (是)
  :渲染预览;
else (否)
  :显示原文;
endif
stop
@enduml
```

<a id="t6-1"></a>

**期望（T6.1）**：以上四段 PlantUML 源码都渲染为 SVG；完整 `@startuml`/`@enduml`、自动包裹、`puml` 与 `uml` 别名均可识别，中文文本不乱码。

### 6.2 Mermaid

流程图：

```mermaid
flowchart TD
    A[打开文件] --> B{识别格式}
    B -->|Markdown| C[渲染预览]
    B -->|代码| D[语法高亮]
    B -->|图表| E[绘制图形]
    C --> F[完成]
    D --> F
    E --> F
```

时序图：

```mermaid
sequenceDiagram
    participant 用户
    participant 预览
    participant 沙箱
    用户->>预览: 打开文档
    预览->>沙箱: 渲染图表源码
    沙箱-->>预览: 消毒后的 SVG
    预览-->>用户: 显示结果
```

`mmd` 别名：

```mmd
graph LR
    A[源码] --> B[解析]
    B --> C[消毒]
    C --> D[显示]
```

<a id="t6-2"></a>

**期望（T6.2）**：以上三段 Mermaid 源码都渲染为 SVG；flowchart、sequenceDiagram 与 `mmd` 别名均可识别，中文节点文字正常。

### 6.3 错误与安全校验（预期显示错误卡片）

以下源码应显示「图表渲染失败」提示，而不是崩溃或执行外部资源：

```plantuml
@startuml
!include ./secret.puml
Alice -> Bob: Hello
@enduml
```

```mermaid
flowchart TD
    A[开始] --> B[结束
```

```mermaid
graph TD
    A --> B
    click A href "https://example.com" "外链"
```

<a id="t6-3"></a>

**期望（T6.3）**：以上三段源码都显示「图表渲染失败」错误卡片；非法语法、`!include` / `!import`、远程 URL、Mermaid `click` 外链均被拦截，不执行外部资源，其他内容正常渲染。

### 6.4 内联 SVG 围栏

合法 SVG 应直接内联显示，不再显示源码：

```svg
<svg xmlns="http://www.w3.org/2000/svg" width="240" height="80" viewBox="0 0 240 80">
  <rect width="240" height="80" rx="10" fill="#eef4ff" />
  <circle cx="40" cy="40" r="18" fill="#4f8cff" />
  <text x="70" y="46" font-family="sans-serif" font-size="18" fill="#233">SVG 围栏</text>
</svg>
```

不安全 SVG 应只保留安全图形，脚本与外部链接被移除：

```svg
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="240" height="60" viewBox="0 0 240 60">
  <script>alert('script')</script>
  <rect width="240" height="60" fill="#fff0f0" />
  <a href="https://example.com" xlink:href="https://example.com"><text x="12" y="36" fill="#c00">外链应被移除</text></a>
</svg>
```

<a id="t6-4"></a>

**期望（T6.4）**：两段 `svg` 代码块都渲染为内联 SVG，不再显示源码或语法高亮；第一段保留矩形、圆与文字；第二段的 `<script>`、`href` 与 `xlink:href` 被移除，只显示安全图形，无弹窗或跳转；悬停出现放大按钮，查看器可缩放。

---

## 7. 数学公式

行内公式：$E = mc^2$，质能方程； Greek: $\alpha + \beta \neq \gamma$。

块级公式：

$$
\int_0^1 x^2 \, dx = \frac{1}{3}
$$

多行对齐：

$$
\begin{aligned}
a &= b + c \\
d &= e - f
\end{aligned}
$$

原始 MathML（行内）：<math><mi>x</mi><mo>+</mo><mn>1</mn></math>；原始 MathML（块级）：

<math display="block">
  <mrow>
    <msup><mi>a</mi><mn>2</mn></msup>
    <mo>+</mo>
    <msup><mi>b</mi><mn>2</mn></msup>
    <mo>=</mo>
    <msup><mi>c</mi><mn>2</mn></msup>
  </mrow>
</math>

语法错误示例（预期显示红色错误提示）：$\frac{1}{$

<a id="t7-1"></a>

**期望（T7.1）**：行内、块级与多行公式由 KaTeX 正确排版并带 MathML 可访问结构；块级公式与原始块级 MathML 默认左对齐；原始 MathML 被保留且消毒；错误公式显示红色 `katex-error`；`\(...\)` / `\[...\]` 不解析，显示为普通文本（见 [T9.1](#t9-1)）。在「设置 → 通用 → 数学」关闭单美元开关后，`$...$` 保持字面文本而 `$$...$$` 仍渲染。

---

## 8. MyST 扩展

### 8.1 反引号围栏：tab-set / tab-item

`````{tab-set}

````{tab-item} 计划
- 第一阶段：基础渲染
- 第二阶段：交互增强
````

````{tab-item} 实现
```python
def render(markdown: str) -> str:
    return pipeline.run(markdown)
```

页签内容完整支持 Markdown：**加粗**、`代码`、表格与图片。
````

`````

<a id="t8-1"></a>

**期望（T8.1）**：渲染为一个包含「计划」「实现」两个按钮的页签组；点击可切换内容；「实现」页签中的 Python 代码块有语法高亮，页签内 Markdown 完整生效。

### 8.2 官方冒号围栏：tab-set

::::{tab-set}

:::{tab-item} 源码模式
直接编辑 Markdown / MyST 原文。
:::

:::{tab-item} 所见即所得
双击进入富文本编辑。
:::

:::{tab-item} 预览模式
本页签即预览渲染结果。
:::

::::

<a id="t8-2"></a>

**期望（T8.2）**：官方冒号围栏同样渲染为页签组；「源码模式」「所见即所得」「预览模式」三个按钮可切换，围栏边界正确、内容不泄漏到其他页签。

### 8.3 grid 与 grid-item

````{grid} 3
:columns: 3
:outline:

```{grid-item}
**第一列**：支持加粗与列表。

- A
- B
```

```{grid-item}
**第二列**：支持代码块。

`inline code`
```

```{grid-item}
**第三列**：支持链接。

[示例站点](https://example.com)
```
````

<a id="t8-3"></a>

**期望（T8.3）**：渲染为 3 列网格并显示边框；每列中的加粗、列表、行内代码与链接都按 Markdown 渲染，列宽均匀。

### 8.4 不支持的指令（预期原样显示）

:::{note}
这不是支持的 MyST 指令，应作为普通文本显示，不生成特殊面板。
:::

<a id="t8-4"></a>

**期望（T8.4）**：`:::{note}` 与 `:::` 作为普通文本原样显示，不生成特殊面板，也不吞掉相邻内容。

---

## 9. 已知边界

| 语法 | 当前行为 |
| --- | --- |
| YAML frontmatter | 能被解析，预览中不显示正文 |
| `\(...\)` / `\[...\]` 数学定界符 | 不解析，显示为普通文本；请使用 `$...$` / `$$...$$` |
| MyST `{note}` / `{admonition}` 等指令 | 不支持，作为普通文本显示 |
| 代码块中的 `mermaid` / `plantuml` / `svg` 以外的语言 | 由 Shiki 高亮，不渲染为图形 |
| 网络图片 | 依赖运行环境可访问外网 |
| 超过 1 MB 的本地图片 | 默认不自动加载，需要点击「加载图片」 |
| 根路径与 `javascript:` 链接 | 被安全策略拦截 |

<a id="t9-1"></a>

**期望（T9.1）**：上表每一项都按「当前行为」列执行；不支持的语法以纯文本、破图或错误卡片降级，不导致预览空白、报错弹窗或应用退出。

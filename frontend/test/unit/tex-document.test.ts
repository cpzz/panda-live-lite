import { describe, expect, it } from "vitest";
import {
  isTexDocument,
  renderTexDocument,
} from "../../src/render/tex/tex-document";

const EXAMPLE = String.raw`\documentclass[fontset=fandol]{ctexart}
\usepackage{amsmath}
\usepackage{listings}

\title{Panda Live 示例}
\author{Panda}
\date{\today}

\begin{document}
\maketitle

\section{简介}
本文档用于验证 LaTeX{} 源码的高亮与编辑体验。

\section{公式}
行内公式 $E = mc^2$，以及独立公式：
\begin{equation}
  \int_0^1 x^2 \, dx = \frac{1}{3}
\end{equation}

\section{列表}
\begin{itemize}
  \item 语法高亮
  \item 自动缩进
  \item 结构折叠
\end{itemize}

\section{代码}
\begin{lstlisting}[language=Python]
def greet(name: str) -> str:
    return f"Hello, {name} !!"
\end{lstlisting}

\end{document}`;

describe("isTexDocument", () => {
  it("distinguishes bare formulas from documents", () => {
    expect(isTexDocument("x^2 + y^2 = z^2")).toBe(false);
    expect(isTexDocument(EXAMPLE)).toBe(true);
    expect(isTexDocument("\\section{Intro}\ntext")).toBe(true);
  });
});

describe("renderTexDocument", () => {
  it("renders the ctex example into headings, metadata, math, list and code", async () => {
    const html = await renderTexDocument(EXAMPLE);
    expect(html).toContain('class="standalone-tex tex-document"');
    expect(html).toContain("<h1>Panda Live 示例</h1>");
    expect(html).toContain("Panda");
    expect(html).toContain("简介");
    expect(html).toContain("公式");
    expect(html).toContain("列表");
    expect(html).toContain("代码");
    expect(html).toContain("katex");
    expect(html).toContain("<ul>");
    expect(html).toContain("<li>语法高亮</li>");
    expect(html).toContain("<li>自动缩进</li>");
    expect(html).toContain("<li>结构折叠</li>");
    expect(html).toContain('class="shiki');
    expect(html).toContain("greet");
    expect(html).not.toContain("\\documentclass");
    expect(html).not.toContain("\\begin{document}");
  });

  it("renders display equations without the environment name leaking", async () => {
    const html = await renderTexDocument(String.raw`\documentclass{article}
\begin{document}
\begin{equation}
x^2 + 1
\end{equation}
\end{document}`);
    expect(html).toContain("katex-display");
    expect(html).not.toContain("equation");
    expect(html).not.toContain("tex-math-error");
  });

  it("renders inline math inside paragraphs", async () => {
    const html = await renderTexDocument(String.raw`行内 $E=mc^2$ 结束`);
    expect(html).toContain('<p class="tex-align-justify">');
    expect(html).toContain("katex");
    expect(html).toContain("行内");
    expect(html).toContain("结束");
  });

  it("escapes HTML in text and code instead of injecting markup", async () => {
    const html = await renderTexDocument(
      String.raw`<script>alert(1)</script>
\begin{lstlisting}
<b>x</b>
\end{lstlisting}`,
    );
    expect(html).not.toContain("<script");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<b>x</b>");
  });

  it("ignores percent comments", async () => {
    const html = await renderTexDocument("visible % hidden comment\nmore text");
    expect(html).toContain("visible");
    expect(html).toContain("more text");
    expect(html).not.toContain("hidden comment");
  });

  it("keeps a readable error when a formula fails", async () => {
    const html = await renderTexDocument("$\\unknowncommand{}$");
    expect(html).toContain("tex-math-error");
    expect(html).toContain("公式渲染失败");
  });

  it("expands simple custom commands", async () => {
    const html = await renderTexDocument(String.raw`\documentclass{article}
\newcommand{\panda}{Panda}
\newcommand{\greet}[1]{Hello, #1!}
\begin{document}
\panda \greet{World}
\end{document}`);
    expect(html).toContain("Panda");
    expect(html).toContain("Hello, World!");
    expect(html).not.toContain("\\newcommand");
    expect(html).not.toContain("\\greet");
  });

  it("renders tabular rows with column alignment", async () => {
    const html = await renderTexDocument(String.raw`\begin{tabular}{lcr}
\hline
Name & Qty & Price \\
\hline
A & 2 & 3 \\
\hline
\end{tabular}`);
    expect(html).toContain("<table>");
    expect(html).toContain('<th class="tex-align-left">Name</th>');
    expect(html).toContain('<td class="tex-align-center">2</td>');
    expect(html).toContain('<td class="tex-align-right">3</td>');
    expect(html).not.toContain("\\hline");
  });

  it("renders links, URLs and footnotes", async () => {
    const html = await renderTexDocument(
      String.raw`Visit \href{https://example.com}{site} and \url{https://a.test}\footnote{noted}.`,
    );
    expect(html).toContain('<a href="https://example.com"');
    expect(html).toContain(">site</a>");
    expect(html).toContain('<a href="https://a.test"');
    expect(html).toContain("tex-footnote-ref");
    expect(html).toContain("tex-footnotes");
    expect(html).toContain("noted");
  });

  it("resolves label, ref and eqref with a pre-scan", async () => {
    const html = await renderTexDocument(String.raw`\section{Intro}\label{sec:intro}
See \ref{sec:intro}.
\begin{equation}
E = mc^2 \label{eq:mass}
\end{equation}
From \eqref{eq:mass}.`);
    expect(html).toContain('class="tex-ref"');
    expect(html).toContain(">1</a>");
    expect(html).toContain(">(1)</a>");
    expect(html).toContain('id="tex-label-sec1mintro"');
    expect(html).toContain('id="tex-label-eq1mmass"');
    expect(html).not.toContain("eq:mass</a>");
  });

  it("keeps verbatim content untouched by preprocessing", async () => {
    const html = await renderTexDocument(String.raw`\newcommand{\foo}{BAD}
\begin{verbatim}
\foo
\input{missing}
\end{verbatim}`);
    expect(html).not.toContain("BAD");
    expect(html).not.toContain("TeX 引用文件不存在");
    expect(html).toContain("\\foo");
    expect(html).toContain("\\input{missing}");
  });

  it("expands input files through the resolver", async () => {
    const html = await renderTexDocument("\\input{chapter}", {
      resolveInclude: async (name) =>
        name === "chapter.tex" ? { path: "C:/doc/chapter.tex", content: "Included text" } : null,
    });
    expect(html).toContain("Included text");
    expect(html).not.toContain("\\input");
  });

  it("reports include cycles without recursing forever", async () => {
    const html = await renderTexDocument("\\input{loop.tex}", {
      resolveInclude: async () => ({ path: "C:/doc/loop.tex", content: "\\input{loop.tex}" }),
    });
    expect(html).toContain("TeX 文件包含循环");
  });

  it("renders graphics from the image resolver with width limit", async () => {
    const html = await renderTexDocument(String.raw`\includegraphics[width=0.5\textwidth]{fig.png}`, {
      resolveImage: async (name) => (name === "fig.png" ? "data:image/png;base64,AAAA" : null),
    });
    expect(html).toContain('<img class="tex-image"');
    expect(html).toContain('src="data:image/png;base64,AAAA"');
    expect(html).toContain("max-width:50%");
  });

  it("uses justified paragraphs and LaTeX alignment declarations", async () => {
    const html = await renderTexDocument(String.raw`\documentclass{article}
\begin{document}
Default text.
\centering
Centered text.
\raggedright
Ragged right text.
\raggedleft
Ragged left text.
\begin{center}
Centered block.
\end{center}
\begin{flushright}
Flush right block.
\end{flushright}
\end{document}`);
    expect(html).toContain('<p class="tex-align-justify">Default text.</p>');
    expect(html).toContain('<p class="tex-align-center">Centered text.</p>');
    expect(html).toContain('<p class="tex-align-left">Ragged right text.</p>');
    expect(html).toContain('<p class="tex-align-right">Ragged left text.</p>');
    expect(html).toContain('<div class="tex-center">');
    expect(html).toContain('<p class="tex-align-center">Centered block.</p>');
    expect(html).toContain('<div class="tex-flushright">');
    expect(html).toContain('<p class="tex-align-right">Flush right block.</p>');
  });

  it("does not treat includegraphics as an include command", async () => {
    const html = await renderTexDocument(String.raw`\includegraphics[width=0.5\textwidth]{fig.png}`, {
      resolveInclude: async () => ({ path: "C:/doc/wrong.tex", content: "WRONG_INCLUDE" }),
      resolveImage: async () => "data:image/png;base64,AAAA",
    });
    expect(html).not.toContain("WRONG_INCLUDE");
    expect(html).not.toContain("tex-resource-error");
    expect(html).toContain('<img class="tex-image"');
    expect(html).toContain("max-width:50%");
  });

  it("renders parenthesized inline and display math delimiters", async () => {
    const html = await renderTexDocument(String.raw`Inline \(x^2\) and display \[y^2\]`);
    expect(html).toContain("katex");
    expect(html).not.toContain("tex-math-error");
    expect(html).toContain("x^2");
    expect(html).toContain("y^2");
  });
});

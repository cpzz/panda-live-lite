import { describe, expect, it } from "vitest";
import {
  buildOutline,
  outlineFormatForPath,
  type OutlineItem,
} from "../../src/formats/outline";

function texts(items: OutlineItem[]): string[] {
  return items.map((item) => item.text);
}

function levels(items: OutlineItem[]): number[] {
  return items.map((item) => item.level);
}

describe("outline format detection", () => {
  it("maps Lite Shiki languages to extractor formats", () => {
    expect(outlineFormatForPath("doc.md")).toBe("markdown");
    expect(outlineFormatForPath("paper.tex")).toBe("latex");
    expect(outlineFormatForPath("paper.latex")).toBe("latex");
    expect(outlineFormatForPath("a.MD")).toBe("markdown");
    expect(outlineFormatForPath("page.mdx")).toBe("markdown");
    expect(outlineFormatForPath("a.ts")).toBe("javascript");
    expect(outlineFormatForPath("a.tsx")).toBe("javascript");
    expect(outlineFormatForPath("model.yang")).toBe("yang");
  });

  it("rejects formats without a structural extractor", () => {
    expect(outlineFormatForPath("notes.txt")).toBeNull();
    expect(outlineFormatForPath("data.csv")).toBeNull();
    expect(outlineFormatForPath("image.png")).toBeNull();
    expect(outlineFormatForPath("noextension")).toBeNull();
  });
});

describe("source outline extraction", () => {
  it("extracts Markdown headings with source lines", () => {
    const items = buildOutline("# Intro\n\n## Details\n\n### Deep\n", "markdown");
    expect(items.map((item) => item.text)).toEqual(["Intro", "Details", "Deep"]);
    expect(items.map((item) => item.level)).toEqual([1, 2, 3]);
    expect(items.map((item) => item.line)).toEqual([1, 3, 5]);
    expect(items.every((item) => item.symbol === "标题")).toBe(true);
  });

  it("extracts LaTeX sections with levels", () => {
    const items = buildOutline(
      "\\section{One}\n\\subsection{Sub}\n\\chapter*{Big}\n",
      "latex",
    );
    expect(items.map((item) => item.text)).toEqual(["One", "Sub", "Big"]);
    expect(items.map((item) => item.level)).toEqual([3, 4, 2]);
  });

  it("extracts Python classes and methods with indentation levels", () => {
    const items = buildOutline(
      ["class A:", "  def one(self):", "    pass", "def two():", "  pass"].join("\n"),
      "python",
    );
    expect(items.map((item) => item.text)).toEqual(["A", "one", "two"]);
    expect(items.map((item) => item.symbol)).toEqual(["类", "函数", "函数"]);
    expect(items.map((item) => item.level)).toEqual([1, 2, 1]);
  });

  it("extracts TypeScript symbols using the JavaScript rules", () => {
    const items = buildOutline(
      ["export class Main {", "  run(): void {}", "}", "export function boot() {}"].join("\n"),
      "javascript",
    );
    expect(items.map((item) => item.text)).toEqual(["Main", "run", "boot"]);
    expect(items.map((item) => item.symbol)).toEqual(["类", "方法", "函数"]);
    expect(items.map((item) => item.level)).toEqual([1, 2, 1]);
  });

  it("derives C++ nesting from brace scopes, not declaration order", () => {
    const items = buildOutline(
      [
        "namespace app {",
        "class Service {",
        "  void run();",
        "};",
        "void freeFn();",
        "}",
      ].join("\n"),
      "cpp",
    );
    expect(items.map((item) => item.text)).toEqual(["app", "Service", "run", "freeFn"]);
    expect(items.map((item) => item.level)).toEqual([1, 2, 3, 2]);
    expect(items.map((item) => item.symbol)).toEqual(["命名空间", "类", "方法", "函数"]);
  });

  it("uses block scopes for Objective-C declarations without braces", () => {
    const items = buildOutline(
      [
        "@interface Foo : NSObject",
        "- (void)setup;",
        "@end",
        "@implementation Foo",
        "- (void)setup {}",
        "@end",
      ].join("\n"),
      "objectivec",
    );
    expect(items.map((item) => item.level)).toEqual([1, 2, 1, 2]);
  });

  it("extracts JSON keys, TOML sections and CSS selectors", () => {
    expect(texts(buildOutline('{\n  "name": "x",\n  "nested": {}\n}', "json"))).toEqual([
      "name",
      "nested",
    ]);
    expect(texts(buildOutline("[server]\nport = 80\n", "toml"))).toEqual(["server", "port"]);
    expect(texts(buildOutline("@media print { body { } }\n.card { color: red; }", "css"))).toEqual([
      "@media print",
      ".card",
    ]);
  });

  it("extracts HTML tags and Mermaid subgraphs", () => {
    expect(
      texts(buildOutline('<html>\n<body>\n<h1 id="top">Hi</h1>\n<section class="note">', "html")),
    ).toEqual(["top", "note"]);
    const mermaid = buildOutline("flowchart TD\n subgraph A\n B-->C\n end", "mermaid");
    expect(mermaid[0]?.symbol).toBe("图");
    expect(mermaid[1]?.symbol).toBe("子图");
  });

  it("derives YANG nesting from brace scopes and keeps named case nodes", () => {
    const items = buildOutline(
      [
        "module example {",
        "  namespace \"urn:example\";",
        "  container server {",
        "    list user {",
        "      leaf name { type string; }",
        "    }",
        "    leaf enabled { type boolean; }",
        "  }",
        "  choice mode {",
        "    case fast {",
        "      leaf rate { type uint32; }",
        "    }",
        "    case slow {",
        "      leaf retries { type uint8; }",
        "    }",
        "  }",
        "  grouping common {",
        "    leaf-list tags { type string; }",
        "  }",
        "  typedef percent { type uint8; }",
        "  rpc reset {",
        "    input {",
        "      leaf force { type boolean; }",
        "    }",
        "  }",
        "  notification alarm {",
        "    leaf severity { type string; }",
        "  }",
        "  augment \"/server\" {",
        "    leaf extra { type string; }",
        "  }",
        "}",
      ].join("\n"),
      "yang",
    );
    expect(items.map((item) => item.text)).toEqual([
      "example",
      "server",
      "user",
      "name",
      "enabled",
      "mode",
      "fast",
      "rate",
      "slow",
      "retries",
      "common",
      "tags",
      "percent",
      "reset",
      "force",
      "alarm",
      "severity",
      "/server",
      "extra",
    ]);
    expect(items.map((item) => item.level)).toEqual([
      1, 2, 3, 4, 3, 2, 3, 4, 3, 4, 2, 3, 2, 2, 4, 2, 3, 2, 3,
    ]);
    expect(items.map((item) => item.symbol)).toEqual([
      "模块",
      "命名空间",
      "类",
      "键",
      "键",
      "枚举",
      "枚举",
      "键",
      "枚举",
      "键",
      "混入",
      "键",
      "类型别名",
      "函数",
      "键",
      "函数",
      "键",
      "扩展",
      "键",
    ]);
    expect(items.map((item) => item.line)).toEqual([
      1, 3, 4, 5, 7, 9, 10, 11, 13, 14, 17, 18, 20, 21, 23, 26, 27, 29, 30,
    ]);
  });

  it("returns an empty outline for unsupported formats", () => {
    expect(buildOutline("anything", "text")).toEqual([]);
  });
});

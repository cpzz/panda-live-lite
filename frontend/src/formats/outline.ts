import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { singleDollarEnabled } from "../services/math-settings";
import { shikiLanguageForPath } from "../shared/languages";

/** Coarse classification used to pick a symbol icon. */
export type OutlineKind =
  | "heading"
  | "type"
  | "function"
  | "key"
  | "tag"
  | "rule"
  | "object"
  | "diagram"
  | "other";

/** Concrete syntax type; the Chinese value doubles as the i18n key. */
export type OutlineSymbol =
  | "标题"
  | "类"
  | "结构体"
  | "接口"
  | "枚举"
  | "命名空间"
  | "模块"
  | "包"
  | "特质"
  | "实现"
  | "类型别名"
  | "记录"
  | "混入"
  | "协议"
  | "扩展"
  | "注解"
  | "单例对象"
  | "函数"
  | "方法"
  | "构造函数"
  | "子程序"
  | "键"
  | "节"
  | "标签"
  | "选择器"
  | "@ 规则"
  | "表"
  | "视图"
  | "索引"
  | "存储过程"
  | "触发器"
  | "数据库"
  | "序列"
  | "图"
  | "子图"
  | "参与者"
  | "图标题";

export interface OutlineItem {
  /** Ordinal within the document, used to locate headings in the preview. */
  index: number;
  /** Nesting level, 1 is the outermost. */
  level: number;
  text: string;
  /** 1-based source line; 0 for page-based formats such as PDF. */
  line: number;
  /** 1-based PDF page for outline entries that navigate by page. */
  page?: number;
  kind: OutlineKind;
  symbol: OutlineSymbol;
}

interface MdastNode {
  type: string;
  value?: string | null;
  depth?: number | null;
  children?: MdastNode[];
  position?: { start?: { line?: number } | null } | null;
}

function buildMarkdownParser() {
  return unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkFrontmatter, ["yaml"])
    .use(remarkMath, { singleDollarTextMath: singleDollarEnabled() });
}

let cachedParser: ReturnType<typeof buildMarkdownParser> | null = null;
let cachedSingleDollar: boolean | null = null;

function getMarkdownParser(): ReturnType<typeof buildMarkdownParser> {
  const singleDollar = singleDollarEnabled();
  if (!cachedParser || cachedSingleDollar !== singleDollar) {
    cachedParser = buildMarkdownParser();
    cachedSingleDollar = singleDollar;
  }
  return cachedParser;
}

function nodeText(node: MdastNode): string {
  if (typeof node.value === "string") return node.value;
  return (node.children ?? []).map(nodeText).join("");
}

function markdownOutline(source: string): OutlineItem[] {
  const items: OutlineItem[] = [];
  const walk = (node: MdastNode): void => {
    if (node.type === "heading") {
      items.push({
        index: items.length,
        level: Math.min(6, Math.max(1, Number(node.depth) || 1)),
        text: nodeText(node).trim(),
        line: node.position?.start?.line ?? 1,
        kind: "heading",
        symbol: "标题",
      });
      return;
    }
    for (const child of node.children ?? []) walk(child);
  };
  walk(getMarkdownParser().parse(source) as unknown as MdastNode);
  return items;
}

const LATEX_HEADING =
  /^\s*\\(part|chapter|section|subsection|subsubsection|paragraph)\*?\s*(?:\[[^\]]*\]\s*)?\{/u;
const LATEX_LEVELS: Record<string, number> = {
  part: 1,
  chapter: 2,
  section: 3,
  subsection: 4,
  subsubsection: 5,
  paragraph: 6,
};

function braceContent(line: string, openIndex: number): string {
  let depth = 0;
  for (let index = openIndex; index < line.length; index += 1) {
    const char = line[index];
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return line.slice(openIndex + 1, index);
    }
  }
  return line.slice(openIndex + 1);
}

function cleanLatexTitle(raw: string): string {
  return raw
    .replace(/\\[a-zA-Z@]+\*?(?:\[[^\]]*\])?/gu, "")
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function latexOutline(source: string): OutlineItem[] {
  const items: OutlineItem[] = [];
  for (const [lineIndex, line] of source.split(/\r?\n/).entries()) {
    const match = LATEX_HEADING.exec(line);
    if (!match) continue;
    const command = match[1] ?? "section";
    const openIndex = match.index + match[0].length - 1;
    items.push({
      index: items.length,
      level: LATEX_LEVELS[command] ?? 3,
      text: cleanLatexTitle(braceContent(line, openIndex)),
      line: lineIndex + 1,
      kind: "heading",
      symbol: "标题",
    });
  }
  return items;
}

/* -------------------------------------------------------------------------- */
/*                            Generic line-rule engine                       */
/* -------------------------------------------------------------------------- */

type LevelResolver = number | ((match: RegExpMatchArray, indent: number) => number);
type SymbolResolver = OutlineSymbol | ((match: RegExpMatchArray, indent: number) => OutlineSymbol);

interface LineRule {
  pattern: RegExp;
  level: LevelResolver;
  symbol: SymbolResolver;
  name?: (match: RegExpMatchArray) => string;
}

interface CodeSpec {
  rules: LineRule[];
  lineComment?: string[];
  blockComment?: readonly [string, string];
  /** Block openers that do not use braces (e.g. Objective-C @implementation). */
  scopeOpener?: RegExp;
  scopeCloser?: RegExp;
  /** Overrides CONTROL_KEYWORDS when a language reuses a control word as a declaration. */
  controlKeywords?: RegExp;
}

const CONTROL_KEYWORDS =
  /^(?:if|else|for|while|switch|case|catch|try|finally|do|return|throw|yield|break|continue|await|print|println|echo|assert|sizeof|new|delete|when|then|elif|fi|esac|end)\b/;

const indentOf = (raw: string): number => raw.length - raw.trimStart().length;

function symbolByKeyword(keyword: string | undefined, fallback: OutlineSymbol): OutlineSymbol {
  const map: Record<string, OutlineSymbol> = {
    class: "类",
    struct: "结构体",
    union: "结构体",
    interface: "接口",
    enum: "枚举",
    "enum class": "枚举",
    namespace: "命名空间",
    module: "模块",
    package: "包",
    trait: "特质",
    impl: "实现",
    implementation: "实现",
    type: "类型别名",
    typedef: "类型别名",
    typealias: "类型别名",
    record: "记录",
    mixin: "混入",
    protocol: "协议",
    extension: "扩展",
    annotation: "注解",
    "@interface": "注解",
    object: "单例对象",
    "@implementation": "实现",
    "@protocol": "协议",
  };
  return (keyword && map[keyword]) || fallback;
}

/** Languages whose declarations nest through braces rather than indentation. */
const BRACE_SCOPED_CODE = new Set([
  "cpp", "java", "csharp", "javascript", "go", "rust", "php",
  "kotlin", "swift", "scala", "dart", "objectivec", "yang",
]);

/** Net brace change on a line, ignoring braces inside strings and comments. */
function braceDelta(line: string): number {
  let delta = 0;
  let quote: string | null = null;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]!;
    const next = line[index + 1];
    if (quote) {
      if (char === "\\") index += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === "/" && next === "*") {
      const close = line.indexOf("*/", index + 2);
      if (close < 0) break;
      index = close + 1;
      continue;
    }
    if (char === "/" && next === "/") break;
    if (char === '"' || char === "'" || char === "`") {
      quote = char;
      continue;
    }
    if (char === "{") delta += 1;
    else if (char === "}") delta -= 1;
  }
  return delta;
}

/** Symbols whose body turns a nested function into a method. */
const TYPE_SCOPES = new Set<OutlineSymbol>([
  "类", "结构体", "接口", "枚举", "特质", "实现", "协议", "单例对象", "记录", "注解",
]);

function codeOutline(source: string, spec: CodeSpec, format: string): OutlineItem[] {
  const items: OutlineItem[] = [];
  const braceScoped = BRACE_SCOPED_CODE.has(format);
  // One entry per open block, recording the syntax kind that opened it.
  // Null marks anonymous scopes (control flow, initializers, lambdas).
  const scopes: Array<OutlineSymbol | null> = [];
  let inBlock = false;
  for (const [lineIndex, raw] of source.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line) continue;
    if (spec.blockComment) {
      const [open, close] = spec.blockComment;
      if (inBlock) {
        if (line.includes(close)) inBlock = false;
        continue;
      }
      if (line.startsWith(open)) {
        if (!line.includes(close)) inBlock = true;
        continue;
      }
    }
    if (spec.lineComment?.some((prefix) => line.startsWith(prefix))) continue;

    const itemDepth = scopes.length;
    const insideType = scopes.some((kind) => kind !== null && TYPE_SCOPES.has(kind));
    let declared: OutlineSymbol | null = null;
    const controlKeywords = spec.controlKeywords ?? CONTROL_KEYWORDS;
    if (!controlKeywords.test(line)) {
      for (const rule of spec.rules) {
        const match = rule.pattern.exec(line);
        if (!match) continue;
        const indent = indentOf(raw.replace(/\t/g, "    "));
        const declLevel = typeof rule.level === "function" ? rule.level(match, indent) : rule.level;
        const level = braceScoped ? Math.min(6, itemDepth + 1) : declLevel;
        // In brace-scoped languages the enclosing syntax kind, not visual
        // indentation, decides whether a function is a method.
        const symbolIndent = braceScoped ? (insideType ? 1 : 0) : indent;
        const symbol =
          typeof rule.symbol === "function" ? rule.symbol(match, symbolIndent) : rule.symbol;
        const text = (rule.name ? rule.name(match) : (match[1] ?? match[0])).trim();
        if (text) {
          items.push({
            index: items.length,
            level,
            text,
            line: lineIndex + 1,
            kind: kindForSymbol(symbol),
            symbol,
          });
          declared = symbol;
        }
        break;
      }
    }

    // Apply scopes after emitting the declaration: the item belongs to the
    // current level, while its braces open the child level.
    const delta = braceDelta(line);
    if (braceScoped && delta === 0 && spec.scopeOpener?.test(line)) scopes.push(declared);
    else if (braceScoped && spec.scopeCloser?.test(line)) {
      for (let count = 0; count < 1 + delta && scopes.length > 0; count += 1) scopes.pop();
    } else if (braceScoped) {
      if (delta < 0) {
        for (let count = 0; count < -delta && scopes.length > 0; count += 1) scopes.pop();
      } else if (delta > 0) {
        for (let count = 0; count < delta; count += 1) scopes.push(declared);
      }
    }
  }
  return items;
}

function kindForSymbol(symbol: OutlineSymbol): OutlineKind {
  if (symbol === "标题" || symbol === "图标题") return "heading";
  if (
    symbol === "类" ||
    symbol === "结构体" ||
    symbol === "接口" ||
    symbol === "枚举" ||
    symbol === "命名空间" ||
    symbol === "模块" ||
    symbol === "包" ||
    symbol === "特质" ||
    symbol === "实现" ||
    symbol === "类型别名" ||
    symbol === "记录" ||
    symbol === "混入" ||
    symbol === "协议" ||
    symbol === "扩展" ||
    symbol === "注解" ||
    symbol === "单例对象"
  ) {
    return "type";
  }
  if (
    symbol === "函数" ||
    symbol === "方法" ||
    symbol === "构造函数" ||
    symbol === "子程序"
  ) {
    return "function";
  }
  if (symbol === "键" || symbol === "节") return "key";
  if (symbol === "标签") return "tag";
  if (symbol === "选择器" || symbol === "@ 规则") return "rule";
  if (
    symbol === "表" ||
    symbol === "视图" ||
    symbol === "索引" ||
    symbol === "存储过程" ||
    symbol === "触发器" ||
    symbol === "数据库" ||
    symbol === "序列"
  ) {
    return "object";
  }
  if (symbol === "图" || symbol === "子图" || symbol === "参与者") return "diagram";
  return "other";
}

/* --------------------------- C-like language rules --------------------------- */

const C_METHOD =
  /^(?:[\w:<>,*&@[\]\s]+?\s+)?([~A-Za-z_]\w*)\s*\([^;{}]*\)(?:\s*const)?(?:\s*noexcept(?:\([^)]*\))?)?(?:\s*override)?(?:\s*final)?(?:\s*throws\s+[\w.,<>[\]]+)?(?:\s*:\s*[^;{}]+)?(?:\s*=>\s*[^;{}]+)?(?:\s*\{[^}]*\}?)?(?:\s*=\s*(?:default|delete|0))?\s*;?\s*$/;
const JAVA_TYPE =
  /^(?:(?:public|protected|private|abstract|final|static|sealed|non-sealed|strictfp|default)\s+)*(class|interface|enum|record|@interface)\s+(\w+)/;
const CSHARP_TYPE =
  /^(?:(?:public|private|protected|internal|abstract|sealed|static|partial|readonly|unsafe|ref)\s+)*(class|struct|interface|enum|record)\s+(\w+)/;

const functionOrMethod: SymbolResolver = (_match, indent) => (indent > 0 ? "方法" : "函数");

const CODE_SPECS: Record<string, CodeSpec> = {
  cpp: {
    lineComment: ["//"],
    blockComment: ["/*", "*/"],
    rules: [
      { pattern: /^(?:template\s*<[^>]*>\s*)?namespace\s+([\w:]+)/, level: 1, symbol: "命名空间" },
      {
        pattern: /^(?:class|struct|union)\s+(\w+)/,
        level: 1,
        symbol: (m) => symbolByKeyword(m[0].trim().split(/\s+/)[0], "类"),
      },
      { pattern: /^enum(?:\s+class)?\s+(\w+)/, level: 1, symbol: "枚举" },
      { pattern: /^using\s+(\w+)\s*=/, level: 1, symbol: "类型别名" },
      { pattern: C_METHOD, level: 2, symbol: functionOrMethod },
    ],
  },
  java: {
    lineComment: ["//"],
    blockComment: ["/*", "*/"],
    rules: [
      { pattern: JAVA_TYPE, level: 1, symbol: (m) => symbolByKeyword(m[1], "类"), name: (m) => m[2] ?? "" },
      { pattern: C_METHOD, level: 2, symbol: functionOrMethod },
    ],
  },
  csharp: {
    lineComment: ["//"],
    blockComment: ["/*", "*/"],
    rules: [
      { pattern: /^namespace\s+([\w.]+)/, level: 1, symbol: "命名空间" },
      { pattern: CSHARP_TYPE, level: 1, symbol: (m) => symbolByKeyword(m[1], "类"), name: (m) => m[2] ?? "" },
      { pattern: C_METHOD, level: 2, symbol: functionOrMethod },
    ],
  },
  javascript: {
    lineComment: ["//"],
    blockComment: ["/*", "*/"],
    rules: [
      {
        pattern: /^(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+(\w+)/,
        level: 1,
        symbol: "类",
      },
      {
        pattern: /^(?:export\s+)?(?:declare\s+)?(interface|type|enum|namespace)\s+(\w+)/,
        level: 1,
        symbol: (m) => symbolByKeyword(m[1], "类型别名"),
        name: (m) => m[2] ?? "",
      },
      {
        pattern: /^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:async\s+)?function\s*\*?\s*(\w+)/,
        level: 2,
        symbol: "函数",
      },
      {
        pattern: /^(?:export\s+)?(?:(?:const|let|var)\s+)?([\w$]+)\s*(?::\s*[\w<>[\]|&,\s]+)?\s*=\s*(?:async\s*)?(?:\([^)]*\)|[\w$]+)\s*(?::\s*[\w<>[\]|&,\s]+)?\s*=>/,
        level: 2,
        symbol: "函数",
      },
      {
        pattern:
          /^(?:(?:public|private|protected|static|readonly|async|get|set|declare|override|abstract)\s+|\*\s*)*([\w$]+)\s*\??\s*\([^)]*\)\s*(?::\s*[\w<>[\]|&,\s]+)?\s*\{/,
        level: (_m, indent) => (indent > 0 ? 2 : 1),
        symbol: (_m, indent) => (indent > 0 ? "方法" : "函数"),
      },
    ],
  },
  go: {
    lineComment: ["//"],
    blockComment: ["/*", "*/"],
    rules: [
      {
        pattern: /^type\s+(\w+)\s+(struct|interface)/,
        level: 1,
        symbol: (m) => symbolByKeyword(m[2], "类"),
      },
      { pattern: /^func\s+\(\s*\w+\s+\*?\w+\s*\)\s*(\w+)\s*\(/, level: 2, symbol: "方法" },
      { pattern: /^func\s+(\w+)\s*\(/, level: 1, symbol: "函数" },
      { pattern: /^type\s+(\w+)\s+\S/, level: 1, symbol: "类型别名" },
    ],
  },
  rust: {
    lineComment: ["//"],
    blockComment: ["/*", "*/"],
    rules: [
      { pattern: /^(?:pub(?:\([^)]*\))?\s+)?mod\s+(\w+)/, level: 1, symbol: "模块" },
      {
        pattern: /^(?:pub(?:\([^)]*\))?\s+)?(struct|enum|trait|union|type)\s+(\w+)/,
        level: 1,
        symbol: (m) => symbolByKeyword(m[1], "类"),
        name: (m) => m[2] ?? "",
      },
      { pattern: /^impl(?:<[^>]*>)?\s+(?:[\w:]+\s+for\s+)?([\w:]+)/, level: 1, symbol: "实现" },
      {
        pattern: /^(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:unsafe\s+)?(?:const\s+)?fn\s+(\w+)/,
        level: (_m, indent) => (indent > 0 ? 2 : 1),
        symbol: functionOrMethod,
      },
    ],
  },
  php: {
    lineComment: ["//", "#"],
    blockComment: ["/*", "*/"],
    rules: [
      { pattern: /^namespace\s+([\w\\]+)/, level: 1, symbol: "命名空间" },
      {
        pattern: /^(?:abstract\s+|final\s+)?(class|interface|trait|enum)\s+(\w+)/,
        level: 1,
        symbol: (m) => symbolByKeyword(m[1], "类"),
        name: (m) => m[2] ?? "",
      },
      {
        pattern:
          /^(?:(?:public|private|protected|static|abstract|final)\s+)*function\s*&?\s*(\w+)\s*\(/,
        level: 2,
        symbol: functionOrMethod,
      },
    ],
  },
  ruby: {
    lineComment: ["#"],
    rules: [
      {
        pattern: /^(class|module)\s+([\w:]+)/,
        level: 1,
        symbol: (m) => symbolByKeyword(m[1], "类"),
        name: (m) => m[2] ?? "",
      },
      { pattern: /^def\s+(?:self\.)?([\w.?!]+)/, level: 2, symbol: functionOrMethod },
    ],
  },
  kotlin: {
    lineComment: ["//"],
    blockComment: ["/*", "*/"],
    rules: [
      {
        pattern:
          /^(?:(?:data|sealed|abstract|open|inner|value)\s+)*(class|interface|object|enum\s+class|annotation\s+class)\s+(\w+)/,
        level: 1,
        symbol: (m) => symbolByKeyword(m[1], "类"),
        name: (m) => m[2] ?? "",
      },
      {
        pattern:
          /^(?:(?:override|private|protected|internal|public|open|abstract|suspend|inline|operator|infix|external|tailrec)\s+)*fun\s+(?:[\w<>,\s?]+\.)?(\w+)\s*\(/,
        level: 2,
        symbol: functionOrMethod,
      },
    ],
  },
  swift: {
    lineComment: ["//"],
    blockComment: ["/*", "*/"],
    rules: [
      {
        pattern:
          /^(?:(?:public|private|internal|open|final|abstract)\s+)*(class|struct|enum|protocol|extension|typealias)\s+(\w+)/,
        level: 1,
        symbol: (m) => symbolByKeyword(m[1], "类"),
        name: (m) => m[2] ?? "",
      },
      {
        pattern:
          /^(?:(?:public|private|internal|open|final|static|override|mutating|nonmutating)\s+)*func\s+(\w+)\s*\(/,
        level: 2,
        symbol: functionOrMethod,
      },
    ],
  },
  scala: {
    lineComment: ["//"],
    blockComment: ["/*", "*/"],
    rules: [
      {
        pattern: /^(?:(?:case|abstract|sealed|final|implicit)\s+)*(class|trait|object|enum)\s+(\w+)/,
        level: 1,
        symbol: (m) => symbolByKeyword(m[1], "类"),
        name: (m) => m[2] ?? "",
      },
      {
        pattern: /^(?:(?:override|private|protected|implicit|final|inline)\s+)*def\s+(\w+)\s*\(/,
        level: 2,
        symbol: functionOrMethod,
      },
    ],
  },
  dart: {
    lineComment: ["//"],
    blockComment: ["/*", "*/"],
    rules: [
      {
        pattern: /^(?:abstract\s+)?(class|mixin|enum|extension|typedef)\s+(\w+)/,
        level: 1,
        symbol: (m) => symbolByKeyword(m[1], "类"),
        name: (m) => m[2] ?? "",
      },
      {
        pattern: /^(?:static\s+)?(?:final\s+)?(?:[\w<>,\s?]+?\s+)?(\w+)\s*\([^)]*\)\s*(?:async\s*)?(?:\{|=>)/,
        level: 2,
        symbol: "方法",
      },
    ],
  },
  lua: {
    lineComment: ["--"],
    blockComment: ["--[[", "]]"],
    rules: [
      { pattern: /^(?:local\s+)?function\s+([\w.:]+)\s*\(/, level: 1, symbol: "函数" },
      { pattern: /^(?:local\s+)?([\w]+)\s*=\s*function\s*\(/, level: 1, symbol: "函数" },
    ],
  },
  perl: {
    lineComment: ["#"],
    rules: [
      { pattern: /^package\s+([\w:]+)/, level: 1, symbol: "包" },
      { pattern: /^sub\s+(\w+)/, level: 1, symbol: "子程序" },
    ],
  },
  objectivec: {
    lineComment: ["//"],
    blockComment: ["/*", "*/"],
    scopeOpener: /^@(?:interface|implementation|protocol)\b/,
    scopeCloser: /^@end\b/,
    rules: [
      {
        pattern: /^@(interface|implementation|protocol)\s+([\w]+)/,
        level: 1,
        symbol: (m) =>
          m[1] === "interface" ? "类" : m[1] === "implementation" ? "实现" : "协议",
        name: (m) => m[2] ?? "",
      },
      { pattern: /^[+-]\s*\([^)]*\)\s*(\w+)/, level: 2, symbol: "方法" },
    ],
  },
  shell: {
    lineComment: ["#"],
    rules: [
      { pattern: /^function\s+([\w-]+)/, level: 1, symbol: "函数" },
      { pattern: /^([\w-]+)\s*\(\)\s*\{?/, level: 1, symbol: "函数" },
    ],
  },
  r: {
    lineComment: ["#"],
    rules: [
      { pattern: /^([\w.]+)\s*<-\s*function\s*\(/, level: 1, symbol: "函数" },
      { pattern: /^([\w.]+)\s*=\s*function\s*\(/, level: 1, symbol: "函数" },
    ],
  },
  sql: {
    lineComment: ["--"],
    blockComment: ["/*", "*/"],
    rules: [
      {
        pattern:
          /^CREATE\s+(?:OR\s+REPLACE\s+)?(?:TEMP(?:ORARY)?\s+)?(?:TABLE|VIEW|INDEX|FUNCTION|PROCEDURE|TRIGGER|SCHEMA|DATABASE|SEQUENCE|TYPE)\s+(?:IF\s+NOT\s+EXISTS\s+)?["`[]?([\w.]+)/i,
        level: 1,
        symbol: (m) => sqlSymbol(m[0]),
      },
      { pattern: /^ALTER\s+TABLE\s+(?:ONLY\s+)?["`[]?([\w.]+)/i, level: 1, symbol: "表" },
      {
        pattern: /^DROP\s+(?:TABLE|VIEW)\s+(?:IF\s+EXISTS\s+)?["`[]?([\w.]+)/i,
        level: 1,
        symbol: (m) => (/^DROP\s+VIEW/i.test(m[0]) ? "视图" : "表"),
      },
    ],
  },
  yang: {
    lineComment: ["//"],
    blockComment: ["/*", "*/"],
    // YANG reuses "case" as a named data node, so the generic control-word
    // filter must not swallow it.
    controlKeywords:
      /^(?:when|must|if-feature|config|mandatory|status|description|reference|ordered-by|min-elements|max-elements|require-instance)\b/,
    rules: [
      { pattern: /^(?:module|submodule)\s+([\w.-]+)/, level: 1, symbol: "模块" },
      { pattern: /^container\s+([\w.-]+)/, level: 1, symbol: "命名空间" },
      { pattern: /^list\s+([\w.-]+)/, level: 1, symbol: "类" },
      { pattern: /^leaf-list\s+([\w.-]+)/, level: 1, symbol: "键" },
      { pattern: /^leaf\s+([\w.-]+)/, level: 1, symbol: "键" },
      { pattern: /^grouping\s+([\w.-]+)/, level: 1, symbol: "混入" },
      { pattern: /^typedef\s+([\w.-]+)/, level: 1, symbol: "类型别名" },
      { pattern: /^(?:rpc|action|notification)\s+([\w.-]+)/, level: 1, symbol: "函数" },
      { pattern: /^(?:choice|case)\s+([\w.-]+)/, level: 1, symbol: "枚举" },
      { pattern: /^identity\s+([\w.-]+)/, level: 1, symbol: "接口" },
      { pattern: /^feature\s+([\w.-]+)/, level: 1, symbol: "特质" },
      {
        pattern: /^(?:extension|augment|deviation)\s+["']?([^\s{;"']+)["']?/,
        level: 1,
        symbol: "扩展",
      },
    ],
  },
};

function sqlSymbol(line: string): OutlineSymbol {
  if (/\bTABLE\b/i.test(line)) return "表";
  if (/\bVIEW\b/i.test(line)) return "视图";
  if (/\bINDEX\b/i.test(line)) return "索引";
  if (/\bPROCEDURE\b/i.test(line)) return "存储过程";
  if (/\bTRIGGER\b/i.test(line)) return "触发器";
  if (/\b(?:SCHEMA|DATABASE)\b/i.test(line)) return "数据库";
  if (/\bSEQUENCE\b/i.test(line)) return "序列";
  if (/\bTYPE\b/i.test(line)) return "类型别名";
  return "函数";
}

/* --------------------------- Indentation-stack extractors --------------------------- */

function indentOutline(
  source: string,
  pattern: RegExp,
  skip: (line: string) => boolean,
  textIndex: number,
  nameIndex: number,
  symbolOf: (match: RegExpMatchArray) => OutlineSymbol,
): OutlineItem[] {
  const items: OutlineItem[] = [];
  const stack: number[] = [];
  let inDocstring = false;
  for (const [lineIndex, raw] of source.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line) continue;
    if (inDocstring) {
      if (line.includes('"""') || line.includes("'''")) inDocstring = false;
      continue;
    }
    if (/^("""|''')/.test(line)) {
      const quote = line.slice(0, 3);
      if (line.slice(3).indexOf(quote) < 0) inDocstring = true;
      continue;
    }
    if (skip(line)) continue;
    const match = pattern.exec(raw);
    if (!match) continue;
    const indent = indentOf(raw.replace(/\t/g, "    "));
    while (stack.length > 0 && indent < stack[stack.length - 1]!) stack.pop();
    if (stack.length === 0 || indent > stack[stack.length - 1]!) stack.push(indent);
    const text = (match[textIndex] ?? match[nameIndex] ?? "").trim();
    if (!text) continue;
    const symbol = symbolOf(match);
    items.push({
      index: items.length,
      level: Math.min(6, stack.length),
      text,
      line: lineIndex + 1,
      kind: kindForSymbol(symbol),
      symbol,
    });
  }
  return items;
}

function pythonOutline(source: string): OutlineItem[] {
  return indentOutline(
    source,
    /^(\s*)(?:async\s+)?(class|def)\s+([\w]+)/,
    (line) => line.startsWith("#"),
    3,
    2,
    (match) => (match[2] === "class" ? "类" : "函数"),
  );
}

function keyIndentOutline(source: string, format: "json" | "yaml"): OutlineItem[] {
  return indentOutline(
    source,
    format === "json" ? /^(\s*)"([^"]+)"\s*:/ : /^(\s*)(?:-\s+)?([\w.$/-]+)\s*:/,
    (line) =>
      format === "yaml"
        ? line.startsWith("#") || line === "---" || line === "..."
        : line.startsWith("//"),
    2,
    1,
    () => "键",
  );
}

function sectionKeyOutline(source: string, format: "toml" | "ini"): OutlineItem[] {
  const items: OutlineItem[] = [];
  const section = format === "toml" ? /^\[\[?([^\]]+)\]\]?/ : /^\[([^\]]+)\]/;
  const key = /^([\w.$-]+)\s*=/;
  for (const [lineIndex, raw] of source.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith(";")) continue;
    const matched = section.exec(line);
    if (matched) {
      items.push({
        index: items.length,
        level: 1,
        text: matched[1]!.trim(),
        line: lineIndex + 1,
        kind: "key",
        symbol: "节",
      });
      continue;
    }
    const keyMatch = key.exec(line);
    if (keyMatch) {
      items.push({
        index: items.length,
        level: 2,
        text: keyMatch[1]!,
        line: lineIndex + 1,
        kind: "key",
        symbol: "键",
      });
    }
  }
  return items;
}

/* --------------------------- Markup extractors --------------------------- */

function cssOutline(source: string): OutlineItem[] {
  const items: OutlineItem[] = [];
  let depth = 0;
  let inBlock = false;
  for (const [lineIndex, raw] of source.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line) continue;
    if (inBlock) {
      if (line.includes("*/")) inBlock = false;
      continue;
    }
    if (line.startsWith("/*")) {
      if (!line.includes("*/")) inBlock = true;
      continue;
    }
    if (line.startsWith("//")) continue;
    const atRule = /^@(?:media|supports|keyframes|font-face|layer|container|scope)\b[^;{]*/.exec(line);
    if (atRule) {
      items.push({
        index: items.length,
        level: 1,
        text: atRule[0].trim(),
        line: lineIndex + 1,
        kind: "rule",
        symbol: "@ 规则",
      });
    } else {
      const selector = /^([^{};@][^{};]*?)\s*\{[^{}]*\}?\s*$/.exec(line);
      if (selector) {
        const text = selector[1]!.trim().replace(/\s+/g, " ");
        if (text) {
          items.push({
            index: items.length,
            level: Math.min(6, depth + 1),
            text,
            line: lineIndex + 1,
            kind: "rule",
            symbol: "选择器",
          });
        }
      }
    }
    for (const char of line) {
      if (char === "{") depth += 1;
      else if (char === "}") depth = Math.max(0, depth - 1);
    }
  }
  return items;
}

const MARKUP_WORTH =
  /^(?:html|head|body|title|h[1-6]|section|article|header|footer|nav|main|aside|table|thead|tbody|tfoot|tr|form|fieldset|details|dialog|ul|ol|svg|g|symbol|defs|figure|div)$/i;
const MARKUP_SIMPLE =
  /^(?:h[1-6]|title|section|article|header|footer|nav|main|table|form|figure|svg|g|symbol)$/i;

function markupOutline(source: string): OutlineItem[] {
  const items: OutlineItem[] = [];
  const stack: string[] = [];
  const tagPattern = /<\/?([\w:-]+)([^>]*?)(\/?)>/g;
  for (const [lineIndex, raw] of source.split(/\r?\n/).entries()) {
    if (/^\s*(?:<!--|\/\/)/.test(raw)) continue;
    tagPattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = tagPattern.exec(raw)) !== null) {
      const full = match[0];
      const tag = match[1]!.toLowerCase();
      const attrs = match[2] ?? "";
      const selfClosing = Boolean(match[3]) || /\/\s*>$/.test(full);
      if (full.startsWith("</")) {
        for (let index = stack.length - 1; index >= 0; index -= 1) {
          if (stack[index] === tag) {
            stack.length = index;
            break;
          }
        }
        continue;
      }
      const id = /\bid\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1];
      const className = /\bclass\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1];
      if (MARKUP_WORTH.test(tag) && (MARKUP_SIMPLE.test(tag) || id || className)) {
        items.push({
          index: items.length,
          level: Math.min(6, stack.length + 1),
          text: id ?? className ?? tag,
          line: lineIndex + 1,
          kind: "tag",
          symbol: "标签",
        });
      }
      if (!selfClosing) stack.push(tag);
    }
  }
  return items;
}

function mermaidOutline(source: string): OutlineItem[] {
  const items: OutlineItem[] = [];
  for (const [lineIndex, raw] of source.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith("%%")) continue;
    const diagram = /^(?:flowchart|graph|sequenceDiagram|classDiagram|erDiagram|stateDiagram\w*|journey|gantt|pie|gitGraph|mindmap|timeline|requirementDiagram|C4Context)\b/.exec(
      line,
    );
    if (diagram) {
      items.push({
        index: items.length,
        level: 1,
        text: diagram[0],
        line: lineIndex + 1,
        kind: "diagram",
        symbol: "图",
      });
      continue;
    }
    const subgraph = /^subgraph\s+(?:\d+\s+)?(.+?)(?:\s*\[[^\]]*\])?\s*$/.exec(line);
    if (subgraph) {
      items.push({
        index: items.length,
        level: 2,
        text: subgraph[1]!.trim(),
        line: lineIndex + 1,
        kind: "diagram",
        symbol: "子图",
      });
      continue;
    }
    const title = /^title\s+(.+)$/.exec(line);
    if (title) {
      items.push({
        index: items.length,
        level: 1,
        text: title[1]!.trim(),
        line: lineIndex + 1,
        kind: "heading",
        symbol: "图标题",
      });
    }
  }
  return items;
}

function plantumlOutline(source: string): OutlineItem[] {
  const items: OutlineItem[] = [];
  const declaration =
    /^(class|interface|enum|annotation|actor|participant|component|database|package|namespace|node|folder|frame|rectangle|usecase|boundary|control|entity)\s+([\w.\s]+)/;
  for (const [lineIndex, raw] of source.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith("'") || line.startsWith("*") || line.startsWith("/")) continue;
    if (/^@(?:start|end)uml\b/.test(line)) continue;
    const title = /^(?:title|caption|header|footer)\s+(.+)$/.exec(line);
    if (title) {
      items.push({
        index: items.length,
        level: 1,
        text: title[1]!.trim().replace(/^["']|["']$/g, ""),
        line: lineIndex + 1,
        kind: "heading",
        symbol: "图标题",
      });
      continue;
    }
    const matched = declaration.exec(line);
    if (matched) {
      const symbol: OutlineSymbol =
        matched[1] === "actor" || matched[1] === "participant"
          ? "参与者"
          : symbolByKeyword(matched[1], "类");
      items.push({
        index: items.length,
        level: 1,
        text: matched[2]!.trim(),
        line: lineIndex + 1,
        kind: kindForSymbol(symbol),
        symbol,
      });
    }
  }
  return items;
}

/* -------------------------------------------------------------------------- */
/*                                  Public API                                */
/* -------------------------------------------------------------------------- */

/** Map a path to the outline extractor format, using Lite's Shiki language ids. */
export function outlineFormatForPath(path: string): string | null {
  const name = path.split(/[\\/]/).pop() ?? "";
  const dot = name.lastIndexOf(".");
  const extension = dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
  if (extension === "puml" || extension === "uml" || extension === "plantuml") return "plantuml";
  if (extension === "latex") return "latex";
  const language = shikiLanguageForPath(path);
  if (!language) return null;
  if (language === "tex") return "latex";
  if (language === "mdx") return "markdown";
  if (language === "markdown" || language === "python" || language === "yaml" ||
      language === "toml" || language === "css" || language === "scss" ||
      language === "less" || language === "sass" || language === "xml" ||
      language === "xsl" || language === "html" || language === "mermaid") {
    return language;
  }
  if (language === "json" || language === "jsonc" || language === "json5") return "json";
  if (language === "ini" || language === "properties") return "ini";
  if (language === "javascript" || language === "jsx" || language === "typescript" ||
      language === "tsx") return "javascript";
  if (language === "c") return "cpp";
  if (language === "objective-c" || language === "objective-cpp") return "objectivec";
  if (language === "shellscript" || language === "shell") return "shell";
  if (language in CODE_SPECS) return language;
  return null;
}

/** Build the document outline from source text. */
export function buildOutline(source: string, format: string): OutlineItem[] {
  if (format === "markdown") return markdownOutline(source);
  if (format === "latex") return latexOutline(source);
  if (format === "python") return pythonOutline(source);
  if (format === "json" || format === "yaml") return keyIndentOutline(source, format);
  if (format === "toml" || format === "ini") return sectionKeyOutline(source, format);
  if (format === "css" || format === "scss" || format === "less" || format === "sass") {
    return cssOutline(source);
  }
  if (format === "xml" || format === "xsl" || format === "html") return markupOutline(source);
  if (format === "mermaid") return mermaidOutline(source);
  if (format === "plantuml") return plantumlOutline(source);
  const spec = CODE_SPECS[format];
  return spec ? codeOutline(source, spec, format) : [];
}

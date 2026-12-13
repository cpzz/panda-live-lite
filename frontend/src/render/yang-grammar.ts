import type { LanguageRegistration } from "@shikijs/types";

/**
 * Minimal TextMate grammar for the YANG data modeling language (RFC 7950).
 * Shiki does not bundle YANG, so this grammar is registered locally through
 * the on-demand loader. Patterns stay compatible with Shiki's JS regex engine.
 */

// Longest-first so `leaf-list` wins over `leaf` and similar prefix cases.
const STATEMENT_KEYWORDS = [
  "fraction-digits", "min-elements", "max-elements", "revision-date",
  "require-instance", "error-app-tag", "error-message", "ordered-by",
  "yang-version",
  "yin-element", "submodule", "augment", "notification", "description",
  "organization", "deviation", "must", "when", "leaf-list", "belongs-to",
  "revision", "reference", "refine", "extension", "argument", "container",
  "import", "include", "grouping", "identity", "feature", "typedef",
  "if-feature", "pattern", "default", "mandatory", "unique", "config",
  "status", "deviate", "namespace", "prefix", "module", "leaf", "list",
  "choice", "case", "anyxml", "anydata", "uses", "type", "range", "length",
  "enum", "bit", "path", "units", "rpc", "action", "input", "output",
  "base", "key", "presence", "contact", "modifier",
]
  .slice()
  .sort((a, b) => b.length - a.length)
  .join("|");

const BUILTIN_TYPES = [
  "instance-identifier", "decimal64", "identityref", "enumeration",
  "boolean", "binary", "bits", "empty", "int8", "int16", "int32", "int64",
  "uint8", "uint16", "uint32", "uint64", "leafref", "string", "union",
]
  .slice()
  .sort((a, b) => b.length - a.length)
  .join("|");

export const yangGrammar: LanguageRegistration = {
  name: "yang",
  scopeName: "source.yang",
  displayName: "YANG",
  patterns: [
    { include: "#comments" },
    { include: "#strings" },
    { include: "#keywords" },
    { include: "#types" },
    { include: "#numbers" },
    { include: "#punctuation" },
  ],
  repository: {
    comments: {
      patterns: [
        { match: "//.*$", name: "comment.line.double-slash.yang" },
        {
          begin: "/\\*",
          end: "\\*/",
          name: "comment.block.yang",
        },
      ],
    },
    strings: {
      patterns: [
        {
          begin: '"',
          end: '"',
          name: "string.quoted.double.yang",
          patterns: [{ match: "\\\\.", name: "constant.character.escape.yang" }],
        },
        {
          begin: "'",
          end: "'",
          name: "string.quoted.single.yang",
          patterns: [{ match: "''", name: "constant.character.escape.yang" }],
        },
      ],
    },
    keywords: {
      match: `\\b(?:${STATEMENT_KEYWORDS})\\b`,
      name: "keyword.control.yang",
    },
    types: {
      match: `\\b(?:${BUILTIN_TYPES})\\b`,
      name: "support.type.yang",
    },
    numbers: {
      match: "\\b\\d+(?:\\.\\d+)?\\b",
      name: "constant.numeric.yang",
    },
    punctuation: {
      match: "[{};]",
      name: "punctuation.yang",
    },
  },
};

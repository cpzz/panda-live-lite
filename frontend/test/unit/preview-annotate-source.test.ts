declare const require: (id: string) => { readFileSync(path: string, encoding: string): string };
declare const process: { cwd(): string };

import { describe, expect, it } from "vitest";

const fs = require("node:fs");
const appSource = fs.readFileSync(process.cwd() + "/src/App.tsx", "utf8");

describe("preview source-line annotation", () => {
  it("annotates source lines regardless of the active mode", () => {
    // Cross-mode position sync reads [data-src-line] anchors in preview mode too,
    // so annotation cannot be gated on split mode.
    expect(appSource).not.toContain('annotateSource={mode === "split"}');
    expect(appSource).toMatch(/^\s*annotateSource\s*$/m);
  });
});

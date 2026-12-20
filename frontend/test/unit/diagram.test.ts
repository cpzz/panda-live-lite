import { describe, expect, it } from "vitest";
import {
  diagramKindForLanguage,
  isSvgFenceLanguage,
  renderPreviewDiagrams,
} from "../../src/render/markdown/diagram-preview";
import { normalizeDiagramSource } from "../../src/render/diagram/normalize";
import type { DiagramRenderer } from "../../src/render/diagram/service";
import { DiagramRenderService } from "../../src/render/diagram/service";
import { MAX_DIAGRAM_SOURCE_LENGTH, type RenderRequest, type RenderResponse } from "../../src/render/diagram/types";

class FakeRenderer implements DiagramRenderer {
  readonly calls: RenderRequest[] = [];
  handler: (request: RenderRequest, signal: AbortSignal) => Promise<RenderResponse>;

  constructor(handler?: (request: RenderRequest, signal: AbortSignal) => Promise<RenderResponse>) {
    this.handler =
      handler ??
      ((request) => Promise.resolve({ id: request.id, ok: true, svg: "<svg><circle/></svg>" }));
  }

  render(request: RenderRequest, signal: AbortSignal): Promise<RenderResponse> {
    this.calls.push(request);
    return this.handler(request, signal);
  }
}

function createService(options: {
  renderer: DiagramRenderer;
  timeoutMs?: number;
  sanitize?: (svg: string) => string;
}): DiagramRenderService {
  return new DiagramRenderService({
    renderer: options.renderer,
    timeoutMs: options.timeoutMs ?? 15000,
    sanitize: options.sanitize ?? ((svg) => svg),
  });
}

describe("diagram fence aliases", () => {
  it("maps all PlantUML and Mermaid aliases to the right kind", () => {
    for (const alias of ["plantuml", "puml", "uml"]) {
      expect(diagramKindForLanguage(alias)).toBe("plantuml");
      expect(diagramKindForLanguage(alias.toUpperCase())).toBe("plantuml");
    }
    for (const alias of ["mermaid", "mmd"]) {
      expect(diagramKindForLanguage(alias)).toBe("mermaid");
    }
  });

  it("rejects non-diagram languages and empty language", () => {
    expect(diagramKindForLanguage("python")).toBeNull();
    expect(diagramKindForLanguage(null)).toBeNull();
  });
});

describe("svg fences", () => {
  it("recognizes the svg fence case-insensitively", () => {
    expect(isSvgFenceLanguage("svg")).toBe(true);
    expect(isSvgFenceLanguage("SVG")).toBe(true);
    expect(isSvgFenceLanguage("python")).toBe(false);
    expect(isSvgFenceLanguage(null)).toBe(false);
  });

  it("renders sanitized inline SVG and drops scripts and external links", async () => {
    const host = document.createElement("div");
    host.innerHTML =
      '<pre><code class="language-svg">&lt;svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"&gt;' +
      '&lt;script&gt;alert(1)&lt;/script&gt;&lt;rect width="120" height="40" fill="red"/&gt;' +
      '&lt;a href="https://example.com"&gt;bad&lt;/a&gt;&lt;/svg&gt;</code></pre>';
    document.body.append(host);

    await renderPreviewDiagrams(host, "svg-test", () => false);

    const preview = host.querySelector<HTMLElement>(".preview-diagram");
    expect(preview).not.toBeNull();
    expect(preview!.classList.contains("diagram-svg-preview")).toBe(true);
    expect(preview!.dataset.copySource).toContain("<svg");
    expect(preview!.querySelector("svg rect")).not.toBeNull();
    expect(preview!.querySelector("script")).toBeNull();
    expect(preview!.querySelector("a[href]")).toBeNull();
    host.remove();
  });

  it("shows an error card for invalid SVG source", async () => {
    const host = document.createElement("div");
    host.innerHTML = '<pre><code class="language-svg">not an svg</code></pre>';
    document.body.append(host);

    await renderPreviewDiagrams(host, "svg-invalid", () => false);

    const preview = host.querySelector<HTMLElement>(".preview-diagram");
    expect(preview?.classList.contains("preview-diagram-error")).toBe(true);
    host.remove();
  });

  it("keeps the original fence source for the copy button", async () => {
    const host = document.createElement("div");
    host.innerHTML = '<pre><code class="language-mermaid">graph TD\n  A --&gt; B\n</code></pre>';

    await renderPreviewDiagrams(host, "copy-source", () => true);

    const preview = host.querySelector<HTMLElement>(".preview-diagram");
    expect(preview?.dataset.kind).toBe("mermaid");
    expect(preview?.dataset.copySource).toBe("graph TD\n  A --> B");
  });
});

describe("diagram source normalization", () => {
  it("wraps PlantUML source with @startuml/@enduml", () => {
    const result = normalizeDiagramSource("plantuml", "A -> B");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.source).toBe("@startuml\nA -> B\n@enduml\n");
  });

  it("keeps an already-tagged PlantUML source and does not double-wrap", () => {
    const result = normalizeDiagramSource("plantuml", "@startuml\nA -> B\n@enduml");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.source).toBe("@startuml\nA -> B\n@enduml\n");
  });

  it("rejects !include / !import and remote URLs", () => {
    expect(normalizeDiagramSource("plantuml", "!include /etc/passwd").ok).toBe(false);
    expect(normalizeDiagramSource("plantuml", "A -> B\nnote right: https://example.com").ok).toBe(false);
  });

  it("rejects Mermaid click external links", () => {
    expect(normalizeDiagramSource("mermaid", 'click A href "https://example.com"').ok).toBe(false);
    expect(normalizeDiagramSource("mermaid", "click A javascript:alert(1)").ok).toBe(false);
  });

  it("rejects empty and oversized sources", () => {
    expect(normalizeDiagramSource("mermaid", "  \n").ok).toBe(false);
    expect(normalizeDiagramSource("mermaid", "a".repeat(MAX_DIAGRAM_SOURCE_LENGTH + 1)).ok).toBe(false);
  });
});

describe("diagram render service", () => {
  it("renders and sanitizes a source", async () => {
    const renderer = new FakeRenderer();
    const service = createService({ renderer, sanitize: (svg) => svg });
    const result = await service.render({ id: "n1", kind: "mermaid", source: "graph TD\nA --> B", theme: "light" });

    expect(result.ok).toBe(true);
    expect(renderer.calls).toHaveLength(1);
    expect(renderer.calls[0]?.kind).toBe("mermaid");
    if (result.ok) expect(result.svg).toContain("<svg>");
  });

  it("reports engine errors with the line number", async () => {
    const renderer = new FakeRenderer((request) =>
      Promise.resolve({ id: request.id, ok: false, error: "Parse error on line 2", line: 2 }),
    );
    const service = createService({ renderer });
    const result = await service.render({ id: "bad", kind: "mermaid", source: "graph TD", theme: "light" });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("E_RENDER_FAILED");
      expect(result.line).toBe(2);
    }
  });

  it("rejects output that fails sanitization", async () => {
    const renderer = new FakeRenderer();
    const service = createService({ renderer, sanitize: () => "" });
    const result = await service.render({ id: "n2", kind: "mermaid", source: "graph TD", theme: "light" });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("E_RENDER_FAILED");
  });

  it("returns E_RENDER_TIMEOUT when the renderer stalls", async () => {
    const renderer = new FakeRenderer(
      (_request, signal) =>
        new Promise<RenderResponse>((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
        }),
    );
    const service = createService({ renderer, timeoutMs: 30 });
    const result = await service.render({ id: "slow", kind: "mermaid", source: "graph TD", theme: "light" });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("E_RENDER_TIMEOUT");
  });

  it("returns E_CANCELLED when cancelled explicitly", async () => {
    const renderer = new FakeRenderer(
      (_request, signal) =>
        new Promise<RenderResponse>((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
        }),
    );
    const service = createService({ renderer, timeoutMs: 500 });
    const pending = service.render({ id: "n3", kind: "mermaid", source: "graph TD", theme: "light" });
    service.cancel("n3");
    const result = await pending;

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("E_CANCELLED");
  });
});

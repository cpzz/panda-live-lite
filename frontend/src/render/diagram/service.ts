import { t } from "../../i18n";
import { normalizeDiagramSource } from "./normalize";
import { sanitizeDiagramSvg } from "./sanitize";
import {
  DIAGRAM_RENDER_TIMEOUT_MS,
  type DiagramResult,
  type DiagramTheme,
  type RenderRequest,
  type RenderResponse,
  type DiagramKind,
} from "./types";

/** Render backend (iframe sandbox pool or test double). Must release on abort. */
export interface DiagramRenderer {
  render(request: RenderRequest, signal: AbortSignal): Promise<RenderResponse>;
}

export interface DiagramRenderInput {
  id: string;
  kind: DiagramKind;
  source: string;
  theme: DiagramTheme;
  engineVersion?: string;
}

export interface DiagramServiceOptions {
  renderer: DiagramRenderer;
  timeoutMs?: number;
  /** Defaults to parent-window DOMPurify sanitize; tests may inject a double. */
  sanitize?: (svg: string) => string;
}

function isAbortError(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { name?: string }).name === "AbortError";
}

/**
 * Diagram render scheduling: normalize → timeout → sanitize. Cancelling by id
 * aborts in-flight work. No persistent cache in the lite build.
 */
export class DiagramRenderService {
  private readonly timeoutMs: number;
  private readonly sanitize: (svg: string) => string;
  private readonly controllers = new Map<string, AbortController>();

  constructor(private readonly options: DiagramServiceOptions) {
    this.timeoutMs = options.timeoutMs ?? DIAGRAM_RENDER_TIMEOUT_MS;
    this.sanitize = options.sanitize ?? sanitizeDiagramSvg;
  }

  async render(input: DiagramRenderInput): Promise<DiagramResult> {
    this.cancel(input.id);

    const normalized = normalizeDiagramSource(input.kind, input.source);
    if (!normalized.ok) {
      return { ok: false, error: normalized.error, code: normalized.code };
    }

    const engineVersion = input.engineVersion ?? "lite";
    const controller = new AbortController();
    this.controllers.set(input.id, controller);
    const timer = setTimeout(() => controller.abort("timeout"), this.timeoutMs);

    try {
      if (controller.signal.aborted) return this.abortResult(controller);

      const request: RenderRequest = {
        id: input.id,
        kind: input.kind,
        source: normalized.source,
        theme: input.theme,
        engineVersion,
      };

      const response = await this.options.renderer.render(request, controller.signal);
      if (controller.signal.aborted) return this.abortResult(controller);
      if (!response.ok) {
        return { ok: false, error: response.error, line: response.line, code: "E_RENDER_FAILED" };
      }
      const svg = this.sanitize(response.svg);
      if (!svg) {
        return { ok: false, error: t("图表输出未通过安全消毒，已丢弃"), code: "E_RENDER_FAILED" };
      }
      return { ok: true, svg };
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) {
        return this.abortResult(controller);
      }
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, error: message, code: "E_RENDER_FAILED" };
    } finally {
      clearTimeout(timer);
      if (this.controllers.get(input.id) === controller) {
        this.controllers.delete(input.id);
      }
    }
  }

  private abortResult(controller: AbortController): DiagramResult {
    if (controller.signal.reason === "cancelled") {
      return { ok: false, error: t("渲染已取消"), code: "E_CANCELLED" };
    }
    return {
      ok: false,
      error: t("图表渲染超时（{0} s），已重建渲染沙箱", Math.round(this.timeoutMs / 1000)),
      code: "E_RENDER_TIMEOUT",
    };
  }

  /** Cancel queued tasks and discard results when the node is removed. */
  cancel(id: string): void {
    const controller = this.controllers.get(id);
    if (controller && !controller.signal.aborted) controller.abort("cancelled");
    this.controllers.delete(id);
  }
}

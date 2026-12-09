import { useEffect, useRef, useState } from "react";
import { installBridge } from "../shared/bridge";
import { t } from "../i18n";
import type { PageZoomController } from "./usePageZoom";

interface ImagePreviewPaneProps {
  path: string;
  zoom: PageZoomController;
}

/** Render a binary image document with CSS page zoom and natural-size metrics. */
export function ImagePreviewPane({ path, zoom }: ImagePreviewPaneProps) {
  const bridge = installBridge();
  const [src, setSrc] = useState("");
  const [error, setError] = useState("");
  const imageRef = useRef<HTMLImageElement>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  useEffect(() => {
    let cancelled = false;
    setSrc("");
    setError("");
    void bridge.fs
      .readImage(path)
      .then((file) => {
        if (cancelled) return;
        setSrc(`data:${file.mime};base64,${file.data}`);
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setError(reason instanceof Error ? reason.message : String(reason));
      });
    return () => {
      cancelled = true;
    };
  }, [path, bridge]);

  // Report the natural image width so fit-width and the initial smaller-of rule
  // derive from the file's real size, not the scaled display box.
  useEffect(() => {
    const image = imageRef.current;
    if (!image) return;
    const measure = (): void => {
      if (image.naturalWidth > 0) zoomRef.current.reportContentSize(image.naturalWidth);
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(image);
    return () => observer?.disconnect();
  }, [src]);

  return (
    <div className="image-preview-host">
      {error ? (
        <div className="app-error">{t("图片加载失败：{0}", error)}</div>
      ) : src ? (
        <img
          ref={imageRef}
          className="image-preview-image"
          src={src}
          alt={path.split(/[\\/]/).pop() ?? path}
          style={{ zoom: zoom.scale }}
          onLoad={() => {
            if (imageRef.current?.naturalWidth) zoom.reportContentSize(imageRef.current.naturalWidth);
          }}
        />
      ) : (
        <div className="preview-loading" role="status">
          {t("加载中")}…
        </div>
      )}
    </div>
  );
}

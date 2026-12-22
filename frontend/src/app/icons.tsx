import type { ReactNode, SVGProps } from "react";
import { FIND_ICON_MARKUP } from "../shared/find-icons";

/*
 * Official Lucide outlines (lucide.dev) kept as local SVG children so Lite has
 * no icon dependency and no Electron coupling. Every entry uses the Lucide
 * 24x24 viewBox and 2px stroke convention.
 */
const ICONS = {
  "sidebar-close": (
    <>
      <rect width="18" height="18" x="3" y="3" rx="2" />
      <path d="M9 3v18" />
      <path d="m16 15-3-3 3-3" />
    </>
  ),
  "sidebar-open": (
    <>
      <rect width="18" height="18" x="3" y="3" rx="2" />
      <path d="M9 3v18" />
      <path d="m14 9 3 3-3 3" />
    </>
  ),
  file: (
    <>
      <path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" />
      <path d="M14 2v5a1 1 0 0 0 1 1h5" />
    </>
  ),
  "file-text": (
    <>
      <path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" />
      <path d="M14 2v5a1 1 0 0 0 1 1h5" />
      <path d="M10 9H8" />
      <path d="M16 13H8" />
      <path d="M16 17H8" />
    </>
  ),
  "file-plus": (
    <>
      <path d="M14 2v5a1 1 0 0 0 1 1h5" />
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z" />
      <path d="M9 13h6" />
      <path d="M12 10v6" />
    </>
  ),
  folder: <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />,
  "folder-open": (
    <path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2" />
  ),
  search: (
    <>
      <path d="m21 21-4.34-4.34" />
      <circle cx="11" cy="11" r="8" />
    </>
  ),
  close: (
    <>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </>
  ),
  "more-vertical": (
    <>
      <circle cx="12" cy="12" r="1" />
      <circle cx="12" cy="5" r="1" />
      <circle cx="12" cy="19" r="1" />
    </>
  ),
  copy: (
    <>
      <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
    </>
  ),
  plus: (
    <>
      <path d="M5 12h14" />
      <path d="M12 5v14" />
    </>
  ),
  lock: (
    <>
      <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </>
  ),
  unlock: (
    <>
      <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 9.9-1" />
    </>
  ),
  split: (
    <>
      <rect width="18" height="18" x="3" y="3" rx="2" />
      <path d="M12 3v18" />
    </>
  ),
  code: (
    <>
      <path d="m16 18 6-6-6-6" />
      <path d="m8 6-6 6 6 6" />
    </>
  ),
  columns: (
    <>
      <rect width="18" height="18" x="3" y="3" rx="2" />
      <path d="M12 3v18" />
    </>
  ),
  eye: (
    <>
      <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  list: (
    <>
      <path d="M3 5h.01" />
      <path d="M3 12h.01" />
      <path d="M3 19h.01" />
      <path d="M8 5h13" />
      <path d="M8 12h13" />
      <path d="M8 19h13" />
    </>
  ),
  "list-tree": (
    <>
      <path d="M8 5h13" />
      <path d="M13 12h8" />
      <path d="M13 19h8" />
      <path d="M3 10a2 2 0 0 0 2 2h3" />
      <path d="M3 5v12a2 2 0 0 0 2 2h3" />
    </>
  ),
  trash: (
    <>
      <path d="M3 6h18" />
      <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
    </>
  ),
  "arrow-up": <path d="m18 15-6-6-6 6" />,
  "arrow-down": <path d="m6 9 6 6 6-6" />,
  "case-sensitive": <g dangerouslySetInnerHTML={{ __html: FIND_ICON_MARKUP.caseSensitive }} />,
  "whole-word": <g dangerouslySetInnerHTML={{ __html: FIND_ICON_MARKUP.wholeWord }} />,
  regex: <g dangerouslySetInnerHTML={{ __html: FIND_ICON_MARKUP.regex }} />,
  "chevron-down": <path d="m6 9 6 6 6-6" />,
  "chevron-left": <path d="m15 18-6-6 6-6" />,
  "chevron-right": <path d="m9 18 6-6-6-6" />,
  "rotate-ccw": (
    <>
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
    </>
  ),
  minimize: <path d="M5 12h14" />,
  maximize: <rect width="18" height="18" x="3" y="3" rx="2" />,
  restore: (
    <>
      <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
    </>
  ),
  palette: (
    <>
      <path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z" />
      <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />
      <circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
      <circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />
      <circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />
    </>
  ),
  sigma: <path d="M18 7V5a1 1 0 0 0-1-1H6.5a.5.5 0 0 0-.4.8l4.5 6a2 2 0 0 1 0 2.4l-4.5 6a.5.5 0 0 0 .4.8H17a1 1 0 0 0 1-1v-2" />,
  link: (
    <>
      <path d="m11 6 1.5-1.5a5 5 0 0 1 8.415 3.51A5 5 0 0 1 19.5 11.5L18 13" />
      <path d="m13 18-1.5 1.5a5 5 0 0 1-8.415-3.51A5 5 0 0 1 4.5 12.5L6 11" />
      <path d="m9 15 6-6" />
    </>
  ),
  shield: (
    <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 16v-4" />
      <path d="M12 8h.01" />
    </>
  ),
  bell: (
    <>
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.7 21a2 2 0 0 1-3.4 0" />
    </>
  ),
  "circle-help": (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
      <path d="M12 17h.01" />
    </>
  ),
  "triangle-alert": (
    <>
      <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </>
  ),
  "zoom-in": (
    <>
      <circle cx="11" cy="11" r="8" />
      <line x1="21" x2="16.65" y1="21" y2="16.65" />
      <line x1="11" x2="11" y1="8" y2="14" />
      <line x1="8" x2="14" y1="11" y2="11" />
    </>
  ),
  "zoom-out": (
    <>
      <circle cx="11" cy="11" r="8" />
      <line x1="21" x2="16.65" y1="21" y2="16.65" />
      <line x1="8" x2="14" y1="11" y2="11" />
    </>
  ),
  "default-view": (
    <>
      <path d="M3 7V5a2 2 0 0 1 2-2h2" />
      <path d="M17 3h2a2 2 0 0 1 2 2v2" />
      <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
      <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
    </>
  ),
  "fit-width": (
    <>
      <path d="m18 8 4 4-4 4" />
      <path d="M2 12h20" />
      <path d="m6 8-4 4 4 4" />
    </>
  ),
  refresh: (
    <>
      <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
      <path d="M21 3v5h-5" />
      <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
      <path d="M8 16H3v5" />
    </>
  ),
  "git-compare": (
    <>
      <circle cx="6" cy="6" r="2" />
      <circle cx="6" cy="18" r="2" />
      <circle cx="18" cy="18" r="2" />
      <path d="M6 8v8" />
      <path d="M8 18h8" />
      <path d="M18 16V9a3 3 0 0 0-3-3H8" />
    </>
  ),
  git: (
    <>
      <circle cx="6" cy="6" r="2.5" />
      <circle cx="6" cy="18" r="2.5" />
      <circle cx="18" cy="8" r="2.5" />
      <path d="M6 8.5v7" />
      <path d="M18 10.5c0 3.2-3.5 3.6-7 4" />
    </>
  ),
  "git-branch": (
    <>
      <circle cx="6" cy="5" r="2.5" />
      <circle cx="6" cy="19" r="2.5" />
      <circle cx="18" cy="7" r="2.5" />
      <path d="M6 7.5v9" />
      <path d="M18 9.5c0 4.5-3 5.5-7 5.5H6" />
    </>
  ),
  cloud: <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" />,
  "git-branch-plus": (
    <>
      <circle cx="6" cy="5" r="2.5" />
      <circle cx="6" cy="19" r="2.5" />
      <path d="M6 7.5v9" />
      <path d="M6 14.5c0-3 2.5-4.5 6-4.5h2" />
      <path d="M17 7v6" />
      <path d="M14 10h6" />
    </>
  ),
  download: (
    <>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="m7 10 5 5 5-5" />
      <path d="M12 15V3" />
    </>
  ),
  upload: (
    <>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="m17 8-5-5-5 5" />
      <path d="M12 3v12" />
    </>
  ),
  "chevrons-up": (
    <>
      <path d="m17 11-5-5-5 5" />
      <path d="m17 18-5-5-5 5" />
    </>
  ),
  "chevrons-down": (
    <>
      <path d="m7 6 5 5 5-5" />
      <path d="m7 13 5 5 5-5" />
    </>
  ),
  whitespace: (
    <>
      <circle cx="4" cy="12" r="1" />
      <circle cx="9" cy="12" r="1" />
      <circle cx="15" cy="12" r="1" />
      <circle cx="20" cy="12" r="1" />
      <path d="M11 12h2" />
    </>
  ),
  "blank-line": (
    <>
      <path d="M3 6h18" />
      <path d="M3 18h18" />
      <path d="M3 12h18" strokeDasharray="2 3" />
    </>
  ),
  "carriage-return": (
    <>
      <path d="M20 5v9a4 4 0 0 1-4 4H5" />
      <path d="m9 14-4 4 4 4" />
    </>
  ),
  replace: (
    <>
      <path d="M14 4h6v6" />
      <path d="m20 4-7.5 7.5a2.12 2.12 0 0 0 0 3" />
      <path d="m14 14-3 3H4" />
      <path d="m7 14-3 3 3 3" />
    </>
  ),
  "replace-all": (
    <>
      <path d="M14 4h6v6" />
      <path d="m20 4-7.5 7.5a2.12 2.12 0 0 0 0 3" />
      <path d="m14 14-3 3H4" />
      <path d="m7 14-3 3 3 3" />
      <path d="M14 20h6" />
    </>
  ),
  pencil: (
    <>
      <path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" />
      <path d="m15 5 4 4" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof ICONS;

export function Icon({
  name,
  size = 16,
  ...props
}: { name: IconName; size?: number } & Omit<SVGProps<SVGSVGElement>, "name">) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {ICONS[name]}
    </svg>
  );
}

/** First three letters of the extension, uppercased, for the type label. */
export function fileTypeLabel(path: string | null | undefined): string {
  if (!path) return "";
  const name = path.split(/[\\/]/).pop() ?? "";
  const dot = name.lastIndexOf(".");
  if (dot < 1) return "";
  return name.slice(dot + 1, dot + 4).toUpperCase();
}

/**
 * Lucide document icon with the three-letter extension label inside the page,
 * inset from the outline. Locked tabs keep their separate small lock badge.
 */
export function FileTypeIcon({
  path,
  size = 14,
  className,
  locked = false,
}: {
  path: string | null | undefined;
  size?: number;
  className?: string;
  /** Shifts the label clear of the corner lock badge on locked tabs. */
  locked?: boolean;
}) {
  const label = fileTypeLabel(path);
  const classes = ["file-type-icon"];
  if (className) classes.push(className);
  return (
    <svg
      className={classes.join(" ")}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" />
      <path d="M14 2v5a1 1 0 0 0 1 1h5" />
      {label && (
        <text
          x={locked ? 10.5 : 11.5}
          y={16.5}
          textAnchor="middle"
          fontFamily="system-ui, sans-serif"
          fontSize={6}
          fontWeight={700}
          stroke="none"
          fill="currentColor"
        >
          {label}
        </text>
      )}
    </svg>
  );
}

/** Concrete outline syntax type → icon letter, e.g. class → C, function → F. */
const OUTLINE_SYMBOL_LETTERS: Record<string, string> = {
  标题: "H",
  类: "C",
  结构体: "S",
  接口: "I",
  枚举: "E",
  命名空间: "N",
  模块: "M",
  包: "P",
  特质: "T",
  实现: "I",
  类型别名: "T",
  记录: "R",
  混入: "X",
  协议: "P",
  扩展: "X",
  注解: "A",
  单例对象: "O",
  函数: "F",
  方法: "M",
  构造函数: "C",
  子程序: "S",
  键: "K",
  节: "S",
  标签: "T",
  选择器: "S",
  "@ 规则": "R",
  表: "T",
  视图: "V",
  索引: "I",
  存储过程: "P",
  触发器: "T",
  数据库: "D",
  序列: "Q",
  图: "G",
  子图: "G",
  参与者: "A",
  图标题: "T",
};

/**
 * Lucide document icon with a syntax-type letter, matching FileTypeIcon's
 * outline and stroke convention so outline rows read as part of the same set.
 */
export function OutlineSymbolIcon({
  symbol,
  size = 14,
  className,
}: {
  symbol: string;
  size?: number;
  className?: string;
}) {
  const letter = OUTLINE_SYMBOL_LETTERS[symbol] ?? "";
  const classes = ["file-type-icon"];
  if (className) classes.push(className);
  return (
    <svg
      className={classes.join(" ")}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" />
      <path d="M14 2v5a1 1 0 0 0 1 1h5" />
      {letter && (
        <text
          x={11.5}
          y={16.5}
          textAnchor="middle"
          fontFamily="system-ui, sans-serif"
          fontSize={6}
          fontWeight={700}
          stroke="none"
          fill="currentColor"
        >
          {letter}
        </text>
      )}
    </svg>
  );
}

/** Panda mark based on panda-live's build/icon.svg with a Lite badge. */
export function PandaMark({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="8.4" cy="9" r="5.4" fill="#2f353b" />
      <circle cx="23.6" cy="9" r="5.4" fill="#2f353b" />
      <circle cx="16" cy="17.8" r="11.2" fill="#ffffff" stroke="#c9d1d8" strokeWidth="0.9" />
      <ellipse cx="11.3" cy="16.3" rx="3.4" ry="4.3" transform="rotate(-18 11.3 16.3)" fill="#2f353b" />
      <ellipse cx="20.7" cy="16.3" rx="3.4" ry="4.3" transform="rotate(18 20.7 16.3)" fill="#2f353b" />
      <circle cx="11.9" cy="15.6" r="1.2" fill="#ffffff" />
      <circle cx="20.1" cy="15.6" r="1.2" fill="#ffffff" />
      <ellipse cx="16" cy="20.5" rx="2" ry="1.5" fill="#2f353b" />
      <path
        d="M13.6 22.6c.9 1.1 1.7 1.5 2.4 1.5s1.5-.4 2.4-1.5"
        fill="none"
        stroke="#2f353b"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
      <rect
        x="18"
        y="22"
        width="13"
        height="8"
        rx="4"
        fill="#2563eb"
        stroke="#ffffff"
        strokeWidth="1.1"
      />
      <text
        x="24.5"
        y="27.8"
        textAnchor="middle"
        fontSize="5"
        fontWeight="700"
        fontFamily="system-ui, sans-serif"
        fill="#ffffff"
      >
        LITE
      </text>
    </svg>
  );
}

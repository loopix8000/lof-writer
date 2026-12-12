import type { CSSProperties } from "react";
import type { normalizeEditorStyle } from "../core/typesetting.mjs";

// 드래그 중에는 같은 조판을 쓰는 원고만 미리 바꾸고, 손을 떼면 저장한 값으로 그린다.
export const paddingPreviewKey = (kind: string, page: boolean) =>
  `--preview-${kind === "episode" ? "episode" : "document"}-${page ? "page" : "editor"}-padding`;

export function manuscriptPadding(kind: string, style: ReturnType<typeof normalizeEditorStyle>, mobile = false) {
  const page = !mobile && style.pageViewEnabled;
  const padding = page ? `${style.pagePaddingMm}mm` : `${style.editorPaddingPx}px`;
  return {
    "--editor-padding-x": `var(${paddingPreviewKey(kind, page)}, ${padding})`,
    paddingInline: "var(--editor-padding-x)",
  } as CSSProperties;
}

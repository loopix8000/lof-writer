import { useCallback, useLayoutEffect, useRef, type ReactNode, type UIEvent } from "react";
import { Feather } from "lucide-react";
import { readWorkspaceState, saveWorkspaceScroll, type ScrollPosition } from "./workspace-state";
import { attachEditorScrollbar } from "./mobile/editor-scrollbar";

export type EditorScrollPositions = Map<string, ScrollPosition>;

export function EndMarker() {
  return (
    <div className="end-marker" aria-hidden="true">
      <Feather size={18} strokeWidth={1.5} />
    </div>
  );
}

// 문서마다 스크롤을 기억하고, 편집기 내용이 붙은 뒤 화면을 그리기 전에 복원한다.
// interrupt가 바뀌면(출처 링크·북마크로 특정 위치로 이동) 남은 복원을 멈춰 이동한 위치를 덮어쓰지 않는다.
export default function EditorScroll({ documentId, positions, scope, visible = true, interrupt, mobile = false, children }: {
  documentId: string;
  positions: EditorScrollPositions;
  scope?: string;
  visible?: boolean;
  interrupt?: number | null;
  mobile?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const indicator = useRef<HTMLDivElement>(null);
  const restoring = useRef(false);
  const cancelRestore = useRef<(() => void) | null>(null);
  const remember = useCallback((event?: UIEvent<HTMLDivElement>) => {
    const element = ref.current;
    const target = event?.target;
    // 표·도구 막대 등 본문 안의 별도 스크롤은 원고 위치를 바꾸지 않는다.
    if (target && target !== element && !(target instanceof HTMLElement && target.matches(".source-editor .cm-scroller"))) return;
    // 메모 화면이나 PIN 화면에 가려진 동안의 높이 0을 저장하지 않는다.
    if (restoring.current || !element?.clientHeight) return;
    const previous = positions.get(documentId);
    const source = target instanceof HTMLElement && target !== element
      ? target
      : !event || !previous ? element.querySelector<HTMLElement>(".source-editor .cm-scroller") : null;
    const position = {
      top: element.scrollTop,
      left: element.scrollLeft,
      sourceTop: source?.scrollTop ?? previous?.sourceTop ?? 0,
      sourceLeft: source?.scrollLeft ?? previous?.sourceLeft ?? 0,
    };
    positions.set(documentId, position);
    if (scope) saveWorkspaceScroll(scope, documentId, position);
  }, [documentId, positions, scope]);

  useLayoutEffect(() => {
    const element = ref.current;
    const value = scope ? readWorkspaceState(scope).scroll?.[documentId] : positions.get(documentId);
    const saved = value && typeof value === "object" &&
      ["top", "left", "sourceTop", "sourceLeft"].every(key => Number.isFinite((value as any)[key]) && (value as any)[key] >= 0)
      ? value as ScrollPosition : undefined;
    let observer: MutationObserver | undefined, resize: ResizeObserver | undefined;
    let frame: number | undefined, timeout: ReturnType<typeof setTimeout> | undefined;
    let canceled = false;
    const restore = () => {
      if (!element || !saved || canceled || !element.clientHeight) return;
      element.scrollTop = saved.top;
      element.scrollLeft = saved.left;
      const source = element.querySelector<HTMLElement>(".source-editor .cm-scroller");
      if (source) {
        source.scrollTop = saved.sourceTop;
        source.scrollLeft = saved.sourceLeft;
      }
    };
    if (element && saved && visible) {
      positions.set(documentId, saved);
      restoring.current = true;
      restore();
      frame = requestAnimationFrame(restore);
      // 글꼴이나 원문 편집기가 늦게 준비되어도 첫 높이로 저장값을 덮어쓰지 않는다.
      const scheduleRestore = () => {
        if (canceled) return;
        if (frame !== undefined) cancelAnimationFrame(frame);
        frame = requestAnimationFrame(restore);
      };
      resize = new ResizeObserver(scheduleRestore);
      if (element.firstElementChild) resize.observe(element.firstElementChild);
      void document.fonts.ready.then(scheduleRestore);
      timeout = setTimeout(() => { restore(); stopRestoring(); }, 1500);
      // 원문 편집기 코드를 처음 읽는 동안에는 준비가 끝난 뒤에도 위치를 복원한다.
      if (element.querySelector(".source-editor") && !element.querySelector(".cm-scroller")) {
        observer = new MutationObserver(() => {
          if (!element.querySelector(".source-editor .cm-scroller")) return;
          observer?.disconnect(); frame = requestAnimationFrame(restore);
        });
        observer.observe(element, { childList: true, subtree: true });
      }
    }
    function stopRestoring() {
      if (canceled) return;
      canceled = true;
      restoring.current = false;
      observer?.disconnect(); resize?.disconnect();
      if (frame !== undefined) cancelAnimationFrame(frame);
      clearTimeout(timeout);
    }
    cancelRestore.current = stopRestoring;
    element?.addEventListener("wheel", stopRestoring, { passive: true });
    element?.addEventListener("pointerdown", stopRestoring, { passive: true });
    element?.addEventListener("keydown", stopRestoring);
    element?.addEventListener("touchstart", stopRestoring, { passive: true });
    return () => {
      const wasRestoring = restoring.current;
      stopRestoring();
      element?.removeEventListener("wheel", stopRestoring);
      element?.removeEventListener("pointerdown", stopRestoring);
      element?.removeEventListener("keydown", stopRestoring);
      element?.removeEventListener("touchstart", stopRestoring);
      if (cancelRestore.current === stopRestoring) cancelRestore.current = null;
      if (!wasRestoring) remember();
    };
  }, [documentId, positions, scope, visible, remember]);

  // 편집기가 지정 위치로 스크롤하는 효과보다 먼저 실행되어, 남은 복원이 그 위치를 덮어쓰지 않게 한다.
  useLayoutEffect(() => {
    if (interrupt) cancelRestore.current?.();
  }, [interrupt]);

  useLayoutEffect(() => {
    const scroll = ref.current, track = indicator.current;
    if (scroll && track) return attachEditorScrollbar(scroll, track);
  }, [mobile, documentId]);

  return (
    <div ref={ref} className="editor-scroll" onScrollCapture={remember}>
      {children}
      {mobile && <div ref={indicator} className="m-editor-scroll-track" aria-hidden="true" hidden />}
    </div>
  );
}

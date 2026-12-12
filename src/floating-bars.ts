/*
 * 커서를 화면 안으로 맞출 때 원고 스크롤 상자 위아래에 둘 여백. 모바일에서는 떠 있는 상단 바·하단 툴바에,
 * PC에서는 위에 붙는 서식 막대에 커서가 가리지 않고 창 바닥에 붙지 않게 한다. 새 집필 편집기(CodeMirror)와
 * 서식 편집기(ProseMirror)가 함께 쓴다.
 *
 * 여백은 원고 스크롤 상자(.editor-scroll)의 scroll-padding으로 CSS에서만 정한다(모바일은 mobile.css, PC는 style.css).
 * 두 편집기 모두 커서를 화면 안으로 맞출 때 CSS scroll-padding을 스스로 읽지 않으므로 여기서 읽어 넘긴다.
 */

/** 원고 스크롤 상자 위아래에 둘 여백(px). 정하지 않았으면 0이다. */
export function floatingBarInsets(dom: Element | null | undefined) {
  const scroller = dom?.closest<HTMLElement>(".editor-scroll");
  if (!scroller) return { top: 0, bottom: 0 };
  const style = getComputedStyle(scroller);
  return {
    top: Number.parseFloat(style.scrollPaddingTop) || 0,
    bottom: Number.parseFloat(style.scrollPaddingBottom) || 0,
  };
}

/**
 * ProseMirror의 scrollThreshold·scrollMargin 값. 커서를 맞출 때마다 읽히므로 그때의 바 높이를 돌려준다.
 * extra는 바 높이에 더할 여백이다.
 */
export function proseMirrorInsets(getDom: () => Element | null | undefined, extra: number) {
  return {
    left: extra,
    right: extra,
    get top() { return floatingBarInsets(getDom()).top + extra; },
    get bottom() { return floatingBarInsets(getDom()).bottom + extra; },
  };
}

/**
 * 문단을 눌러 키보드가 올라오면 화면이 줄어드는데, 두 편집기 모두 커서를 다시 맞추지 않아 커서가 키보드·하단 툴바에
 * 가린다. 편집 중에 화면이 줄어들면 reveal로 커서를 다시 보이게 한다. 키보드가 내려갈 때(화면이 커질 때)는 하지 않는다.
 * 돌려준 함수로 정리한다.
 */
export function revealCursorOnKeyboard(editing: () => boolean, reveal: () => void) {
  const viewportHeight = () => window.visualViewport?.height ?? window.innerHeight;
  let lastHeight = viewportHeight(), frame = 0;
  const onResize = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const height = viewportHeight(), shrank = height < lastHeight - 1;
      lastHeight = height;
      if (shrank && editing()) reveal();
    });
  };
  window.addEventListener("resize", onResize);
  window.visualViewport?.addEventListener("resize", onResize);
  return () => {
    window.removeEventListener("resize", onResize);
    window.visualViewport?.removeEventListener("resize", onResize);
    cancelAnimationFrame(frame);
  };
}

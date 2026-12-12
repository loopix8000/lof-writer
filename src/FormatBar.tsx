import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useLiquidGlass } from "./liquid-glass";

// 편집기 위의 서식 막대. 스크롤해 상단에 고정됐을 때의 모양을 스스로 판단한다.
export default function FormatBar({ inactive, visible, children }: { inactive: boolean; visible: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  useLiquidGlass(ref, visible);
  useLayoutEffect(() => {
    const bar = ref.current, scroll = bar?.closest<HTMLElement>(".editor-scroll");
    // 모바일은 하단 툴바를 쓰므로 숨긴 PC 서식 막대의 위치를 스크롤마다 재지 않는다.
    if (!bar || !scroll || !visible || bar.closest(".mobile-app")) return;
    let frame: number | undefined;
    const update = () => {
      frame = undefined;
      if (!scroll.clientHeight) return;
      const top = Number.parseFloat(getComputedStyle(bar).top) || 0;
      const edge = scroll.getBoundingClientRect().top + scroll.clientTop + top;
      setStuck(scroll.scrollTop > 0 && bar.getBoundingClientRect().top <= edge + 0.5);
    };
    const schedule = () => { if (frame === undefined) frame = requestAnimationFrame(update); };
    // 실제 고정 위치를 기준으로 판단하며 스크롤이나 막대 높이는 변경하지 않는다.
    update();
    scroll.addEventListener("scroll", schedule, { passive: true });
    const resize = new ResizeObserver(schedule);
    resize.observe(scroll);
    resize.observe(bar);
    if (bar.parentElement) resize.observe(bar.parentElement);
    return () => {
      scroll.removeEventListener("scroll", schedule);
      resize.disconnect();
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [inactive, visible]);
  const hidden = inactive && stuck;
  return <div ref={ref} className={`format-bar${inactive ? " inactive" : ""}${stuck ? " is-stuck" : ""}`}
    aria-hidden={hidden || undefined} aria-disabled={inactive || undefined} inert={inactive}>
    {children}
  </div>;
}

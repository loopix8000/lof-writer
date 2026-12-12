const INSET = 3;
const MIN_THUMB = 32;
const FOLLOW_MS = 24;

// 본문은 WebView의 터치·관성 스크롤에 맡긴다. 표시 막대만 프레임 사이의 이동을 보간한다.
export function attachEditorScrollbar(scroll: HTMLElement, track: HTMLElement) {
  const sheet = scroll.firstElementChild;
  if (!sheet || sheet === track) return;
  const touch = window.matchMedia("(hover: none) and (pointer: coarse)");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let viewportHeight = 0, distance = 0, travel = 0;
  let y = 0, goal = 0, lastTime = 0;
  let frame = 0, fadeTimer = 0;

  const target = () => Math.max(0, Math.min(1, scroll.scrollTop / distance)) * travel;
  const draw = () => { track.style.transform = `translate3d(0, ${y}px, 0)`; };
  const tick = (time: number) => {
    frame = 0;
    if (track.hidden) { lastTime = 0; return; }
    const delta = goal - y;
    // 찾기·북마크로 멀리 이동하면 바로 맞추고, 짧은 움직임은 화면 주사율과 무관하게 따라간다.
    if (reduced.matches || Math.abs(delta) < 0.05 || Math.abs(delta) > travel / 3) {
      y = goal;
      lastTime = 0;
    } else {
      const dt = lastTime ? time - lastTime : 16;
      y += delta * (1 - Math.exp(-dt / FOLLOW_MS));
      lastTime = time;
      frame = requestAnimationFrame(tick);
    }
    draw();
  };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(tick); };
  const fade = () => {
    fadeTimer = 0;
    track.classList.remove("scrolling");
  };
  const onScroll = () => {
    if (track.hidden) return;
    goal = target();
    if (!fadeTimer) track.classList.add("scrolling");
    clearTimeout(fadeTimer);
    fadeTimer = window.setTimeout(fade, 650);
    schedule();
  };

  // 문단의 실제 높이가 뒤늦게 반영돼도 막대가 한 번에 뒤로 튀지 않게 한다.
  const resize = new ResizeObserver(() => {
    const height = scroll.clientHeight, content = scroll.scrollHeight;
    const length = height - INSET * 2;
    const viewportChanged = height !== viewportHeight;
    viewportHeight = height;
    distance = content - height;
    track.hidden = distance <= 0 || length <= MIN_THUMB;
    if (track.hidden) return;
    const thumbHeight = Math.max(MIN_THUMB, length * height / content);
    travel = length - thumbHeight;
    goal = target();
    track.style.setProperty("--thumb-height", `${thumbHeight}px`);
    if (fadeTimer && !viewportChanged) schedule();
    else { y = goal; draw(); }
  });
  const stop = () => {
    scroll.removeEventListener("scroll", onScroll);
    resize.disconnect();
    cancelAnimationFrame(frame);
    frame = lastTime = 0;
    clearTimeout(fadeTimer);
    fade();
    track.hidden = true;
    scroll.classList.remove("m-touch-scroll");
  };
  const sync = () => {
    if (!touch.matches) { stop(); return; }
    scroll.classList.add("m-touch-scroll");
    resize.observe(scroll);
    resize.observe(sheet);
    scroll.addEventListener("scroll", onScroll, { passive: true });
  };
  sync();
  touch.addEventListener("change", sync);
  return () => {
    touch.removeEventListener("change", sync);
    stop();
  };
}

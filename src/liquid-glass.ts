import { useEffect, useSyncExternalStore, type RefObject } from "react";

/*
 * 리퀴드 글라스(굴절 + 선택적 색수차) 효과.
 *
 * 둥근 사각형의 가장자리(bezel 폭)에서 안쪽 픽셀을 끌어오는 변위 맵으로 굴절시키는 SVG 필터를 backdrop-filter로 건다.
 * 스크롤할 때마다 매 프레임 다시 계산되므로 필터 영역을 요소 크기로 한정한다.
 * 블러는 SVG 안에서 하지 않고 CSS의 blur()를 굴절 필터 뒤에 이어 건다. blur()를 앞에 두면 변위 맵이 요소와 어긋나 굴절이 약해진다.
 * PC(WebView2)와 Android(WebView) 모두 크로미움이라 backdrop-filter에 SVG 필터를 쓸 수 있으므로,
 * 배경을 복제하지 않고 스크롤되는 원고를 그대로 굴절시킨다.
 */

export interface LiquidGlassOptions {
  /** 굴절 강도(px). 가장자리에서 최대 scale/2만큼 안쪽 픽셀을 끌어온다. */
  scale: number;
  /** 색수차. 0이면 굴절을 한 번만 하고, 0보다 크면 R은 scale+값, B는 scale-값으로 굴절한다. */
  aberration: number;
  /** 가장자리에서 굴절이 일어나는 폭(px). */
  bezel: number;
  /** 굴절 결과에 거는 블러(px). CSS의 blur()로 건다. */
  blur: number;
}

/** 집필 화면의 도구 막대·더보기 메뉴에 쓰는 값. 색수차는 가볍게 하려고 끈다. */
export const WRITER_GLASS: LiquidGlassOptions = { scale: 20, aberration: 0, bezel: 8, blur: 2.2 };

/**
 * 리퀴드 글라스를 처음에 켤지. 모바일 기기에서만 켜고, PC는 꺼 둔다(설정에서 켤 수 있다).
 * 창 폭으로 정하는 모바일 화면 여부와 달리 기기 종류로 정해, 좁은 PC 창에서도 PC 기본값을 쓴다.
 */
export const DEFAULT_GLASS_ON = typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

/** 유리 배경의 불투명도(%) 기본값과 범위. 높을수록 뒤 원고가 덜 비친다. */
export const DEFAULT_GLASS_OPACITY = 65;
export const GLASS_OPACITY_MIN = 20;
export const GLASS_OPACITY_MAX = 95;

export function glassOpacity(value: unknown) {
  const n = Number(value);
  if (value == null || value === "" || !Number.isFinite(n)) return DEFAULT_GLASS_OPACITY;
  return Math.min(GLASS_OPACITY_MAX, Math.max(GLASS_OPACITY_MIN, Math.round(n)));
}

/* 설정의 켜기/끄기는 여러 화면의 훅이 함께 따르므로 모듈 단위 상태로 둔다. */
let glassOn = true;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
const readGlassOn = () => glassOn;

export function setLiquidGlassEnabled(on: boolean) {
  if (glassOn === on) return;
  glassOn = on;
  for (const listener of listeners) listener();
}

/** 유리 배경의 불투명도를 CSS 변수(--glass-opacity)로 문서 전체에 내린다. */
export function applyGlassOpacity(value: unknown) {
  document.documentElement.style.setProperty("--glass-opacity", `${glassOpacity(value)}%`);
}

const SVG_NS = "http://www.w3.org/2000/svg";
/* R 굴절본에서는 R과 G의 절반을, B 굴절본에서는 B와 G의 절반을 남긴다. 두 결과를 더하면 G는 두 굴절의 평균이 된다. */
const KEEP_R = "1 0 0 0 0  0 0.5 0 0 0  0 0 0 0 0  0 0 0 1 0";
const KEEP_B = "0 0 0 0 0  0 0.5 0 0 0  0 0 1 0 0  0 0 0 1 0";

let defs: SVGDefsElement | null = null;
let uid = 0;
let supported: boolean | undefined;
const mapCache = new Map<string, string>();

function isSupported() {
  if (supported === undefined) {
    supported = typeof CSS !== "undefined" && (
      CSS.supports("backdrop-filter", "url(#a)") || CSS.supports("-webkit-backdrop-filter", "url(#a)")
    );
  }
  return supported;
}

/* 모든 유리 요소가 함께 쓰는 SVG 필터 보관소. display:none이면 필터가 동작하지 않으므로 크기 0으로 숨긴다. */
function getDefs() {
  if (defs?.isConnected) return defs;
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.setAttribute("aria-hidden", "true");
  svg.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none";
  defs = document.createElementNS(SVG_NS, "defs");
  svg.appendChild(defs);
  document.body.appendChild(svg);
  return defs;
}

function svgEl(name: string, attrs: Record<string, string | number>) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

/* 둥근 사각형의 SDF로 변위 맵을 만든다. bezel 폭 안에서는 안쪽을 향하는 방향을 R=x, G=y에 기록하며 128은 변위 없음이다. */
function makeMap(w: number, h: number, radius: number, bezel: number, dpr: number) {
  const key = [w, h, radius, bezel, dpr].join(",");
  const cached = mapCache.get(key);
  if (cached) return cached;

  const cw = Math.max(1, Math.round(w * dpr));
  const ch = Math.max(1, Math.round(h * dpr));
  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  const img = ctx.createImageData(cw, ch);
  const data = img.data;
  const hx = w / 2, hy = h / 2;
  const r = Math.min(radius, hx, hy);
  const sdf = (px: number, py: number) => {
    const qx = Math.abs(px - hx) - (hx - r);
    const qy = Math.abs(py - hy) - (hy - r);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  };

  for (let j = 0; j < ch; j++) {
    for (let i = 0; i < cw; i++) {
      const px = (i + 0.5) / dpr, py = (j + 0.5) / dpr;
      const dist = -sdf(px, py);
      let dx = 0, dy = 0;
      if (dist > 0 && dist < bezel) {
        const m = (1 - dist / bezel) ** 2;
        const gx = sdf(px + 1, py) - sdf(px - 1, py);
        const gy = sdf(px, py + 1) - sdf(px, py - 1);
        const l = Math.hypot(gx, gy) || 1;
        dx = -gx / l * m;
        dy = -gy / l * m;
      }
      const k = (j * cw + i) * 4;
      data[k] = 128 + dx * 127;
      data[k + 1] = 128 + dy * 127;
      data[k + 2] = 128;
      data[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const url = canvas.toDataURL();
  if (mapCache.size > 32) mapCache.clear();
  mapCache.set(key, url);
  return url;
}

function buildFilter(id: string, { scale, aberration }: LiquidGlassOptions) {
  const filter = svgEl("filter", {
    id,
    filterUnits: "userSpaceOnUse",
    primitiveUnits: "userSpaceOnUse",
    "color-interpolation-filters": "sRGB",
  });
  const image = svgEl("feImage", { x: 0, y: 0, preserveAspectRatio: "none", result: "map" });
  filter.appendChild(image);
  const displace = (amount: number, result: string) => svgEl("feDisplacementMap", {
    in: "SourceGraphic", in2: "map", scale: amount, xChannelSelector: "R", yChannelSelector: "G", result,
  });
  if (aberration > 0) {
    // 색수차는 굴절을 두 번만 한다. R은 scale+aberration, B는 scale-aberration이고 G는 둘의 평균이다.
    const passes = [["R", scale + aberration, KEEP_R], ["B", Math.max(0, scale - aberration), KEEP_B]] as const;
    for (const [channel, amount, matrix] of passes) {
      filter.appendChild(displace(amount, `d${channel}`));
      filter.appendChild(svgEl("feColorMatrix", { in: `d${channel}`, type: "matrix", values: matrix, result: `c${channel}` }));
    }
    // 두 결과를 더한다. 알파는 2가 되지만 1로 잘리므로 불투명하게 남는다.
    filter.appendChild(svgEl("feComposite", { in: "cR", in2: "cB", operator: "arithmetic", k1: 0, k2: 1, k3: 1, k4: 0, result: "refracted" }));
  } else {
    filter.appendChild(displace(scale, "refracted"));
  }
  getDefs().appendChild(filter);
  return { filter, image };
}

/**
 * 요소 뒤로 비치는 화면에 리퀴드 글라스 굴절을 건다.
 * 반투명 배경과 광택은 CSS의 [data-liquid-glass] 선택자에서 정하며, 설정에서 끄면 원래 모습으로 돌아간다.
 */
export function useLiquidGlass(
  ref: RefObject<HTMLElement | null>,
  enabled = true,
  options: LiquidGlassOptions = WRITER_GLASS,
) {
  const { scale, aberration, bezel, blur } = options;
  const allowed = useSyncExternalStore(subscribe, readGlassOn, readGlassOn);
  useEffect(() => {
    const target = ref.current;
    if (!enabled || !allowed || !target || !isSupported()) return;
    let glass: ReturnType<typeof buildFilter> | null = null;
    let mapKey = "";
    let frame: number | undefined;
    let reviveFrame: number | undefined;

    // 크기·모서리 반경·화면 배율이 바뀔 때만 변위 맵을 다시 만든다.
    const sync = () => {
      frame = undefined;
      if (!glass) return;
      const w = target.offsetWidth, h = target.offsetHeight;
      if (!w || !h) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const radius = Math.min(Number.parseFloat(getComputedStyle(target).borderTopLeftRadius) || 0, w / 2, h / 2);
      const key = [w, h, radius, dpr].join("|");
      if (key === mapKey) return;
      mapKey = key;
      const { filter, image } = glass;
      const url = makeMap(w, h, radius, bezel, dpr);
      image.setAttribute("href", url);
      image.setAttribute("width", String(w));
      image.setAttribute("height", String(h));
      // 굴절은 항상 안쪽 픽셀을 끌어오므로 필터 영역을 요소 크기로 한정해 계산량을 줄인다.
      filter.setAttribute("x", "0");
      filter.setAttribute("y", "0");
      filter.setAttribute("width", String(w));
      filter.setAttribute("height", String(h));
    };
    const schedule = () => { if (frame === undefined) frame = requestAnimationFrame(sync); };

    const blurOnly = blur > 0 ? `blur(${blur}px)` : "";
    const apply = (value: string) => {
      target.style.setProperty("-webkit-backdrop-filter", value);
      target.style.setProperty("backdrop-filter", value);
    };

    // 필터를 새 id로 만들어 건다. 같은 id를 다시 걸면 브라우저가 깨진 필터를 그대로 재사용하므로 id를 바꾼다.
    const mount = () => {
      const id = `lg-filter-${++uid}`;
      const previous = glass;
      glass = buildFilter(id, { scale, aberration, bezel, blur });
      mapKey = "";
      sync();
      // 블러는 CSS로 굴절 뒤에 이어 건다.
      apply(blurOnly ? `url(#${id}) ${blurOnly}` : `url(#${id})`);
      previous?.filter.remove();
    };
    mount();
    // className은 React가 다시 쓰므로 데이터 속성으로 표시한다.
    target.setAttribute("data-liquid-glass", "");

    // Android WebView는 백그라운드로 가면 GPU 자원을 정리하면서 SVG 필터를 잃고, 돌아와도 스스로 다시 만들지 않는다.
    // SVG 필터가 깨지면 이어 건 blur()까지 함께 사라지므로, 화면이 숨을 때 굴절을 떼고 CSS 블러만 남겨 둔다.
    // 돌아오면 CSS 블러는 첫 화면부터 그려지고, 굴절은 화면이 다시 그려지기 시작한 두 번째 프레임에 새로 건다.
    // 프레임 콜백이 돈다는 것은 GPU가 다시 화면을 그리고 있다는 뜻이다.
    const revive = () => {
      if (reviveFrame !== undefined) cancelAnimationFrame(reviveFrame);
      reviveFrame = undefined;
      if (document.visibilityState !== "visible") {
        if (blurOnly) apply(blurOnly);
        return;
      }
      reviveFrame = requestAnimationFrame(() => {
        reviveFrame = requestAnimationFrame(() => {
          reviveFrame = undefined;
          mount();
        });
      });
    };

    const resize = new ResizeObserver(schedule);
    resize.observe(target);
    window.addEventListener("resize", schedule);
    document.addEventListener("visibilitychange", revive);
    window.addEventListener("pageshow", revive);
    return () => {
      resize.disconnect();
      window.removeEventListener("resize", schedule);
      document.removeEventListener("visibilitychange", revive);
      window.removeEventListener("pageshow", revive);
      if (frame !== undefined) cancelAnimationFrame(frame);
      if (reviveFrame !== undefined) cancelAnimationFrame(reviveFrame);
      target.style.removeProperty("-webkit-backdrop-filter");
      target.style.removeProperty("backdrop-filter");
      target.removeAttribute("data-liquid-glass");
      glass?.filter.remove();
    };
  }, [ref, enabled, allowed, scale, aberration, bezel, blur]);
}

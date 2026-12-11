import { useSyncExternalStore } from "react";

// 설정의 "새 집필 편집기(베타)" 스위치. 편집기를 부르는 화면을 고치지 않고 Writer가 직접 읽는다. 기본은 켜짐이다.
let enabled = true;
const listeners = new Set<() => void>();

export function setEpisodeEditorEnabled(value: boolean) {
  if (enabled === value) return;
  enabled = value;
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export function useEpisodeEditorEnabled() {
  return useSyncExternalStore(subscribe, () => enabled);
}

// 지금 화면에 보이는 새 집필 편집기 수. 모바일 툴바가 새 편집기에서 쓰지 않는 버튼(체크리스트)을 숨기는 데 쓴다.
let shown = 0;
const shownListeners = new Set<() => void>();

export function markEpisodeEditorShown() {
  shown++;
  shownListeners.forEach((listener) => listener());
  return () => {
    shown--;
    shownListeners.forEach((listener) => listener());
  };
}

const subscribeShown = (listener: () => void) => {
  shownListeners.add(listener);
  return () => { shownListeners.delete(listener); };
};

export function useEpisodeEditorShown() {
  return useSyncExternalStore(subscribeShown, () => shown > 0);
}

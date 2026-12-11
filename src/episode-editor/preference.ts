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

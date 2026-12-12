import { useSyncExternalStore } from "react";

// 이전 설정에서 새 편집기를 직접 끈 경우만 기존 선택을 이어받는다.
export function legacyEditorPreference(prefs: Record<string, unknown>) {
  return typeof prefs.useLegacyEditor === "boolean" ? prefs.useLegacyEditor : prefs.episodeEditorBeta === false;
}

let enabled = false;
const listeners = new Set<() => void>();

export function setLegacyEditorEnabled(value: boolean) {
  if (enabled === value) return;
  enabled = value;
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export function useLegacyEditorEnabled() {
  return useSyncExternalStore(subscribe, () => enabled);
}

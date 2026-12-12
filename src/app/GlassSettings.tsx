import { useEffect, useRef, useState } from "react";
import { GLASS_OPACITY_MAX, GLASS_OPACITY_MIN, applyGlassOpacity, glassOpacity } from "../liquid-glass";
import SettingsToggle from "./SettingsToggle";

/**
 * 집필 화면 리퀴드 글라스의 켜기/끄기와 유리 불투명도. 설정 목록(.settings-toggles) 안에 넣는다.
 * mobile은 모바일 화면(좁은 PC 창 포함)인지다. PC 화면에서는 모바일 화면에만 있는 상단 바 옵션을 숨긴다.
 */
export default function GlassSettings({ mobile, prefs, savePrefs, report }: {
  mobile: boolean;
  prefs: Record<string, any>;
  savePrefs: (patch: Record<string, any>) => Promise<void>;
  report: (error: unknown) => void;
}) {
  const enabled = prefs.liquidGlass !== false;
  const [draft, setDraft] = useState<number | null>(null);
  const opacity = draft ?? glassOpacity(prefs.liquidGlassOpacity);
  const pending = useRef<{ value: number; timer: number } | null>(null);
  const saveRef = useRef(savePrefs);
  const reportRef = useRef(report);
  saveRef.current = savePrefs;
  reportRef.current = report;

  // 슬라이더를 움직이는 동안에는 화면에 바로 반영하고, 저장은 손을 멈춘 뒤 한 번만 한다.
  const commit = () => {
    const next = pending.current;
    if (!next) return;
    window.clearTimeout(next.timer);
    pending.current = null;
    saveRef.current({ liquidGlassOpacity: next.value })
      .catch(reportRef.current)
      .finally(() => { if (!pending.current) setDraft(null); });
  };
  // 설정 화면을 닫을 때 저장하지 못한 값이 남아 있으면 마저 저장한다.
  useEffect(() => commit, []);

  const changeOpacity = (value: number) => {
    setDraft(value);
    applyGlassOpacity(value);
    if (pending.current) window.clearTimeout(pending.current.timer);
    pending.current = { value, timer: window.setTimeout(commit, 300) };
  };

  return (
    <>
      <SettingsToggle
        label="리퀴드 글라스"
        description={mobile
          ? "집필 화면의 하단 툴바, 더보기 메뉴, 찾기 창 뒤로 원고가 유리처럼 굴절되어 비칩니다."
          : "집필 화면의 서식 막대와 찾기 창 뒤로 원고가 유리처럼 굴절되어 비칩니다."}
        checked={enabled}
        onChange={(checked) => savePrefs({ liquidGlass: checked }).catch(report)}
      />
      {enabled && mobile && (
        <SettingsToggle
          label="상단 바에도 적용"
          description="모바일 집필 화면 위쪽에 떠 있는 서랍 버튼, 제목, 글자 수에도 유리 효과를 겁니다."
          checked={prefs.liquidGlassTopbar === true}
          onChange={(checked) => savePrefs({ liquidGlassTopbar: checked }).catch(report)}
        />
      )}
      {enabled && (
        <label className="settings-range">
          <span>
            <span>유리 불투명도</span>
            <small>높을수록 뒤의 원고가 덜 비쳐 버튼과 글자가 또렷해집니다.</small>
          </span>
          <span className="settings-range-control">
            <input
              type="range"
              aria-label="유리 불투명도"
              min={GLASS_OPACITY_MIN}
              max={GLASS_OPACITY_MAX}
              step={5}
              value={opacity}
              onChange={(e) => changeOpacity(Number(e.target.value))}
            />
            <output>{opacity}%</output>
          </span>
        </label>
      )}
    </>
  );
}

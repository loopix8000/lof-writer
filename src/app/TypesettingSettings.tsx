import {
  BookOpen,
  Check,
  FileText,
  FolderPlus,
  Monitor,
  RefreshCw,
  Search,
  Smartphone,
  Trash2,
  X,
} from "lucide-react";
import { useId, useLayoutEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import {
  DEFAULT_EDITOR_STYLE,
  DEFAULT_NOTE_EDITOR_STYLE,
  DIVIDER_STYLES,
  FONT_FAMILY_PRESETS,
  PLATFORM_STYLE_PRESETS,
  TYPESETTING_KINDS,
  WIDTH_PRESETS,
  normalizeEditorStyle,
  normalizeUserFonts,
} from "../../core/typesetting.mjs";
import { syncUserFonts } from "../font-loader";
import { paddingPreviewKey } from "../manuscript-padding";
import PillTabs from "../PillTabs";
import {
  call,
  type Kind,
  type SystemFontOption,
  type UserFont,
} from "../types";

import SettingsToggle from "./SettingsToggle";

type Props = {
  prefs: Record<string, any>;
  savePrefs?: (p: Record<string, any>) => Promise<void>;
  saveKindPrefs: (kind: Kind | "document", patch: Record<string, any>) => Promise<void>;
  report: (e: any) => void;
  message: (text: string, action?: { label: string; run: () => void }) => void;
  setTypesettingKind: Dispatch<SetStateAction<"episode" | "document">>;
  targetKind: "episode" | "document";
  inPanel: boolean;
  isMobile?: boolean;
};

type Preset = (typeof PLATFORM_STYLE_PRESETS)[number];
type PresetEnvironment = "모바일" | "데스크톱";

function presetLabel(preset: Preset) {
  return `${preset.environment} ${preset.name}`;
}

function PaddingControl({ kind, page, value, onSave }: {
  kind: Props["targetKind"];
  page: boolean;
  value: number;
  onSave: (value: number) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const label = page ? "A4 좌우 여백" : "원고 좌우 여백";
  const unit = page ? "mm" : "px", max = page ? 30 : 40;
  const amount = draft ? Math.max(0, Math.min(max, Math.round(Number(draft)))) : value;
  const key = paddingPreviewKey(kind, page);
  useLayoutEffect(() => {
    if (draft === null) return;
    const root = document.documentElement.style;
    root.setProperty(key, `${amount}${unit}`);
    return () => { root.removeProperty(key); };
  }, [key, draft, amount, unit]);
  const commit = () => {
    if (amount !== value) onSave(amount);
    setDraft(null);
  };
  return (
    <div className="typesetting-padding">
      <label htmlFor={id}>{label} ({unit})</label>
      <input
        type="range" min={0} max={max} step={1} value={amount}
        aria-label={`${label} 조절`} aria-valuetext={`양쪽 각각 ${amount}${unit}`}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onPointerUp={commit} onPointerCancel={() => setDraft(null)} onKeyUp={commit} onBlur={commit}
      />
      <input
        id={id} type="number" inputMode="numeric" min={0} max={max} step={1}
        aria-label={label} value={draft ?? value}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") { e.stopPropagation(); setDraft(null); }
        }}
      />
    </div>
  );
}

export default function TypesettingSettings({
  prefs,
  savePrefs,
  saveKindPrefs,
  report,
  message,
  setTypesettingKind,
  targetKind,
  inPanel,
  isMobile = false,
}: Props) {
  const environments: PresetEnvironment[] = isMobile ? ["모바일", "데스크톱"] : ["데스크톱", "모바일"];
  const [environment, setEnvironment] = useState<PresetEnvironment>(environments[0]);
  const [installingFont, setInstallingFont] = useState(false);
  const [systemPickerOpen, setSystemPickerOpen] = useState(false);
  const [systemFonts, setSystemFonts] = useState<SystemFontOption[] | null>(null);
  const [loadingSystemFonts, setLoadingSystemFonts] = useState(false);
  const [systemQuery, setSystemQuery] = useState("");
  const [lineHeightDraft, setLineHeightDraft] = useState<{ kind: Props["targetKind"]; value: string } | null>(null);

  const targetKindInfo =
    TYPESETTING_KINDS.find((k) => k.id === targetKind) || TYPESETTING_KINDS[0];
  const kindEditorStyle = normalizeEditorStyle(prefs, targetKind);
  const pagePadding = !isMobile && kindEditorStyle.pageViewEnabled;
  const currentPreset = PLATFORM_STYLE_PRESETS.find((preset) =>
    Object.entries(preset.style).every(
      ([key, value]) => kindEditorStyle[key as keyof typeof kindEditorStyle] === value,
    ),
  );
  const userFonts = useMemo(
    () => normalizeUserFonts(prefs.userFonts) as UserFont[],
    [prefs.userFonts],
  );
  const allWidthItems = WIDTH_PRESETS.flatMap((g) => g.items);

  const knownFontValues = useMemo(() => {
    const set = new Set<string>(FONT_FAMILY_PRESETS.map((f) => f.value));
    for (const f of userFonts) set.add(f.value);
    return set;
  }, [userFonts]);

  const userFontFamilySet = useMemo(
    () => new Set(userFonts.map((f) => f.family.toLowerCase())),
    [userFonts],
  );

  const filteredSystemFonts = useMemo(() => {
    if (!systemFonts) return [];
    const q = systemQuery.trim().toLowerCase();
    if (!q) return systemFonts;
    return systemFonts.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.family.toLowerCase().includes(q) ||
        (item.familyEn && item.familyEn.toLowerCase().includes(q)),
    );
  }, [systemFonts, systemQuery]);

  const updateTargetPrefs = (patch: Record<string, any>) =>
    saveKindPrefs(targetKind, patch).catch(report);

  const resetTargetPrefs = () => {
    const isNote = targetKind === "document";
    const defPatch = isNote
      ? { ...DEFAULT_NOTE_EDITOR_STYLE }
      : { ...DEFAULT_EDITOR_STYLE };
    saveKindPrefs(targetKind, defPatch)
      .then(() =>
        message(
          `'${targetKindInfo.label}' 조판을 ${isNote ? "메모장 기본값" : "원고 기본값"}으로 초기화했습니다.`,
        ),
      )
      .catch(report);
  };

  async function loadSystemFonts(refresh = false) {
    setLoadingSystemFonts(true);
    try {
      const list = await call<SystemFontOption[]>("systemFonts", { refresh });
      setSystemFonts(Array.isArray(list) ? list : []);
    } catch (e) {
      report(e);
    } finally {
      setLoadingSystemFonts(false);
    }
  }

  function toggleSystemPicker() {
    const nextOpen = !systemPickerOpen;
    setSystemPickerOpen(nextOpen);
    if (nextOpen && systemFonts === null && !loadingSystemFonts) {
      void loadSystemFonts(false);
    }
  }

  async function handleInstallFontFiles() {
    if (installingFont) return;
    setInstallingFont(true);
    try {
      const res = await call<{
        added: UserFont[];
        userFonts: UserFont[];
        preferences: Record<string, any>;
      } | null>("installFontFiles");
      if (!res) return;
      await syncUserFonts(res.userFonts);
      if (savePrefs) {
        await savePrefs({ userFonts: res.userFonts });
      }
      const firstAdded = res.added?.[0];
      if (firstAdded) {
        await saveKindPrefs(targetKind, { fontFamily: firstAdded.value });
        if (res.added.length > 1) {
          message(
            `'${firstAdded.label}' 외 ${res.added.length - 1}개 글꼴을 설치하고 '${targetKindInfo.label}'에 적용했습니다.`,
          );
        } else {
          message(
            `'${firstAdded.label}' 글꼴을 설치하고 '${targetKindInfo.label}'에 적용했습니다.`,
          );
        }
      }
    } catch (e) {
      report(e);
    } finally {
      setInstallingFont(false);
    }
  }

  async function handleSelectSystemFont(option: SystemFontOption) {
    try {
      const res = await call<{
        added: UserFont;
        userFonts: UserFont[];
        preferences: Record<string, any>;
      }>("addSystemFont", {
        label: option.label,
        family: option.family,
        familyEn: option.familyEn,
      });
      await syncUserFonts(res.userFonts);
      if (savePrefs) {
        await savePrefs({ userFonts: res.userFonts });
      }
      await saveKindPrefs(targetKind, { fontFamily: res.added.value });
      message(
        `'${res.added.label}' 글꼴을 등록하고 '${targetKindInfo.label}'에 적용했습니다.`,
      );
    } catch (e) {
      report(e);
    }
  }

  async function handleRemoveUserFont(font: UserFont) {
    try {
      const res = await call<{
        userFonts: UserFont[];
        preferences: Record<string, any>;
      }>("removeUserFont", { id: font.id });
      await syncUserFonts(res.userFonts);
      if (savePrefs && res.preferences) {
        await savePrefs(res.preferences);
      } else if (kindEditorStyle.fontFamily === font.value) {
        await saveKindPrefs(targetKind, { fontFamily: "" });
      }
      message(`'${font.label}' 글꼴을 삭제했습니다.`);
    } catch (e) {
      report(e);
    }
  }

  function renderPreset(preset: Preset) {
    const current = preset === currentPreset;
    const { editorMaxWidth, lineHeight } = preset.style;
    const summary = `폭 ${editorMaxWidth}px · 행간 ${lineHeight}`;
    return (
      <button
        key={preset.id}
        type="button"
        className="preset-card"
        aria-current={current || undefined}
        title={inPanel ? preset.description : undefined}
        onClick={() => {
          saveKindPrefs(targetKind, preset.style)
            .then(() => message(`'${targetKindInfo.label}'에 '${presetLabel(preset)}' 조판 프리셋을 적용했습니다.`))
            .catch(report);
        }}
      >
        <strong>
          {preset.name}
          {current && <Check size={15} aria-hidden="true" />}
        </strong>
        <small>{inPanel ? summary : preset.description}</small>
      </button>
    );
  }

  return (
    <>
      <div className="typesetting-kind-bar">
        {inPanel ? (
          <strong className="typesetting-kind-current">{targetKindInfo.label}</strong>
        ) : (
          <PillTabs<"episode" | "document">
            className="typesetting-kind-tabs"
            value={targetKind}
            label="조판 대상 문서 타입"
            items={TYPESETTING_KINDS.map((k) => {
              const KIcon = k.id === "episode" ? BookOpen : FileText;
              return {
                value: k.id,
                label: k.label,
                icon: <KIcon size={15} />,
              };
            })}
            onChange={(id) => setTypesettingKind(id)}
          />
        )}
        <div className="typesetting-kind-meta">
          <span>{targetKindInfo.description}</span>
          <div className="row gap">
            <button type="button" onClick={resetTargetPrefs}>
              {targetKind === "episode" ? "원고 기본값 초기화" : "메모장 기본값 초기화"}
            </button>
          </div>
        </div>
      </div>

      <div className={inPanel ? "preset-picker compact" : "preset-picker"}>
        <div className="preset-heading">
          <h3>조판 프리셋</h3>
          <span>현재 · {currentPreset ? presetLabel(currentPreset) : "직접 설정"}</span>
        </div>
        <PillTabs<PresetEnvironment>
          label="조판 프리셋 환경"
          value={environment}
          onChange={setEnvironment}
          items={environments.map((value) => ({
            value,
            label: value,
            icon: value === "모바일" ? <Smartphone size={15} /> : <Monitor size={15} />,
          }))}
        />
        <div className="preset-grid" role="tabpanel" aria-label={`${environment} 조판 프리셋`}>
          {PLATFORM_STYLE_PRESETS.filter((preset) => preset.environment === environment).map(renderPreset)}
        </div>
      </div>

      <div className="settings-subsection">
        <h3>{targetKindInfo.label} · 문단·본문 조판 세부 설정</h3>
        <p className="settings-description">
          글꼴, 자간, 단락 간격, 좌우 여백, 첫 줄 들여쓰기, 정렬, 구분선 모양을 조정합니다.
        </p>
        <div className="settings-grid">
          <label>
            본문 글꼴
            <select
              aria-label="본문 글꼴"
              value={kindEditorStyle.fontFamily}
              onChange={(e) =>
                updateTargetPrefs({ fontFamily: e.target.value })
              }
            >
              {FONT_FAMILY_PRESETS.map((f) => (
                <option key={f.id || "default"} value={f.value}>
                  {f.label}
                </option>
              ))}
              {userFonts.length > 0 && (
                <optgroup label="설치한 사용자 글꼴">
                  {userFonts.map((f) => (
                    <option key={f.id} value={f.value}>
                      {f.label}
                      {f.familyEn && f.familyEn.toLowerCase() !== f.label.toLowerCase()
                        ? ` (${f.familyEn})`
                        : ""}
                    </option>
                  ))}
                </optgroup>
              )}
              {kindEditorStyle.fontFamily &&
                !knownFontValues.has(kindEditorStyle.fontFamily) && (
                  <option value={kindEditorStyle.fontFamily}>
                    직접 지정 ({kindEditorStyle.fontFamily.split(",")[0].replace(/^["']|["']$/g, "")})
                  </option>
                )}
            </select>
          </label>
          <label>
            글자 크기 (px)
            <input
              type="number"
              min={12}
              max={36}
              step={1}
              aria-label="조판 글자 크기"
              value={kindEditorStyle.fontSize}
              onChange={(e) =>
                updateTargetPrefs({
                  fontSize: Math.min(36, Math.max(12, Number(e.target.value) || 18)),
                })
              }
            />
          </label>
          <label>
            글자 굵기
            <select
              aria-label="글자 굵기"
              value={kindEditorStyle.fontWeight}
              onChange={(e) =>
                updateTargetPrefs({ fontWeight: Number(e.target.value) })
              }
            >
              {[300, 400, 500, 600, 700].map((w) => (
                <option key={w} value={w}>
                  {w === 300 ? "300 (가는 글씨)" : w === 400 ? "400 (보통)" : w === 500 ? "500 (중간)" : w === 600 ? "600 (약간 굵게)" : "700 (굵게)"}
                </option>
              ))}
            </select>
          </label>
          <label>
            자간 (em)
            <input
              type="number"
              min={-0.1}
              max={0.25}
              step={0.01}
              aria-label="자간"
              value={kindEditorStyle.letterSpacing}
              onChange={(e) =>
                updateTargetPrefs({
                  letterSpacing: Number(e.target.value) || 0,
                })
              }
            />
          </label>
          <label>
            줄 간격 (행간)
            <input
              key={targetKind}
              type="text"
              inputMode="decimal"
              aria-label="조판 줄 간격"
              value={lineHeightDraft?.kind === targetKind ? lineHeightDraft.value : kindEditorStyle.lineHeight}
              onChange={(e) => {
                const value = e.target.value;
                // 빈칸이나 소수점까지 입력한 상태를 저장값으로 덮어쓰지 않는다.
                setLineHeightDraft({ kind: targetKind, value });
                const lineHeight = Number(value.replace(",", "."));
                if (/^\d+(?:[.,]\d+)?$/.test(value) && lineHeight >= 1 && lineHeight <= 2.5 && lineHeight !== kindEditorStyle.lineHeight)
                  updateTargetPrefs({ lineHeight });
              }}
              onBlur={(e) => {
                const value = e.currentTarget.value.trim().replace(",", ".");
                const number = Number(value);
                if (value && Number.isFinite(number)) {
                  const lineHeight = Math.round(Math.min(2.5, Math.max(1, number)) * 100) / 100;
                  if (lineHeight !== kindEditorStyle.lineHeight) updateTargetPrefs({ lineHeight });
                }
                setLineHeightDraft(null);
              }}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur(); }}
            />
          </label>
          <label>
            단락 간격 (em)
            <input
              type="number"
              min={0}
              max={3.5}
              step={0.05}
              aria-label="단락 간격"
              value={kindEditorStyle.blockGap}
              onChange={(e) =>
                updateTargetPrefs({
                  blockGap: Math.max(0, Number(e.target.value) || 0),
                })
              }
            />
          </label>
          <label>
            첫 줄 들여쓰기 (em)
            <select
              aria-label="첫 줄 들여쓰기"
              value={kindEditorStyle.indent}
              onChange={(e) =>
                updateTargetPrefs({ indent: Number(e.target.value) })
              }
            >
              <option value={0}>없음 (0em)</option>
              <option value={0.5}>반 칸 (0.5em)</option>
              <option value={1}>한 칸 (1em · 종이책/노벨피아)</option>
              <option value={1.5}>한 칸 반 (1.5em)</option>
              <option value={2}>두 칸 (2em)</option>
            </select>
          </label>
          <label>
            문단 정렬
            <select
              aria-label="문단 정렬"
              value={kindEditorStyle.textAlign}
              onChange={(e) =>
                updateTargetPrefs({ textAlign: e.target.value })
              }
            >
              <option value="left">왼쪽 정렬</option>
              <option value="justify">양쪽 정렬 (종이책 조판)</option>
              <option value="center">가운데 정렬</option>
              <option value="right">오른쪽 정렬</option>
            </select>
          </label>
          <PaddingControl
            key={`${targetKind}-${pagePadding}`}
            kind={targetKind}
            page={pagePadding}
            value={pagePadding ? kindEditorStyle.pagePaddingMm : kindEditorStyle.editorPaddingPx}
            onSave={(value) => updateTargetPrefs(pagePadding ? { pagePaddingMm: value } : { editorPaddingX: value / 4 })}
          />
          <label>
            구분선 모양
            <select
              aria-label="구분선 모양"
              value={kindEditorStyle.dividerStyle}
              onChange={(e) =>
                updateTargetPrefs({ dividerStyle: e.target.value })
              }
            >
              {DIVIDER_STYLES.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label} — {d.description}
                </option>
              ))}
            </select>
          </label>
          <label>
            구분선 두께 (px)
            <input
              type="number"
              min={0.5}
              max={6}
              step={0.5}
              aria-label="구분선 두께"
              value={kindEditorStyle.dividerThickness}
              onChange={(e) => updateTargetPrefs({ dividerThickness: Number(e.target.value) || 2 })}
            />
          </label>
          <label>
            장면 구분 문자
            <input
              key={`${targetKind}-${kindEditorStyle.dividerText}`}
              type="text"
              aria-label="장면 구분 문자"
              maxLength={100}
              placeholder="***"
              defaultValue={kindEditorStyle.dividerText}
              onBlur={(e) => {
                const dividerText = e.currentTarget.value.trim() || "***";
                e.currentTarget.value = dividerText;
                updateTargetPrefs({ dividerText });
              }}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur(); }}
            />
            <small>본문 복사에 사용합니다. 모양을 ‘직접 입력’으로 선택하면 원고에도 표시합니다.</small>
          </label>
          <label>
            구분선 상하 여백 (em)
            <input
              type="number"
              min={0.25}
              max={5}
              step={0.25}
              aria-label="구분선 상하 여백"
              value={kindEditorStyle.dividerPaddingY}
              onChange={(e) =>
                updateTargetPrefs({
                  dividerPaddingY: Math.max(0.25, Number(e.target.value) || 1.5),
                })
              }
            />
          </label>
        </div>

        <div className="user-fonts-panel" aria-label="사용자 글꼴 관리">
          <div className="user-fonts-header">
            <div className="user-fonts-title">
              <strong>사용자 글꼴 설치</strong>
              {!inPanel && (
                <span>
                  글꼴 파일(.ttf, .otf, .woff, .woff2)을 추가하거나 PC에 설치된 글꼴을 골라 모든 서재에서 사용합니다.
                </span>
              )}
            </div>
            <div className="user-fonts-actions">
              <button
                type="button"
                disabled={installingFont}
                onClick={() => void handleInstallFontFiles()}
              >
                <FolderPlus size={14} />
                <span>{installingFont ? "추가 중…" : "글꼴 파일 추가"}</span>
              </button>
              <button
                type="button"
                className={systemPickerOpen ? "active" : ""}
                aria-expanded={systemPickerOpen}
                onClick={toggleSystemPicker}
              >
                <Monitor size={14} />
                <span>PC 글꼴 선택</span>
              </button>
            </div>
          </div>

          {systemPickerOpen && (
            <div className="system-font-picker" role="region" aria-label="PC 설치 글꼴 선택">
              <div className="system-font-toolbar">
                <div className="system-font-search">
                  <Search size={14} />
                  <input
                    type="search"
                    aria-label="PC 글꼴 검색"
                    placeholder="PC 글꼴 이름 검색 (예: 나눔, 마루, 바탕, Gothic…)"
                    value={systemQuery}
                    onChange={(e) => setSystemQuery(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  title="PC 글꼴 목록 새로고침"
                  aria-label="PC 글꼴 목록 새로고침"
                  disabled={loadingSystemFonts}
                  onClick={() => void loadSystemFonts(true)}
                >
                  <RefreshCw size={13} className={loadingSystemFonts ? "spin" : ""} />
                </button>
                <button
                  type="button"
                  title="PC 글꼴 선택 닫기"
                  aria-label="PC 글꼴 선택 닫기"
                  onClick={() => setSystemPickerOpen(false)}
                >
                  <X size={14} />
                </button>
              </div>
              <div className="system-font-list" role="listbox" aria-label="PC 글꼴 목록">
                {loadingSystemFonts ? (
                  <p className="system-font-empty">PC에 설치된 글꼴을 불러오고 있습니다…</p>
                ) : filteredSystemFonts.length === 0 ? (
                  <p className="system-font-empty">
                    {systemQuery.trim()
                      ? "검색어와 일치하는 PC 글꼴이 없습니다."
                      : "불러올 수 있는 PC 글꼴이 없습니다."}
                  </p>
                ) : (
                  filteredSystemFonts.map((item) => {
                    const registered = userFontFamilySet.has(item.family.toLowerCase());
                    const selected = kindEditorStyle.fontFamily === item.value;
                    return (
                      <button
                        key={item.family}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        className={`system-font-option${selected ? " selected" : ""}`}
                        onClick={() => void handleSelectSystemFont(item)}
                      >
                        <div className="system-font-meta">
                          <strong>{item.label}</strong>
                          {item.familyEn &&
                            item.familyEn.toLowerCase() !== item.label.toLowerCase() && (
                              <small>{item.familyEn}</small>
                            )}
                          <span className={`user-font-badge${registered ? " registered" : ""}`}>
                            {selected ? "사용 중" : registered ? "등록됨" : "추가"}
                          </span>
                        </div>
                        <span
                          className="system-font-preview"
                          style={{ fontFamily: item.value }}
                        >
                          다람쥐 헌 쳇바퀴에 타고파 Aa 123
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {userFonts.length > 0 && (
            <div className="user-font-list" role="list" aria-label="설치한 사용자 글꼴">
              {userFonts.map((f) => {
                const selected = kindEditorStyle.fontFamily === f.value;
                const fileCount = f.source === "file" ? f.files?.length || 1 : 0;
                return (
                  <div
                    key={f.id}
                    role="listitem"
                    className={`user-font-item${selected ? " active" : ""}`}
                  >
                    <button
                      type="button"
                      className="user-font-select"
                      onClick={() => {
                        updateTargetPrefs({ fontFamily: f.value });
                        message(
                          `'${targetKindInfo.label}' 본문 글꼴을 '${f.label}'(으)로 변경했습니다.`,
                        );
                      }}
                    >
                      <div className="user-font-head">
                        <strong>{f.label}</strong>
                        {f.familyEn &&
                          f.familyEn.toLowerCase() !== f.label.toLowerCase() && (
                            <small>{f.familyEn}</small>
                          )}
                        <span className="user-font-badge">
                          {f.source === "file"
                            ? fileCount > 1
                              ? `파일 ${fileCount}개`
                              : "파일"
                            : "PC 글꼴"}
                        </span>
                        {selected && (
                          <span className="user-font-badge active">
                            <Check size={11} /> 사용 중
                          </span>
                        )}
                      </div>
                      <span
                        className="user-font-preview"
                        style={{ fontFamily: f.value }}
                      >
                        그날 밤, 별빛이 원고지 위로 조용히 내려앉았다. Aa 123
                      </span>
                    </button>
                    <button
                      type="button"
                      className="user-font-delete"
                      aria-label={`${f.label} 글꼴 삭제`}
                      title="글꼴 삭제"
                      onClick={() => void handleRemoveUserFont(f)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="settings-toggles" style={{ marginTop: 16 }}>
          <SettingsToggle
            label="강제 줄바꿈(Shift+Enter) 뒤 들여쓰기"
            description="단락 안에서 강제로 줄을 바꾼 다음 줄에도 첫 줄 들여쓰기 폭을 똑같이 적용합니다."
            checked={kindEditorStyle.hardBreakIndent}
            onChange={(checked) =>
              updateTargetPrefs({ hardBreakIndent: checked })
            }
          />
          <SettingsToggle
            label="동양식 세리프 문장 부호"
            description="본문이 고딕 글꼴이어도 곡선 따옴표(“ ” ‘ ’), 낫표(「 」 『 』), 말줄임표(…)를 명조 글리프로 조판합니다."
            checked={kindEditorStyle.serifSymbols}
            onChange={(checked) =>
              updateTargetPrefs({ serifSymbols: checked })
            }
          />
        </div>
      </div>

      <div className="settings-subsection">
        <h3>{targetKindInfo.label} · 원고지 폭 · 용지 · 쪽 보기</h3>
        <p className="settings-description">
          원고 영역의 최대 폭을 종이 규격·모바일·태블릿 단말기에 맞추거나 A4 쪽 보기로 전환합니다.
        </p>
        <div className="settings-grid">
          <label>
            단말기 / 용지 폭 프리셋
            <select
              aria-label="단말기 및 용지 폭 프리셋"
              value={
                allWidthItems.some((w) => w.width === kindEditorStyle.editorMaxWidth)
                  ? String(kindEditorStyle.editorMaxWidth)
                  : "custom"
              }
              onChange={(e) => {
                if (e.target.value !== "custom") {
                  updateTargetPrefs({ editorMaxWidth: Number(e.target.value) });
                }
              }}
            >
              <option value="custom">직접 지정 ({kindEditorStyle.editorMaxWidth}px)</option>
              {WIDTH_PRESETS.map((group) => (
                <optgroup key={group.group} label={group.group}>
                  {group.items.map((w) => (
                    <option key={w.id} value={w.width}>
                      {w.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <label>
            원고 최대 너비 (px)
            <input
              type="number"
              min={350}
              max={3000}
              step={10}
              aria-label="원고 최대 너비"
              value={kindEditorStyle.editorMaxWidth}
              onChange={(e) =>
                updateTargetPrefs({
                  editorMaxWidth: Math.min(3000, Math.max(350, Number(e.target.value) || 760)),
                })
              }
            />
          </label>
          <label>
            원고지 배경색 / 글자색
            <div className="color-pair-row">
              <input
                type="color"
                aria-label="원고지 배경색"
                title="원고지 배경색"
                value={kindEditorStyle.textareaBgColor || "#ffffff"}
                onChange={(e) =>
                  updateTargetPrefs({ textareaBgColor: e.target.value })
                }
              />
              <input
                type="color"
                aria-label="본문 글자색"
                title="본문 글자색"
                value={kindEditorStyle.editorTextColor || "#222222"}
                onChange={(e) =>
                  updateTargetPrefs({ editorTextColor: e.target.value })
                }
              />
              {(kindEditorStyle.textareaBgColor || kindEditorStyle.editorTextColor) && (
                <button
                  type="button"
                  onClick={() =>
                    updateTargetPrefs({ textareaBgColor: "", editorTextColor: "" })
                  }
                >
                  초기화
                </button>
              )}
            </div>
          </label>
        </div>
        <div className="settings-toggles" style={{ marginTop: 16 }}>
          <SettingsToggle
            label="A4 인쇄 규격 쪽 보기 (210mm × 297mm)"
            description="PC에서 A4 용지와 페이지 구분선을 표시합니다. 상하 여백은 20mm이며 좌우 여백은 문단·본문 조판에서 따로 조절합니다."
            checked={kindEditorStyle.pageViewEnabled}
            onChange={(checked) =>
              updateTargetPrefs({ pageViewEnabled: checked })
            }
          />
        </div>
      </div>
    </>
  );
}

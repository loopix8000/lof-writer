import {
  Bold,
  Copy,
  CornerDownLeft,
  FileText,
  Heading2,
  History,
  ImagePlus,
  Italic,
  ListTodo,
  MessageSquareCode,
  Minus,
  MoreVertical,
  Redo2,
  Replace,
  Save,
  Search,
  ArrowRightLeft,
  StickyNote,
  Strikethrough,
  Table2,
  Undo2,
} from "lucide-react";
import { useRef, type ReactNode } from "react";
import { WRITER_GLASS, useLiquidGlass } from "../liquid-glass";
import { useEpisodeEditorShown } from "../episode-editor/preference";

// 더보기 메뉴는 블러 없이 굴절만 건다.
const MENU_GLASS = { ...WRITER_GLASS, blur: 0 };

const historyTools = [
  { action: "undo", label: "실행 취소", icon: Undo2 },
  { action: "redo", label: "되돌리기", icon: Redo2 },
] as const;

const formatTools = [
  { action: "bold", label: "굵게", icon: Bold },
  { action: "italic", label: "기울임", icon: Italic },
  { action: "strike", label: "취소선", icon: Strikethrough },
  { action: "heading", label: "소제목", icon: Heading2 },
  { action: "divider", label: "장면 구분선", icon: Minus },
  { action: "taskList", label: "체크리스트", icon: ListTodo },
  { action: "image", label: "이미지 삽입", icon: ImagePlus },
  { action: "comment", label: "주석 추가", icon: MessageSquareCode },
] as const;

function editorAction(action: string) {
  window.dispatchEvent(new CustomEvent("lof:editor-action", { detail: action }));
}

export default function MobileEditorToolbar({
  disabled = false,
  taskList = true,
  saveDisabled = false,
  canUndo = false,
  canRedo = false,
  moreOpen,
  onToggleMore,
  onHistory,
  onSave,
  onCopy,
  onAddPlot,
  onAddMemo,
}: {
  disabled?: boolean;
  /** 체크리스트 버튼을 보일지. 회차 원고는 체크리스트를 쓰지 않는다. */
  taskList?: boolean;
  saveDisabled?: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  moreOpen: boolean;
  onToggleMore: () => void;
  onHistory?: () => void;
  onSave?: () => void;
  onCopy?: () => void;
  onAddPlot?: () => void;
  onAddMemo?: () => void;
}) {
  const pillRef = useRef<HTMLDivElement>(null);
  useLiquidGlass(pillRef);
  // 회차 원고와 새 집필 편집기는 체크리스트를 쓰지 않는다. 메모·플롯(서식 편집기)에서는 그대로 보인다.
  const episodeEditor = useEpisodeEditorShown();
  const tools = episodeEditor || !taskList ? formatTools.filter(({ action }) => action !== "taskList") : formatTools;
  const quickActions = [
    ...(onHistory ? [{ key: "history", label: "이력", icon: History, onClick: onHistory, lockable: false }] : []),
    ...(onSave ? [{ key: "save", label: "저장", icon: Save, onClick: onSave, lockable: true }] : []),
    ...(onCopy ? [{ key: "copy", label: "복사", icon: Copy, onClick: onCopy, lockable: false }] : []),
    ...(onAddPlot ? [{ key: "plot", label: "플롯", icon: FileText, onClick: onAddPlot, lockable: false }] : []),
    ...(onAddMemo ? [{ key: "memo", label: "메모", icon: StickyNote, onClick: onAddMemo, lockable: false }] : []),
  ];

  return (
    <div className="m-floating-pill-wrap">
      <div ref={pillRef} className="m-floating-pill-bar" role="toolbar" aria-label="모바일 집필 툴바">
        <div className="m-pill-scroll-track">
          {historyTools.map(({ action, label, icon: Icon }) => (
            <button
              key={action}
              type="button"
              className="m-pill-tool-btn"
              aria-label={label}
              title={label}
              disabled={disabled || !(action === "undo" ? canUndo : canRedo)}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => editorAction(action)}
            >
              <Icon size={18} strokeWidth={2} />
            </button>
          ))}
          {quickActions.length > 0 && (
            <>
              <span className="m-pill-sub-divider" aria-hidden="true" />
              {quickActions.map(({ key, label, icon: Icon, onClick, lockable }) => (
                <button
                  key={key}
                  type="button"
                  className="m-pill-tool-btn"
                  aria-label={label}
                  title={label}
                  disabled={(lockable && disabled) || (key === "save" && saveDisabled)}
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={onClick}
                >
                  <Icon size={18} strokeWidth={2} />
                </button>
              ))}
            </>
          )}
          <span className="m-pill-sub-divider" aria-hidden="true" />
          {tools.map(({ action, label, icon: Icon }) => (
            <button
              key={action}
              type="button"
              className="m-pill-tool-btn"
              aria-label={label}
              title={label}
              disabled={disabled}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => editorAction(action)}
            >
              <Icon size={18} strokeWidth={2} />
            </button>
          ))}
        </div>
        <span className="m-pill-divider" aria-hidden="true" />
        <button
          type="button"
          className={`m-pill-more-btn ${moreOpen ? "active" : ""}`}
          aria-label="더보기 팝업 메뉴"
          aria-expanded={moreOpen}
          onPointerDown={(event) => event.preventDefault()}
          onClick={onToggleMore}
        >
          <MoreVertical size={19} strokeWidth={2} />
        </button>
      </div>
    </div>
  );
}

/** 하단 툴바의 더보기(⋮) 팝업. 툴바와 같은 굴절을 걸어 한 벌처럼 보이게 한다. */
export function MobileMoreMenu({ label, children }: { label: string; children: ReactNode }) {
  const menuRef = useRef<HTMLDivElement>(null);
  useLiquidGlass(menuRef, true, MENU_GLASS);
  return (
    <div
      ref={menuRef}
      className="m-floating-popup-menu"
      role="menu"
      aria-label={label}
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  );
}

export function MobileEditorMenuActions({
  disabled = false,
  tables,
  manualLineBreak,
  onReplaceSymbols,
  onClose,
}: {
  disabled?: boolean;
  tables: boolean;
  manualLineBreak: boolean;
  onReplaceSymbols: () => void;
  onClose: () => void;
}) {
  return (
    <div className="m-floating-popup-section">
      <button
        type="button"
        className="m-floating-popup-item"
        role="menuitem"
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => {
          onClose();
          window.dispatchEvent(new CustomEvent("lof:editor-find", { detail: { replace: false } }));
        }}
      >
        <Search size={16} />
        <span>찾기</span>
      </button>
      <button
        type="button"
        className="m-floating-popup-item"
        role="menuitem"
        disabled={disabled}
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => {
          onClose();
          window.dispatchEvent(new CustomEvent("lof:editor-find", { detail: { replace: true } }));
        }}
      >
        <Replace size={16} />
        <span>바꾸기</span>
      </button>
      <button
        type="button"
        className="m-floating-popup-item"
        role="menuitem"
        disabled={disabled}
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => {
          onClose();
          onReplaceSymbols();
        }}
      >
        <ArrowRightLeft size={16} />
        <span>기호 일괄 대치</span>
      </button>
      {tables && (
        <button
          type="button"
          className="m-floating-popup-item"
          role="menuitem"
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            onClose();
            editorAction("table");
          }}
        >
          <Table2 size={16} />
          <span>표 삽입</span>
        </button>
      )}
      <button
        type="button"
        className="m-floating-popup-item"
        role="menuitem"
        disabled={disabled}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => editorAction("toggleLineBreak")}
      >
        <CornerDownLeft size={16} />
        <span>줄바꿈 관리</span>
        <small className="m-floating-popup-badge accent">
          {manualLineBreak ? "수동 줄바꿈" : "자동 줄바꿈"}
        </small>
      </button>
    </div>
  );
}

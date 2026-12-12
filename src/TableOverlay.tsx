import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowLeftToLine,
  ArrowRight,
  ArrowRightToLine,
  ArrowUp,
  ArrowUpToLine,
  Copy,
  Eraser,
  GripHorizontal,
  GripVertical,
  Plus,
  Trash2,
} from "lucide-react";

export type TableAxis = "row" | "col";
export type TableAction = "before" | "after" | "previous" | "next" | "duplicate" | "clear" | "remove" | "deleteTable" | "append";
export type TableSelection = {
  rowIndex: number;
  colIndex: number;
  rowCount: number;
  colCount: number;
};
export type LayoutMetrics = {
  tableTop: number;
  tableLeft: number;
  tableWidth: number;
  tableHeight: number;
  cellTop: number;
  cellLeft: number;
  cellWidth: number;
  cellHeight: number;
};


type Props = {
  containerEl: HTMLElement;
  info: TableSelection;
  metrics: LayoutMetrics;
  cellsForAxis: (axis: TableAxis) => HTMLElement[];
  onAction: (axis: TableAxis, action: TableAction) => void;
};

export default function TableOverlay({ containerEl, info, metrics, cellsForAxis, onAction }: Props) {
  const { rowIndex, colIndex, rowCount, colCount } = info;
  const [openMenu, setOpenMenu] = useState<"row" | "col" | null>(null);
  const [menuPos, setMenuPos] = useState<{ left: number; top: number }>({ left: 12, top: 12 });
  const rowBtnRef = useRef<HTMLButtonElement>(null);
  const colBtnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!openMenu) return;
    const highlighted = cellsForAxis(openMenu);
    for (const cell of highlighted) cell.setAttribute("data-table-highlight", openMenu);
    return () => {
      for (const cell of highlighted) cell.removeAttribute("data-table-highlight");
    };
  }, [openMenu, cellsForAxis]);

  // 팝오버 메뉴 좌표 계산 및 바깥 클릭/Escape 닫기
  useLayoutEffect(() => {
    if (!openMenu) return;
    const updateMenuPos = () => {
      const anchor = openMenu === "row" ? rowBtnRef.current : colBtnRef.current;
      const menu = menuRef.current;
      if (!anchor || !menu) return;
      const aRect = anchor.getBoundingClientRect();
      const mRect = menu.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;

      let left = openMenu === "row" ? aRect.right + 6 : aRect.left + aRect.width / 2 - mRect.width / 2;
      let top = openMenu === "row" ? aRect.top : aRect.bottom + 6;

      if (openMenu === "row" && left + mRect.width > vw - 8) {
        left = aRect.left - mRect.width - 6;
      }
      if (top + mRect.height > vh - 8 && aRect.top - mRect.height - 6 >= 8) {
        top = openMenu === "row" ? vh - mRect.height - 8 : aRect.top - mRect.height - 6;
      }
      left = Math.max(8, Math.min(left, vw - mRect.width - 8));
      top = Math.max(8, Math.min(top, vh - mRect.height - 8));
      setMenuPos({ left, top });
    };
    updateMenuPos();
    window.addEventListener("resize", updateMenuPos);
    window.addEventListener("scroll", updateMenuPos, true);
    return () => {
      window.removeEventListener("resize", updateMenuPos);
      window.removeEventListener("scroll", updateMenuPos, true);
    };
  }, [openMenu, metrics]);

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e: Event) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (
        menuRef.current?.contains(target) ||
        rowBtnRef.current?.contains(target) ||
        colBtnRef.current?.contains(target)
      ) {
        return;
      }
      setOpenMenu(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpenMenu(null);
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [openMenu]);

  const row = openMenu === "row";
  const index = row ? rowIndex : colIndex;
  const count = row ? rowCount : colCount;
  const item = (action: TableAction, label: string, Icon: typeof Copy, disabled = false) => (
    <button
      type="button"
      role="menuitem"
      className={`notion-table-menu-item${action === "remove" || action === "deleteTable" ? " danger" : ""}`}
      disabled={disabled}
      onClick={() => {
        setOpenMenu(null);
        if (openMenu) onAction(openMenu, action);
      }}
    >
      <Icon size={15} />
      <span>{label}</span>
    </button>
  );

  const colCenterLeft = Math.max(
    metrics.tableLeft + 14,
    Math.min(metrics.cellLeft + metrics.cellWidth / 2, metrics.tableLeft + metrics.tableWidth - 14),
  );
  const rowCenterTop = Math.max(
    metrics.tableTop + 14,
    Math.min(metrics.cellTop + metrics.cellHeight / 2, metrics.tableTop + metrics.tableHeight - 14),
  );

  return createPortal(
    <div className="notion-table-controls" aria-label="표 편집 컨트롤">
      {/* 상단 열 핸들 (⋯) */}
      <button
        ref={colBtnRef}
        type="button"
        className={`notion-table-handle col${openMenu === "col" ? " active" : ""}`}
        style={{
          top: metrics.tableTop,
          left: colCenterLeft,
        }}
        aria-label={`${colIndex + 1}열 옵션 메뉴`}
        aria-expanded={openMenu === "col"}
        title="열 옵션 (클릭하여 열 추가·이동·삭제)"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpenMenu((prev) => (prev === "col" ? null : "col"))}
      >
        <GripHorizontal size={13} />
      </button>

      {/* 좌측 행 핸들 (⋮⋮) */}
      <button
        ref={rowBtnRef}
        type="button"
        className={`notion-table-handle row${openMenu === "row" ? " active" : ""}`}
        style={{
          top: rowCenterTop,
          left: metrics.tableLeft,
        }}
        aria-label={`${rowIndex + 1}행 옵션 메뉴`}
        aria-expanded={openMenu === "row"}
        title="행 옵션 (클릭하여 행 추가·이동·삭제)"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpenMenu((prev) => (prev === "row" ? null : "row"))}
      >
        <GripVertical size={13} />
      </button>

      {/* 하단 새 행 추가 바 (+) */}
      <button
        type="button"
        className="notion-table-add-bar row"
        style={{
          top: metrics.tableTop + metrics.tableHeight + 2,
          left: metrics.tableLeft,
          width: metrics.tableWidth,
        }}
        aria-label="아래에 새 행 추가"
        title="아래에 새 행 추가"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onAction("row", "append")}
      >
        <Plus size={13} />
      </button>

      {/* 우측 새 열 추가 바 (+) */}
      <button
        type="button"
        className="notion-table-add-bar col"
        style={{
          top: metrics.tableTop,
          left: metrics.tableLeft + metrics.tableWidth + 2,
          height: metrics.tableHeight,
        }}
        aria-label="오른쪽에 새 열 추가"
        title="오른쪽에 새 열 추가"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onAction("col", "append")}
      >
        <Plus size={13} />
      </button>

      {/* 행 / 열 팝오버 메뉴 */}
      {openMenu &&
        createPortal(
          <div
            ref={menuRef}
            className="notion-table-menu"
            role="menu"
            aria-label={openMenu === "row" ? "행 편집 메뉴" : "열 편집 메뉴"}
            style={menuPos}
            onMouseDown={(e) => e.preventDefault()}
          >
            <div className="notion-table-menu-header">
              {openMenu === "row"
                ? `${rowIndex + 1}행 ${rowIndex === 0 ? "(머리글)" : ""}`
                : `${colIndex + 1}열`}
            </div>
            {item("before", row ? "위에 행 삽입" : "왼쪽에 열 삽입", row ? ArrowUpToLine : ArrowLeftToLine)}
            {item("after", row ? "아래에 행 삽입" : "오른쪽에 열 삽입", row ? ArrowDownToLine : ArrowRightToLine)}
            <div className="notion-table-menu-divider" />
            {item("previous", row ? "위로 이동" : "왼쪽으로 이동", row ? ArrowUp : ArrowLeft, index === 0)}
            {item("next", row ? "아래로 이동" : "오른쪽으로 이동", row ? ArrowDown : ArrowRight, index === count - 1)}
            {item("duplicate", row ? "행 복제" : "열 복제", Copy)}
            {item("clear", "내용 비우기", Eraser)}
            <div className="notion-table-menu-divider" />
            {item("remove", row ? "행 삭제" : "열 삭제", Trash2)}
            {item("deleteTable", "표 전체 삭제", Trash2)}
          </div>,
          document.querySelector(".app") ?? document.body,
        )}
    </div>,
    containerEl,
  );
}

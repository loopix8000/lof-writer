import { useRef, useState } from "react";
import type { EditorView } from "@codemirror/view";
import TableOverlay, { type LayoutMetrics, type TableAxis } from "../TableOverlay";
import { activeTable, editTable, type ActiveTable } from "./tables";

type Placement = { view: EditorView; info: ActiveTable; metrics: LayoutMetrics; container: HTMLElement };

function rowSelector(info: ActiveTable) {
  return `.ep-row[data-table-start="${info.first}"]`;
}

// 편집기 안에서 실제로 그린 셀을 기준으로 한다. 화면 밖의 행은 CodeMirror가 이미 측정한 높이를 쓴다.
function measure(view: EditorView): Placement | null {
  const info = activeTable(view.state);
  const container = view.dom.closest<HTMLElement>(".episode-editor");
  if (!info || !container || view.state.readOnly || !view.inView) return null;
  const rows = view.contentDOM.querySelectorAll<HTMLElement>(rowSelector(info));
  if (!rows.length) return null;
  const origin = container.getBoundingClientRect();
  const rect = (index: number) => view.contentDOM.querySelector<HTMLElement>(
    rowSelector(info) + `[data-table-row="${index}"] .ep-cell`,
  )?.getBoundingClientRect();
  const row = rows[0].getBoundingClientRect();
  const column = rows[0].querySelector<HTMLElement>(`[data-table-col="${info.colIndex}"]`)?.getBoundingClientRect();
  if (!column) return null;
  const block = (number: number) => view.lineBlockAt(view.state.doc.line(number).from);
  const top = rect(0)?.top ?? view.documentTop + block(info.first).top;
  const bottom = rect(info.rowCount - 1)?.bottom ?? view.documentTop + block(info.last).bottom;
  const current = rect(info.rowIndex);
  return { view, info, container, metrics: {
    tableTop: top - origin.top, tableLeft: row.left - origin.left,
    tableWidth: row.width, tableHeight: bottom - top,
    cellLeft: column.left - origin.left, cellWidth: column.width,
    cellTop: (current?.top ?? (Number(rows[0].dataset.tableRow) > info.rowIndex ? top : bottom)) - origin.top,
    cellHeight: current?.height ?? 0,
  } };
}

export function useTableTools(enabled: boolean) {
  const [placement, setPlacement] = useState<Placement | null>(null);
  const measureKey = useRef({});
  const last = useRef<{ view: EditorView; key: string } | null>(null);
  const report = (view: EditorView) => {
    const write = (next: Placement | null) => {
      if (!view.dom.parentElement) return;
      const key = next ? JSON.stringify([next.info, next.metrics]) : "";
      if (next ? last.current?.view === view && key === last.current.key : !last.current) return;
      last.current = next ? { view, key } : null;
      setPlacement(next);
    };
    if (view.state.readOnly || !activeTable(view.state)) {
      write(null);
      return;
    }
    view.requestMeasure({ key: measureKey.current, read: measure, write });
  };
  if (!enabled || !placement) return { report, controls: null };
  const { view, info, metrics, container } = placement;
  const cellsForAxis = (axis: TableAxis) => {
    const selector = axis === "row"
      ? `[data-table-row="${info.rowIndex}"] .ep-cell`
      : ` [data-table-col="${info.colIndex}"]`;
    return Array.from(view.contentDOM.querySelectorAll<HTMLElement>(rowSelector(info) + selector));
  };
  const controls = (
    <TableOverlay key={`${info.first}:${info.rowIndex}:${info.colIndex}`} containerEl={container}
      info={info} metrics={metrics} cellsForAxis={cellsForAxis}
      onAction={(axis, action) => { if (view.dom.parentElement) editTable(view, axis, action); }} />
  );
  return { report, controls };
}

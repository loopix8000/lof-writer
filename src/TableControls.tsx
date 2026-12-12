import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { type Editor, useEditorState } from "@tiptap/react";
import { type Node as PMNode } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";
import TableOverlay, { type LayoutMetrics, type TableAxis, type TableAction } from "./TableOverlay";

type ActiveTableInfo = {
  tablePos: number;
  tableNode: PMNode;
  rowIndex: number;
  colIndex: number;
  rowCount: number;
  colCount: number;
};

function getActiveTableInfo(editor: Editor): ActiveTableInfo | null {
  if (!editor.isEditable || !editor.isActive("table")) return null;
  const { $from } = editor.state.selection;
  for (let d = $from.depth; d >= 2; d--) {
    const node = $from.node(d);
    if (node.type.name === "tableCell" || node.type.name === "tableHeader") {
      const rowNode = $from.node(d - 1);
      const tableNode = $from.node(d - 2);
      if (rowNode.type.name === "tableRow" && tableNode.type.name === "table") {
        return {
          tablePos: $from.before(d - 2),
          tableNode,
          rowIndex: $from.index(d - 2),
          colIndex: $from.index(d - 1),
          rowCount: tableNode.childCount,
          colCount: rowNode.childCount,
        };
      }
    }
  }
  return null;
}

function resolveCellPos(tableNode: PMNode, tablePos: number, targetRow: number, targetCol: number): number {
  let pos = tablePos + 1;
  const rClamp = Math.max(0, Math.min(targetRow, tableNode.childCount - 1));
  for (let r = 0; r < rClamp; r++) {
    pos += tableNode.child(r).nodeSize;
  }
  const rowNode = tableNode.child(rClamp);
  pos += 1;
  const cClamp = Math.max(0, Math.min(targetCol, rowNode.childCount - 1));
  for (let c = 0; c < cClamp; c++) {
    pos += rowNode.child(c).nodeSize;
  }
  return pos + 1;
}

function dispatchTableReplacement(
  editor: Editor,
  tablePos: number,
  oldTableNode: PMNode,
  newTableNode: PMNode,
  targetRow: number,
  targetCol: number,
) {
  const { state, view } = editor;
  const tr = state.tr.replaceWith(tablePos, tablePos + oldTableNode.nodeSize, newTableNode);
  const cellInsidePos = resolveCellPos(newTableNode, tablePos, targetRow, targetCol);
  tr.setSelection(TextSelection.near(tr.doc.resolve(cellInsidePos)));
  view.dispatch(tr.scrollIntoView());
  view.focus();
}

export default function TableControls({
  editor,
  active,
}: {
  editor: Editor;
  active: boolean;
}) {
  const [metrics, setMetrics] = useState<LayoutMetrics | null>(null);
  const selectionKey = useEditorState({
    editor,
    selector: ({ editor: ed }) => {
      if (!active || !ed.isEditable || !ed.isActive("table")) return "";
      const info = getActiveTableInfo(ed);
      if (!info) return "";
      return `${info.tablePos}:${info.rowIndex}:${info.colIndex}:${info.rowCount}:${info.colCount}:${ed.state.doc.content.size}`;
    },
  });

  const info = selectionKey ? getActiveTableInfo(editor) : null;

  const updateMetrics = useCallback(() => {
    if (!active || !editor.isEditable || !editor.isActive("table")) {
      setMetrics(null);
      return;
    }
    const { $from } = editor.state.selection;
    const domAt = editor.view.domAtPos($from.pos);
    const baseEl = domAt.node instanceof Element ? domAt.node : domAt.node.parentElement;
    const cellEl = baseEl?.closest<HTMLTableCellElement>("td, th");
    const tableEl = cellEl?.closest<HTMLTableElement>("table");
    const containerEl = editor.view.dom.parentElement;
    if (!cellEl || !tableEl || !containerEl) {
      setMetrics(null);
      return;
    }
    const containerRect = containerEl.getBoundingClientRect();
    const tableRect = tableEl.getBoundingClientRect();
    const cellRect = cellEl.getBoundingClientRect();
    setMetrics({
      tableTop: tableRect.top - containerRect.top,
      tableLeft: tableRect.left - containerRect.left,
      tableWidth: tableRect.width,
      tableHeight: tableRect.height,
      cellTop: cellRect.top - containerRect.top,
      cellLeft: cellRect.left - containerRect.left,
      cellWidth: cellRect.width,
      cellHeight: cellRect.height,
    });
  }, [active, editor]);

  // 셀 위치가 바뀌면 열려 있던 행/열 메뉴를 닫고 좌표를 갱신한다.
  useLayoutEffect(() => {
    updateMetrics();
  }, [selectionKey, updateMetrics]);

  // 창 크기 변경이나 표 내부 스크롤·변화 시 위치를 동기화한다.
  useEffect(() => {
    if (!selectionKey) return;
    const onUpdate = () => updateMetrics();
    window.addEventListener("resize", onUpdate);
    window.addEventListener("scroll", onUpdate, true);
    editor.on("transaction", onUpdate);
    return () => {
      window.removeEventListener("resize", onUpdate);
      window.removeEventListener("scroll", onUpdate, true);
      editor.off("transaction", onUpdate);
    };
  }, [editor, selectionKey, updateMetrics]);

  const containerEl = editor.view.dom.parentElement;
  if (!active || !info || !metrics || !containerEl) return null;

  const { tablePos, tableNode, rowIndex, colIndex, rowCount, colCount } = info;
  const { schema } = editor.state;

  const createEmptyCell = (isHeader: boolean) => {
    const type = isHeader ? schema.nodes.tableHeader : schema.nodes.tableCell;
    return type.createAndFill()!;
  };

  const cloneCellWithType = (cell: PMNode, isHeader: boolean) => {
    const type = isHeader ? schema.nodes.tableHeader : schema.nodes.tableCell;
    return type.create(cell.attrs, cell.content);
  };

  // 표 맨 아래에 새 행 추가
  const appendRowAtBottom = () => {
    const rows: PMNode[] = [];
    tableNode.forEach((r) => rows.push(r));
    const cells: PMNode[] = [];
    for (let c = 0; c < colCount; c++) {
      cells.push(createEmptyCell(false));
    }
    rows.push(schema.nodes.tableRow.create(null, cells));
    const nextTable = tableNode.type.create(tableNode.attrs, rows);
    dispatchTableReplacement(editor, tablePos, tableNode, nextTable, rows.length - 1, 0);
  };

  // 표 맨 오른쪽에 새 열 추가
  const appendColAtRight = () => {
    const rows: PMNode[] = [];
    tableNode.forEach((row, _offset, rIdx) => {
      const cells: PMNode[] = [];
      row.forEach((cell) => cells.push(cell));
      cells.push(createEmptyCell(rIdx === 0));
      rows.push(row.type.create(row.attrs, cells));
    });
    const nextTable = tableNode.type.create(tableNode.attrs, rows);
    dispatchTableReplacement(editor, tablePos, tableNode, nextTable, rowIndex, colCount);
  };

  // 행 이동 (위/아래)
  const moveRow = (delta: -1 | 1) => {
    const target = rowIndex + delta;
    if (target < 0 || target >= rowCount) return;
    const rows: PMNode[] = [];
    tableNode.forEach((r) => rows.push(r));
    const [moved] = rows.splice(rowIndex, 1);
    rows.splice(target, 0, moved);
    const normalizedRows = rows.map((row, rIdx) => {
      const cells: PMNode[] = [];
      row.forEach((cell) => cells.push(cloneCellWithType(cell, rIdx === 0)));
      return row.type.create(row.attrs, cells);
    });
    const nextTable = tableNode.type.create(tableNode.attrs, normalizedRows);
    dispatchTableReplacement(editor, tablePos, tableNode, nextTable, target, colIndex);
  };

  // 행 복제
  const duplicateRow = () => {
    const rows: PMNode[] = [];
    tableNode.forEach((r) => rows.push(r));
    const sourceRow = rows[rowIndex];
    const clonedCells: PMNode[] = [];
    sourceRow.forEach((cell) => clonedCells.push(cloneCellWithType(cell, false)));
    const clonedRow = sourceRow.type.create(sourceRow.attrs, clonedCells);
    rows.splice(rowIndex + 1, 0, clonedRow);
    const nextTable = tableNode.type.create(tableNode.attrs, rows);
    dispatchTableReplacement(editor, tablePos, tableNode, nextTable, rowIndex + 1, colIndex);
  };

  // 행 내용 비우기
  const clearRow = () => {
    const rows: PMNode[] = [];
    tableNode.forEach((row, _offset, rIdx) => {
      if (rIdx !== rowIndex) {
        rows.push(row);
        return;
      }
      const cells: PMNode[] = [];
      for (let c = 0; c < row.childCount; c++) {
        cells.push(createEmptyCell(rIdx === 0));
      }
      rows.push(row.type.create(row.attrs, cells));
    });
    const nextTable = tableNode.type.create(tableNode.attrs, rows);
    dispatchTableReplacement(editor, tablePos, tableNode, nextTable, rowIndex, colIndex);
  };

  // 열 이동 (왼쪽/오른쪽)
  const moveCol = (delta: -1 | 1) => {
    const target = colIndex + delta;
    if (target < 0 || target >= colCount) return;
    const rows: PMNode[] = [];
    tableNode.forEach((row) => {
      const cells: PMNode[] = [];
      row.forEach((cell) => cells.push(cell));
      const [moved] = cells.splice(colIndex, 1);
      cells.splice(target, 0, moved);
      rows.push(row.type.create(row.attrs, cells));
    });
    const nextTable = tableNode.type.create(tableNode.attrs, rows);
    dispatchTableReplacement(editor, tablePos, tableNode, nextTable, rowIndex, target);
  };

  // 열 복제
  const duplicateCol = () => {
    const rows: PMNode[] = [];
    tableNode.forEach((row, _offset, rIdx) => {
      const cells: PMNode[] = [];
      row.forEach((cell) => cells.push(cell));
      const sourceCell = cells[colIndex];
      cells.splice(colIndex + 1, 0, cloneCellWithType(sourceCell, rIdx === 0));
      rows.push(row.type.create(row.attrs, cells));
    });
    const nextTable = tableNode.type.create(tableNode.attrs, rows);
    dispatchTableReplacement(editor, tablePos, tableNode, nextTable, rowIndex, colIndex + 1);
  };

  // 열 내용 비우기
  const clearCol = () => {
    const rows: PMNode[] = [];
    tableNode.forEach((row, _offset, rIdx) => {
      const cells: PMNode[] = [];
      row.forEach((cell, _cOffset, cIdx) => {
        cells.push(cIdx === colIndex ? createEmptyCell(rIdx === 0) : cell);
      });
      rows.push(row.type.create(row.attrs, cells));
    });
    const nextTable = tableNode.type.create(tableNode.attrs, rows);
    dispatchTableReplacement(editor, tablePos, tableNode, nextTable, rowIndex, colIndex);
  };

  const cellsForAxis = (axis: TableAxis) => {
    const { node } = editor.view.domAtPos(editor.state.selection.$from.pos);
    const table = (node instanceof Element ? node : node.parentElement)?.closest("table");
    if (!table) return [];
    if (axis === "row") return Array.from(table.rows[rowIndex]?.cells ?? []);
    return Array.from(table.rows).flatMap(row => row.cells[colIndex] ? [row.cells[colIndex]] : []);
  };

  const onAction = (axis: TableAxis, action: TableAction) => {
    const row = axis === "row";
    switch (action) {
      case "append": return row ? appendRowAtBottom() : appendColAtRight();
      case "previous": return row ? moveRow(-1) : moveCol(-1);
      case "next": return row ? moveRow(1) : moveCol(1);
      case "duplicate": return row ? duplicateRow() : duplicateCol();
      case "clear": return row ? clearRow() : clearCol();
    }
    const chain = editor.chain().focus();
    if (action === "before") return (row ? chain.addRowBefore() : chain.addColumnBefore()).run();
    if (action === "after") return (row ? chain.addRowAfter() : chain.addColumnAfter()).run();
    if (action === "deleteTable" || (row ? rowCount : colCount) === 1) return chain.deleteTable().run();
    return (row ? chain.deleteRow() : chain.deleteColumn()).run();
  };

  return <TableOverlay key={selectionKey} containerEl={containerEl} info={info} metrics={metrics}
    cellsForAxis={cellsForAxis} onAction={onAction} />;
}

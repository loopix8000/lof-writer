import { EditorState, Text, type Line } from "@codemirror/state";
import { isolateHistory } from "@codemirror/commands";
import { EditorView } from "@codemirror/view";
import type { TableAction, TableAxis, TableSelection } from "../TableOverlay";
import { commentOpenBefore, inCodeBlock, markup, taskLists } from "./decorations";
import { cellRange, tableBounds, tableCells, tableSeparator, type TableBounds } from "./table-rows";

export type ActiveTable = TableBounds & TableSelection;

function inComment(state: EditorState, line: Line) {
  return commentOpenBefore(state.doc, line.number, state.field(markup).comments);
}

export function activeTable(state: EditorState, pos = state.selection.main.head): ActiveTable | null {
  if (!state.facet(taskLists)) return null;
  const line = state.doc.lineAt(pos);
  const table = tableBounds(state.doc, line);
  if (!table || inCodeBlock(state, pos) || inComment(state, line)) return null;
  const index = tableCells(line.text).findIndex(cell => pos <= line.from + cell.to);
  return {
    ...table,
    rowIndex: Math.max(0, line.number - table.first - 1),
    colIndex: index < 0 ? table.colCount - 1 : index,
    rowCount: table.last - table.first,
  };
}

export function insertTable(view: EditorView, rawMarkdown = false) {
  const { state } = view;
  const { from, to } = state.selection.main;
  const start = state.doc.lineAt(from), end = state.doc.lineAt(to);
  if (state.readOnly || !state.facet(taskLists) || activeTable(state, from) || activeTable(state, to) ||
      inCodeBlock(state, from) || inComment(state, start)) return false;
  const gap = rawMarkdown ? "\n\n" : "\n";
  const previous = start.number > 1 ? state.doc.line(start.number - 1) : null;
  const next = end.number < state.doc.lines ? state.doc.line(end.number + 1) : null;
  const prefix = from > start.from ? gap
    : previous && (rawMarkdown || tableBounds(state.doc, previous)) ? "\n" : "";
  const suffix = to < end.to ? gap
    : !next || rawMarkdown || tableBounds(state.doc, next) ? "\n" : "";
  const insert = prefix + "|  |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |" + suffix;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + prefix.length + 2 },
    annotations: isolateHistory.of("full"),
    scrollIntoView: true, userEvent: "input.table",
  });
  return true;
}

const rowNumber = (table: TableBounds, row: number) => table.first + row + (row ? 1 : 0);

// 셀의 여러 줄은 이전 편집기와 같은 <br>로 저장한다.
export function insertCellText(view: EditorView, from: number, to: number, text: string, paste = false) {
  const { state } = view, table = activeTable(state, from);
  if (!table || state.readOnly) return false;
  const line = state.doc.lineAt(from);
  if (line.number === table.first + 1) return false;
  const cell = tableCells(line.text)[table.colIndex];
  if (to > line.from + cell.to && from !== to) return false;
  from = Math.min(line.from + cell.to, Math.max(line.from + cell.from, from));
  to = Math.min(line.from + cell.to, Math.max(from, to));
  const insert = text.replace(/[\\|]/g, "\\$&").replace(/\r\n?|\n/g, "<br>");
  view.dispatch({
    changes: { from, to, insert }, selection: { anchor: from + insert.length },
    scrollIntoView: true, userEvent: paste ? "input.paste" : "input.type",
  });
  return true;
}

// 바깥쪽 |를 생략한 GFM 표도 붙여넣기와 구분 행 입력 시 같은 형태로 받는다.
export function normalizeTableLines(lines: string[]) {
  const wrap = (text: string) => {
    const raw = text.trim();
    return (raw.startsWith("|") ? "" : "| ") + raw + (raw.endsWith("|") ? "" : " |");
  };
  let fence = "", startsWithTable = false, endsWithTable = false;
  for (let n = 0; n < lines.length; n++) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(lines[n]);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1].startsWith(fence) && !marker[2].trim()) fence = "";
      continue;
    }
    if (!n || fence || !lines[n].includes("|") || !lines[n - 1].includes("|") || !tableSeparator(wrap(lines[n]))) continue;
    const width = tableCells(wrap(lines[n])).length;
    if (!width || tableCells(wrap(lines[n - 1])).length !== width) continue;
    if (n === 1) startsWithTable = true;
    lines[n - 1] = wrap(lines[n - 1]);
    lines[n] = wrap(lines[n]);
    while (n + 1 < lines.length && lines[n + 1].includes("|") && tableCells(wrap(lines[n + 1])).length === width) {
      n++;
      lines[n] = wrap(lines[n]);
    }
    endsWithTable = n === lines.length - 1;
  }
  return { startsWithTable, endsWithTable };
}

export function leaveTable(view: EditorView) {
  const { state } = view, table = activeTable(state);
  if (!table || state.readOnly) return false;
  const end = state.doc.line(table.last).to;
  const append = end === state.doc.length || state.doc.line(table.last + 1).length > 0;
  view.dispatch({
    changes: append ? { from: end, insert: "\n" } : undefined,
    selection: { anchor: end + 1 }, scrollIntoView: true, userEvent: "input.table",
    annotations: isolateHistory.of("full"),
  });
  return true;
}

export function tableEnter(view: EditorView) {
  const { state } = view, { from, to } = state.selection.main;
  if (!state.facet(taskLists) || state.readOnly || inCodeBlock(state, from)) return false;
  const line = state.doc.lineAt(from);
  if (from === to && from === line.to && line.number > 1 && line.text.includes("|") && !inComment(state, line)) {
    const header = state.doc.line(line.number - 1);
    const lines = [header.text, line.text];
    normalizeTableLines(lines);
    const cells = tableCells(lines[0]);
    if (cells.length && tableSeparator(lines[1]) && cells.length === tableCells(lines[1]).length) {
      const insert = lines.join("\n");
      view.dispatch({
        changes: insert === state.sliceDoc(header.from, line.to) ? undefined : { from: header.from, to: line.to, insert },
        selection: { anchor: header.from + cells[0].from + (lines[0][1] === " " ? 1 : 0) },
        scrollIntoView: true, userEvent: "input.table",
      });
      return true;
    }
  }
  if (insertCellText(view, from, to, "\n")) return true;
  // 여러 칸을 선택한 상태에서 일반 문단 나누기로 구분자를 덮어쓰지 않는다.
  return !!activeTable(state, from) || !!activeTable(state, to);
}

// 셀을 클릭했을 때 테두리나 빈 공간이 옆 칸의 구분자로 해석되지 않게 한다.
const cellClick = EditorView.domEventHandlers({
  click(event, view) {
    const el = (event.target as Element).closest<HTMLElement>(".ep-cell");
    if (!el || !view.state.selection.main.empty || event.shiftKey || view.state.readOnly) return false;
    const pos = view.posAtDOM(el);
    const line = view.state.doc.lineAt(pos);
    const cell = tableCells(line.text).find(c => line.from + c.from - 1 === pos);
    if (!cell) return false;
    const { anchor, head } = cellRange(line, cell);
    const current = view.state.selection.main.head;
    if (current < anchor || current > head) {
      view.dispatch({ selection: { anchor: current < anchor ? anchor : head }, userEvent: "select.pointer" });
      view.focus();
    }
    return false;
  },
});

// Backspace, Delete, 키보드의 범위 삭제가 열 구분자나 행 사이 줄바꿈을 지우지 않게 한다.
const protectCells = EditorState.changeFilter.of(tr => {
  if (!tr.docChanged || !(tr.isUserEvent("delete") || tr.isUserEvent("input.type") || tr.isUserEvent("input.paste"))) return true;
  const state = tr.startState, doc = state.doc;
  let allow = true;
  tr.changes.iterChangedRanges((from, to) => {
    if (from === to) return;
    for (const pos of [from, to]) {
      const table = activeTable(state, pos);
      if (!table || (from <= doc.line(table.first).from && to >= doc.line(table.last).to)) continue;
      const line = doc.lineAt(pos);
      const cell = tableCells(line.text)[table.colIndex];
      if (line.number === table.first + 1 || from < line.from + cell.from || to > line.from + cell.to) allow = false;
    }
  });
  return allow;
});

// Home/End와 위아래 방향키가 숨겨진 구분자와 머리글 구분 행에 머무르지 않게 한다.
const cellCursor = EditorState.transactionFilter.of(tr => {
  if (tr.docChanged || !tr.selection?.main.empty) return tr;
  const state = tr.startState, { doc } = state;
  const pos = tr.selection.main.head, line = doc.lineAt(pos);
  const table = activeTable(state, pos);
  if (!table) return tr;
  let anchor = pos;
  if (line.number === table.first + 1) {
    const previous = activeTable(state);
    const row = previous?.first === table.first && previous.rowIndex === 0 && table.rowCount > 1 ? 1 : 0;
    const target = doc.line(rowNumber(table, row));
    const col = previous?.first === table.first ? previous.colIndex : table.colIndex;
    anchor = cellRange(target, tableCells(target.text)[col]).anchor;
  } else {
    const left = line.from + 1, right = line.from + line.text.trimEnd().length - 1;
    const prev = state.selection.main.head;
    const keyboard = tr.isUserEvent("select") && !tr.isUserEvent("select.pointer");
    if (keyboard && pos < left && prev === left && line.number > 1) {
      const before = doc.line(line.number - (table.rowIndex === 1 ? 2 : 1));
      anchor = table.rowIndex ? before.from + before.text.trimEnd().length - 1 : before.to;
    } else if (keyboard && pos > right && prev === right &&
        (line.number < table.last && table.rowCount > 1 || table.last < doc.lines)) {
      const next = doc.line(line.number + (table.rowIndex === 0 ? 2 : 1));
      anchor = next.from + (next.number <= table.last ? 1 : 0);
    } else anchor = Math.max(left, Math.min(pos, right));
  }
  return anchor === pos ? tr : [tr, { selection: { anchor }, sequential: true }];
});

export const tableEditing = [cellClick, protectCells, cellCursor];

// 행과 열은 Markdown 원문 조각으로 조작한다. 열 작업 때만 정렬 구분선도 같이 옮긴다.
export function editTable(view: EditorView, axis: TableAxis, action: TableAction) {
  const { state } = view, { doc } = state;
  const table = activeTable(state);
  if (!table || state.readOnly) return false;
  const { first, last, rowIndex, colIndex, rowCount, colCount } = table;
  const row = axis === "row", count = row ? rowCount : colCount, index = row ? rowIndex : colIndex;
  const from = doc.line(first).from, to = doc.line(last).to;
  const options = { scrollIntoView: true, userEvent: "input.table", annotations: isolateHistory.of("full") };
  if (action === "deleteTable" || (action === "remove" && count === 1)) {
    const start = last === doc.lines ? Math.max(0, from - 1) : from;
    view.dispatch({ ...options, changes: { from: start, to: Math.min(doc.length, to + 1) }, selection: { anchor: start } });
    view.focus();
    return true;
  }

  let target = index;
  if (action === "previous" || action === "next") {
    target += action === "previous" ? -1 : 1;
    if (target < 0 || target >= count) return false;
  } else if (action === "append") target = count;
  else if (action === "after" || action === "duplicate") target++;
  else if (action === "remove") target = Math.min(index, count - 2);

  function change(items: string[], blank: string) {
    switch (action) {
      case "before": case "after": case "append": items.splice(target, 0, blank); break;
      case "duplicate": items.splice(target, 0, items[index]); break;
      case "previous": case "next": [items[index], items[target]] = [items[target], items[index]]; break;
      case "clear": items[index] = blank; break;
      case "remove": items.splice(index, 1); break;
    }
  }
  const lines = doc.sliceString(from, to).split("\n");
  if (row) {
    const [separator] = lines.splice(1, 1);
    change(lines, "|" + "  |".repeat(colCount));
    lines.splice(1, 0, separator);
  } else {
    for (let n = 0; n < lines.length; n++) {
      if (n === 1 && action === "clear") continue;
      const text = lines[n];
      const cells = tableCells(text).map(cell => text.slice(cell.from, cell.to));
      change(cells, n === 1 ? " --- " : "  ");
      lines[n] = "|" + cells.join("|") + "|";
    }
  }
  const insert = Text.of(lines);
  const nextRow = row ? target : rowIndex;
  const nextCol = row ? action === "append" ? 0 : colIndex : target;
  const line = insert.line(rowNumber(table, nextRow) - table.first + 1);
  const { anchor } = cellRange(line, tableCells(line.text)[nextCol]);
  view.dispatch({ ...options, changes: { from, to, insert }, selection: { anchor: from + anchor } });
  view.focus();
  return true;
}

export const moveCell = (direction: 1 | -1) => (view: EditorView) => {
  const { state } = view, table = activeTable(state);
  if (!table || state.readOnly) return false;
  const { rowIndex, colIndex, colCount, rowCount } = table;
  const next = rowIndex * colCount + colIndex + direction;
  if (next < 0) return false;
  if (next >= rowCount * colCount) return editTable(view, "row", "append");
  const line = state.doc.line(rowNumber(table, Math.floor(next / colCount)));
  view.dispatch({ selection: cellRange(line, tableCells(line.text)[next % colCount]), scrollIntoView: true });
  return true;
};

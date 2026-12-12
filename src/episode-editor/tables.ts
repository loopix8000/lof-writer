import type { Line } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

// Markdown 표는 행마다 한 줄을 유지한다. 셀 안의 이스케이프한 |는 열을 나누지 않는다.
export function tableCells(text: string) {
  if (!text.startsWith("|") || !text.trimEnd().endsWith("|")) return [];
  const cells: { from: number; to: number }[] = [];
  let from = 1;
  for (let i = 1; i < text.length; i++) {
    if (text[i] === "\\") i++;
    else if (text[i] === "|") {
      cells.push({ from, to: i });
      from = i + 1;
    }
  }
  return cells;
}

export const tableSeparator = (text: string) => /^\|(?:\s*:?-+:?\s*\|)+\s*$/.test(text);

export function insertTable(view: EditorView) {
  const { state } = view;
  if (state.readOnly) return false;
  const line = state.doc.lineAt(state.selection.main.head);
  if (tableCells(line.text).length) return false;
  const start = line.length ? "\n" : "";
  const insert = start + "|  |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |" + (line.number === state.doc.lines ? "\n" : "");
  view.dispatch({
    changes: { from: line.to, insert },
    selection: { anchor: line.to + start.length + 2 },
    scrollIntoView: true, userEvent: "input",
  });
  return true;
}

// Tab으로 이동하고 마지막 셀에서 한 줄을 늘린다. 표 밖에서는 기본 키 동작을 유지한다.
export const moveCell = (direction: 1 | -1) => (view: EditorView) => {
  const { state } = view;
  if (state.readOnly) return false;
  const { doc, selection } = state, line = doc.lineAt(selection.main.head);
  const cells = tableCells(line.text);
  if (!cells.length) return false;
  const move = (row: Line, cell: typeof cells[number]) => {
    const text = row.text.slice(cell.from, cell.to);
    const anchor = row.from + cell.from + (text.trim() ? text.length - text.trimStart().length : Math.min(1, text.length));
    view.dispatch({ selection: { anchor, head: anchor + text.trim().length }, scrollIntoView: true });
    return true;
  };
  const index = cells.findIndex(cell => selection.main.head <= line.from + cell.to);
  const next = (index < 0 ? cells.length - 1 : index) + direction;
  if (!tableSeparator(line.text) && cells[next]) return move(line, cells[next]);
  let n = line.number + direction;
  if (n >= 1 && n <= doc.lines && tableSeparator(doc.line(n).text)) n += direction;
  if (n >= 1 && n <= doc.lines) {
    const row = doc.line(n), adjacent = tableCells(row.text);
    if (adjacent.length) return move(row, adjacent[direction > 0 ? 0 : adjacent.length - 1]);
  }
  if (direction < 0) return false;
  const insert = "\n|" + "  |".repeat(cells.length);
  const end = doc.line(n - 1).to;
  view.dispatch({ changes: { from: end, insert }, selection: { anchor: end + 3 }, scrollIntoView: true, userEvent: "input" });
  return true;
};

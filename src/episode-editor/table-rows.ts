import type { Line, Text } from "@codemirror/state";

export type Cell = { from: number; to: number };

// 구분자 사이의 원문을 그대로 보존한다. 이스케이프한 |는 셀 내용이다.
export function tableCells(text: string) {
  const cells: Cell[] = [];
  if (!text.startsWith("|") || !text.trimEnd().endsWith("|")) return cells;
  let from = 1;
  for (let i = 1; i < text.length; i++) {
    if (text[i] === "\\") i++;
    else if (text[i] === "|") {
      cells.push({ from, to: i });
      from = i + 1;
    }
  }
  return from === text.trimEnd().length ? cells : [];
}

export const tableSeparator = (text: string) => /^\|(?:\s*:?-+:?\s*\|)+\s*$/.test(text);

export type TableBounds = {
  first: number;
  last: number;
  colCount: number;
  align: ("left" | "center" | "right")[];
};
const blocks = new WeakMap<Text, Map<number, TableBounds | null>>();

// 보이는 줄과 커서가 속한 표의 범위만 구한다. 같은 문서에서 행마다 처음부터 찾지 않는다.
export function tableBounds(doc: Text, line: Line) {
  if (!line.text.startsWith("|")) return null;
  let cache = blocks.get(doc);
  if (!cache) blocks.set(doc, cache = new Map());
  if (cache.has(line.number)) return cache.get(line.number) ?? null;
  if (!tableCells(line.text).length) return null;
  let first = line.number;
  while (first > 1 && doc.line(first - 1).text.startsWith("|")) first--;
  let table: TableBounds | null = null;
  let text = doc.line(first).text;
  for (let n = first; text.startsWith("|"); n++) {
    const next = n < doc.lines ? doc.line(n + 1).text : "";
    const width = tableCells(text).length;
    if (table && width !== table.colCount) table = null;
    if (!table && width && tableSeparator(next)) {
      const separators = tableCells(next);
      if (separators.length === width) {
        const align: TableBounds["align"] = separators.map(({ from, to }) => {
          const delimiter = next.slice(from, to).trim();
          return !delimiter.endsWith(":") ? "left" : delimiter.startsWith(":") ? "center" : "right";
        });
        table = { first: n, last: n, colCount: width, align };
      }
    }
    if (table) table.last = n;
    cache.set(n, table);
    text = next;
  }
  return cache.get(line.number) ?? null;
}

export function cellRange(line: Line, cell: Cell) {
  const raw = line.text.slice(cell.from, cell.to);
  const content = raw.trim();
  const padding = content ? raw.length - raw.trimStart().length : Math.min(1, raw.length);
  const anchor = line.from + cell.from + padding;
  return { anchor, head: anchor + content.length };
}

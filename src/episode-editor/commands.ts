import { EditorSelection, type ChangeSpec, type EditorState, type Line } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { parseEditLine } from "../../core/episode-text.mjs";
import { enclosingSourceComment } from "../comment-commands";
import { commentOpenBefore, inCodeBlock, markup, taskLists } from "./decorations";
import { tableCells } from "./table-rows";
import { activeTable } from "./tables";

export type MarkType = "strong" | "em" | "del";
export type BlockType = "heading" | "quote" | "bullet" | "ordered" | "task";
// 여는 기호와 닫는 기호. 취소선은 물결표 대신 <s>…</s> 태그로 쓴다(서식 편집기와 같다).
const MARKERS: Record<MarkType, [string, string]> = { strong: ["**", "**"], em: ["*", "*"], del: ["<s>", "</s>"] };

export const parseLine = (state: EditorState, line: Line) =>
  inCodeBlock(state, line.from) ? parseEditLine("") :
    parseEditLine(line.text, commentOpenBefore(state.doc, line.number, state.field(markup).comments), state.facet(taskLists));

// 선택한 줄들. 선택이 다음 줄 첫머리에서 끝나면 그 줄은 넣지 않는다.
function selectedLines(state: EditorState) {
  const { from, to } = state.selection.main;
  const first = state.doc.lineAt(from);
  let last = state.doc.lineAt(to);
  if (last.number > first.number && to === last.from) last = state.doc.line(last.number - 1);
  const lines: Line[] = [];
  for (let n = first.number; n <= last.number; n++) lines.push(state.doc.line(n));
  return lines;
}

// 굵게·기울임·취소선을 넣거나 뺀다. 서식 기호(** · * · <s></s>)를 글에 넣고 빼는 방식이다.
export function toggleMark(view: EditorView, type: MarkType) {
  const { state } = view;
  if (state.readOnly) return false;
  const [open, close] = MARKERS[type], selection = state.selection.main;
  const removeSpan = (line: Line, span: { from: number; to: number }): ChangeSpec[] => [
    { from: line.from + span.from - open.length, to: line.from + span.from },
    { from: line.from + span.to, to: line.from + span.to + close.length },
  ];
  if (selection.empty) {
    const line = state.doc.lineAt(selection.head), offset = selection.head - line.from;
    const span = parseLine(state, line).spans.find((item) => item.type === type && item.from <= offset && offset <= item.to);
    if (span) {
      const changes = state.changes(removeSpan(line, span));
      view.dispatch({ changes, selection: { anchor: changes.mapPos(selection.head, -1) }, userEvent: "input" });
    } else {
      view.dispatch({
        changes: { from: selection.head, insert: open + close },
        selection: { anchor: selection.head + open.length },
        userEvent: "input",
      });
    }
    return true;
  }
  // 줄마다 선택한 구간(줄머리 기호와 양끝 공백 제외)과, 그 구간을 감싼 같은 서식을 찾는다.
  const segments: { line: Line; from: number; to: number; spans: { from: number; to: number }[]; covered?: { from: number; to: number } }[] = [];
  for (const line of selectedLines(state)) {
    const parsed = parseLine(state, line);
    if (parsed.kind === "hr" || parsed.kind === "image") continue;
    const table = activeTable(state, line.from);
    if (table && line.number === table.first + 1) continue;
    const ranges = table ? tableCells(line.text) : [{ from: parsed.prefix, to: line.length }];
    const spans = parsed.spans.filter((item) => item.type === type);
    for (const range of ranges) {
      let from = Math.max(selection.from - line.from, range.from), to = Math.min(selection.to - line.from, range.to);
      while (from < to && /\s/.test(line.text[from])) from++;
      while (to > from && /\s/.test(line.text[to - 1])) to--;
      if (from >= to) continue;
      segments.push({
        line, from, to, spans,
        covered: spans.find((item) => item.from - open.length <= from && to <= item.to + close.length),
      });
    }
  }
  if (!segments.length) return false;
  const remove = segments.every((segment) => segment.covered);
  const changes: ChangeSpec[] = [];
  for (const segment of segments) {
    if (remove) changes.push(...removeSpan(segment.line, segment.covered!));
    else if (!segment.covered) {
      // 구간 안에 이미 있던 같은 서식은 풀고 구간 전체를 한 번 감싼다.
      for (const span of segment.spans)
        if (span.from - open.length >= segment.from && span.to + close.length <= segment.to) changes.push(...removeSpan(segment.line, span));
      changes.push({ from: segment.line.from + segment.from, insert: open }, { from: segment.line.from + segment.to, insert: close });
    }
  }
  const set = state.changes(changes);
  view.dispatch({
    changes: set,
    selection: EditorSelection.range(set.mapPos(selection.from, 1), set.mapPos(selection.to, -1)),
    userEvent: "input",
  });
  return true;
}

const BLOCK_PREFIX: Record<Exclude<BlockType, "ordered">, string> = { heading: "## ", quote: "> ", bullet: "- ", task: "- [ ] " };

// 선택한 줄의 종류(소제목·인용·목록)를 바꾼다. 모두 그 종류이면 일반 문단으로 되돌린다.
export function toggleBlock(view: EditorView, type: BlockType) {
  const { state } = view;
  const tasks = state.facet(taskLists);
  if (state.readOnly || (type === "task" && !tasks)) return false;
  const lines = selectedLines(state);
  let open = commentOpenBefore(state.doc, lines[0].number, state.field(markup).comments);
  const targets = lines.flatMap((line) => {
    if (inCodeBlock(state, line.from) || (tasks && tableCells(line.text).length)) return [];
    const inComment = open, parsed = parseEditLine(line.text, open, tasks);
    open = parsed.open;
    if (inComment || parsed.kind === "hr" || parsed.kind === "image" || (lines.length > 1 && parsed.kind === "empty")) return [];
    return [{ line, parsed }];
  });
  if (!targets.length) return false;
  const remove = targets.every(({ parsed }) => parsed.kind === type && (type !== "heading" || parsed.level === 2));
  let number = 0;
  view.dispatch({
    // 일반 문단과 체크 항목을 함께 선택한 경우 이미 완료한 항목은 유지한다.
    changes: targets.filter(({ parsed }) => remove || type !== "task" || parsed.kind !== "task").map(({ line, parsed }) => ({
      from: line.from,
      to: line.from + parsed.prefix,
      insert: remove ? "" : type === "ordered" ? `${++number}. ` : BLOCK_PREFIX[type],
    })),
    userEvent: "input",
  });
  return true;
}

// 장면 구분선을 넣고 그 다음 줄로 옮긴다.
export function insertDivider(view: EditorView) {
  const { state } = view;
  if (state.readOnly) return false;
  const current = state.doc.lineAt(state.selection.main.head);
  const table = activeTable(state, current.from);
  const line = table ? state.doc.line(table.last) : current;
  if (line.length === 0) {
    view.dispatch({ changes: { from: line.from, insert: "---\n" }, selection: { anchor: line.from + 4 }, scrollIntoView: true, userEvent: "input" });
  } else {
    const last = line.number === state.doc.lines;
    view.dispatch({
      changes: { from: line.to, insert: last ? "\n---\n" : "\n---" },
      selection: { anchor: line.to + 5 },
      scrollIntoView: true,
      userEvent: "input",
    });
  }
  return true;
}

// 줄바꿈 방식을 바꿀 때 본문의 빈 줄을 맞춘다. 글이 있는 줄 사이의 빈 줄 묶음만 바꾼다.
// 자동 관리로: 빈 줄 n개를 n/2개(내림)로 줄인다. 수동 관리로: 빈 줄 k개를 2k+1개로 늘린다.
export function convertBlankLines(view: EditorView, toManual: boolean) {
  const { doc } = view.state, changes: ChangeSpec[] = [];
  let previous: Line | null = null, blanks = 0;
  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n);
    if (!line.text.trim()) {
      if (previous) blanks++;
      continue;
    }
    if (previous && !inCodeBlock(view.state, line.from)) {
      const betweenRows = tableCells(previous.text).length && tableCells(line.text).length;
      if (betweenRows && !blanks) { previous = line; continue; }
      const target = toManual ? blanks * 2 + 1 : Math.max(betweenRows ? 1 : 0, Math.floor(blanks / 2));
      if (target !== blanks) changes.push({ from: previous.to, to: line.from, insert: "\n".repeat(target + 1) });
    }
    previous = line;
    blanks = 0;
  }
  if (changes.length) view.dispatch({ changes, userEvent: "input" });
}

export function isCommented(view: EditorView) {
  if (!view.state.field(markup).comments) return false;
  const { from, to } = view.state.selection.main;
  if (from !== to && /^\s*<!--[\s\S]*-->\s*$/.test(view.state.sliceDoc(from, to))) return true;
  return !!enclosingSourceComment(view);
}

export type ActiveFormats = {
  strong: boolean; em: boolean; del: boolean;
  heading: boolean; quote: boolean; bullet: boolean; ordered: boolean; task: boolean; comment: boolean;
};

// 서식 막대의 켜짐 표시.
export function activeFormats(view: EditorView): ActiveFormats {
  const { state } = view, { from, to } = state.selection.main;
  const line = state.doc.lineAt(from), parsed = parseLine(state, line);
  const a = from - line.from, b = Math.min(to, line.to) - line.from;
  const inside = (type: MarkType) => parsed.spans.some((item) => item.type === type && item.from <= a && b <= item.to);
  return {
    strong: inside("strong"), em: inside("em"), del: inside("del"),
    heading: parsed.kind === "heading", quote: parsed.kind === "quote", bullet: parsed.kind === "bullet",
    ordered: parsed.kind === "ordered", task: parsed.kind === "task", comment: isCommented(view),
  };
}

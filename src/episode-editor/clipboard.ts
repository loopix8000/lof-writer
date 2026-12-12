import type { EditorState, Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { parseLine } from "./commands";
import { insertPlainText } from "./typing";
import { activeTable } from "./tables";

export type ClipboardContext = {
  manualLineBreak: () => boolean;
  copyWithBlankLines: () => boolean;
  dividerText: () => string;
};

// 고른 범위의 보이는 글. 숨긴 기호(줄머리 기호·강조 기호·이스케이프)는 빼고, 구분선은 조판의 구분 문자로 넣는다.
export function selectionText(state: EditorState, from: number, to: number, context: ClipboardContext) {
  const separator = !context.manualLineBreak() && context.copyWithBlankLines() ? "\n\n" : "\n";
  const out: string[] = [];
  const first = state.doc.lineAt(from).number, last = state.doc.lineAt(to).number;
  for (let n = first; n <= last; n++) {
    const line = state.doc.line(n), parsed = parseLine(state, line);
    const a = Math.max(from, line.from) - line.from, b = Math.min(to, line.to) - line.from;
    // 표 전체는 서식과 구분 행을 보존하고 문단 사이 빈 줄 옵션을 적용하지 않는다.
    const table = line.text.startsWith("|") ? activeTable(state, line.from) : null;
    if (table && n === table.first && a === 0 && to >= state.doc.line(table.last).to) {
      out.push(state.sliceDoc(line.from, state.doc.line(table.last).to));
      n = table.last;
      continue;
    }
    if (parsed.kind === "hr") {
      out.push(b > a ? context.dividerText() : "");
      continue;
    }
    if (parsed.kind === "image") {
      out.push("");
      continue;
    }
    // 메모·플롯의 체크 항목을 통째로 복사할 때는 완료 여부도 함께 옮긴다.
    const wholeTask = parsed.kind === "task" && a <= parsed.prefix && b === line.length;
    let text = wholeTask ? line.text.slice(0, parsed.prefix) : "", at = a;
    for (const hide of parsed.hides) {
      if (hide.to <= at) continue;
      if (hide.from >= b) break;
      text += line.text.slice(at, Math.max(at, hide.from));
      at = Math.min(b, hide.to);
    }
    text += line.text.slice(at, Math.max(at, b));
    out.push(table && first === last ? text.replace(/\\\|/g, "|").replace(/<br\s*\/?>/gi, "\n") : text);
  }
  return out.join(separator);
}

// 복사·잘라내기는 보이는 글만 담고, 붙여 넣기는 평문만 받아 줄마다 문단으로 넣는다.
export function clipboard(context: ClipboardContext): Extension {
  const copy = (event: ClipboardEvent, view: EditorView, cut: boolean) => {
    const { from, to } = view.state.selection.main;
    if (from === to || !event.clipboardData) return false;
    event.clipboardData.setData("text/plain", selectionText(view.state, from, to, context));
    event.preventDefault();
    if (cut && !view.state.readOnly)
      view.dispatch({ changes: { from, to }, selection: { anchor: from }, scrollIntoView: true, userEvent: "delete.cut" });
    return true;
  };
  return EditorView.domEventHandlers({
    copy: (event, view) => copy(event, view, false),
    cut: (event, view) => copy(event, view, true),
    paste(event, view) {
      if (view.state.readOnly) return false;
      const text = event.clipboardData?.getData("text/plain");
      if (!text) return false;
      event.preventDefault();
      return insertPlainText(view, text, context.manualLineBreak());
    },
  });
}

import { EditorState, Facet, StateEffect, StateField, type Extension, type Range, type Text } from "@codemirror/state";
import { isolateHistory } from "@codemirror/commands";
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { commentOpenAfter, editPrefixLength, parseEditLine } from "../../core/episode-text.mjs";
import { ImageWidget } from "./images";
import { tableBounds, tableCells } from "./table-rows";

const COMMENT_OPEN = "<!--";
export const taskLists = Facet.define<boolean, boolean>({ combine: (values) => values.includes(true) });

// 코드 울타리 안의 예문은 체크 항목이나 링크가 아니다. 경계가 바뀔 때만 범위를 다시 구한다.
const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/gm;
const boundary = /<!--|^ {0,3}(?:`{3,}|~{3,})/m;
function scanBlocks(text: string) {
  const code: { from: number; to: number }[] = [];
  let start = -1, marker = "";
  for (const match of text.matchAll(fence)) {
    if (start < 0) {
      start = match.index!;
      marker = match[1];
    } else if (match[1].startsWith(marker) && !match[2].trim()) {
      code.push({ from: start, to: match.index! + match[0].length });
      start = -1;
    }
  }
  if (start >= 0) code.push({ from: start, to: text.length });
  return { comments: text.includes(COMMENT_OPEN), code };
}

export const markup = StateField.define<ReturnType<typeof scanBlocks>>({
  create: (state) => scanBlocks(state.doc.toString()),
  update(value, tr) {
    if (!tr.docChanged) return value;
    let touched = false;
    tr.changes.iterChangedRanges((fromA, toA, fromB, toB) => {
      if (touched) return;
      const before = tr.startState.doc, after = tr.newDoc;
      touched = boundary.test(before.sliceString(before.lineAt(fromA).from, before.lineAt(toA).to)) ||
        boundary.test(after.sliceString(after.lineAt(fromB).from, after.lineAt(toB).to));
    });
    if (touched) return scanBlocks(tr.newDoc.toString());
    if (!value.code.length) return value;
    return { ...value, code: value.code.map(({ from, to }) => ({ from: tr.changes.mapPos(from), to: tr.changes.mapPos(to, 1) })) };
  },
});

export function inCodeBlock(state: EditorState, pos: number) {
  return state.field(markup).code.some(({ from, to }) => pos >= from && pos <= to);
}

// number번째 줄 첫머리에서 앞 줄의 주석이 열려 있는지.
export function commentOpenBefore(doc: Text, number: number, comments: boolean) {
  if (!comments || number <= 1) return false;
  let open = false;
  for (const line of doc.iterLines(1, number)) if (open || line.includes(COMMENT_OPEN)) open = commentOpenAfter(line, open);
  return open;
}

const QUOTE = /^>/, LIST = /^(?:[-+*] |\d{1,9}\. )/, ORDERED = /^\d{1,9}\. /;
const hidden = Decoration.replace({});
const marks = {
  strong: Decoration.mark({ class: "ep-strong" }),
  em: Decoration.mark({ class: "ep-em" }),
  del: Decoration.mark({ class: "ep-del" }),
};
const comment = Decoration.mark({ class: "jsdoc-comment" });
const pipe = Decoration.mark({ class: "ep-pipe" });
class CellBreak extends WidgetType {
  toDOM() { return document.createElement("br"); }
}
const cellBreak = Decoration.replace({ widget: new CellBreak() });

// 체크 표시 한 글자만 바꿔 커서·선택을 유지하고, 본문 입력과 별개로 실행 취소한다.
export function toggleTaskChecked(view: EditorView, pos = view.state.selection.main.head) {
  const { state } = view;
  if (state.readOnly || !state.facet(taskLists)) return false;
  const line = state.doc.lineAt(pos);
  if (inCodeBlock(state, line.from)) return false;
  const parsed = parseEditLine(line.text, commentOpenBefore(state.doc, line.number, state.field(markup).comments));
  if (parsed.kind !== "task") return false;
  const from = line.from + parsed.prefix - 3;
  view.dispatch({
    changes: { from, to: from + 1, insert: parsed.checked ? " " : "x" },
    annotations: isolateHistory.of("full"),
    userEvent: "input",
  });
  return true;
}

class TaskCheckbox extends WidgetType {
  constructor(readonly checked: boolean, readonly disabled: boolean, readonly text: string) {
    super();
  }
  eq(other: TaskCheckbox) {
    return this.checked === other.checked && this.disabled === other.disabled && this.text === other.text;
  }
  toDOM(view: EditorView) {
    const label = document.createElement("label");
    label.className = "ep-checkbox";
    const input = document.createElement("input");
    input.type = "checkbox";
    label.append(input);
    this.updateDOM(label);
    // 터치로 체크할 때 본문 커서를 옮기거나 키보드를 열지 않는다.
    label.addEventListener("pointerdown", (event) => event.preventDefault());
    input.addEventListener("change", () => {
      if (!toggleTaskChecked(view, view.posAtDOM(label))) input.checked = !input.checked;
    });
    return label;
  }
  updateDOM(label: HTMLElement) {
    const input = label.firstElementChild as HTMLInputElement;
    input.checked = this.checked;
    input.disabled = this.disabled;
    input.setAttribute("aria-label", `완료 여부: ${this.text || "빈 체크 항목"}`);
    label.title = this.disabled ? "" : "완료 표시 전환 (Ctrl+Enter)";
    return true;
  }
}

// 번호 목록에서 이 줄이 몇 번째인지. 저장할 때처럼 목록의 첫 번호에서 차례로 센다.
function orderedNumber(doc: Text, number: number, own: number) {
  let first = own, back = 0;
  for (let n = number - 1; n >= 1 && back < 500; n--, back++) {
    const text = doc.line(n).text;
    if (!ORDERED.test(text)) break;
    first = Number(/^\d+/.exec(text)![0]);
  }
  return first + back;
}

function build(view: EditorView) {
  const { doc } = view.state, comments = view.state.field(markup).comments, tasks = view.state.facet(taskLists);
  const decorations: Range<Decoration>[] = [], atomic: Range<Decoration>[] = [], columns: Range<Decoration>[] = [];
  let done = 0;
  for (const range of view.visibleRanges) {
    let line = doc.lineAt(range.from);
    let open = commentOpenBefore(doc, line.number, comments);
    for (;;) {
      if (inCodeBlock(view.state, line.from)) {
        decorations.push(Decoration.line({ class: "ep-code" }).range(line.from));
      } else if (line.number > done) {
        done = line.number;
        const parsed = parseEditLine(line.text, open, tasks);
        const before = line.number > 1 ? doc.line(line.number - 1).text : "";
        const after = line.number < doc.lines ? doc.line(line.number + 1).text : "";
        const hide = (from: number, to: number, decoration = hidden) => {
          const item = decoration.range(line.from + from, line.from + to);
          decorations.push(item);
          atomic.push(item);
        };
        let className = "", attributes: Record<string, string> | undefined;
        const table = tasks && !open ? tableBounds(doc, line) : null;
        if (table) {
          const offset = line.number - table.first;
          className = "ep-row";
          if (offset === 0) className += " ep-header";
          if (line.number === table.last) className += " ep-last";
          if (offset === 1) {
            className += " ep-separator";
            atomic.push(pipe.range(line.from, line.to));
          } else {
            attributes = {
              "data-table-start": String(table.first),
              "data-table-row": String(Math.max(0, offset - 1)),
            };
            // 첫 구분자까지 셀에 포함해 내용이 없는 ||도 클릭할 수 있게 한다.
            for (const [col, { from, to }] of tableCells(line.text).entries()) {
              const cell = Decoration.mark({ class: "ep-cell", attributes: {
                "data-table-col": String(col), style: "text-align:" + table.align[col],
              } });
              columns.push(cell.range(line.from + from - 1, line.from + to));
              decorations.push(pipe.range(line.from + from - 1, line.from + from));
            }
            decorations.push(pipe.range(line.from + line.text.trimEnd().length - 1, line.to));
            for (const match of line.text.matchAll(/<br\s*\/?>|\\[\\|]/gi)) {
              const at = match.index!;
              if (match[0][0] === "<") hide(at, at + match[0].length, cellBreak);
              else {
                // 역슬래시와 뒤의 글자를 하나로 이동·삭제한다. \\는 일반 서식 처리에서 숨긴다.
                if (match[0][1] === "|") decorations.push(hidden.range(line.from + at, line.from + at + 1));
                atomic.push(pipe.range(line.from + at, line.from + at + 2));
              }
            }
          }
        }
        if (parsed.kind === "heading") className = `ep-heading ep-h${parsed.level}`;
        else if (parsed.kind === "hr") {
          className = "ep-hr";
          if (line.length) hide(0, line.length);
        } else if (parsed.kind === "image" && parsed.image) {
          // 이미지 줄의 글은 숨기고 그 자리에 그림을 그린다.
          className = "ep-image";
          const item = Decoration.replace({ widget: new ImageWidget(parsed.image) }).range(line.from, line.to);
          decorations.push(item);
          atomic.push(item);
        } else if (parsed.kind === "quote")
          className = `ep-quote${QUOTE.test(before) ? "" : " ep-first"}${QUOTE.test(after) ? "" : " ep-last"}`;
        else if (parsed.kind === "bullet") className = "ep-list ep-bullet";
        else if (parsed.kind === "task") className = `ep-list ep-task${parsed.checked ? " ep-checked" : ""}`;
        else if (parsed.kind === "ordered") {
          className = "ep-list ep-ordered";
          attributes = { "data-marker": `${orderedNumber(doc, line.number, parsed.number ?? 1)}.` };
        }
        if (parsed.kind === "bullet" || parsed.kind === "task" || parsed.kind === "ordered")
          className += `${LIST.test(before) ? "" : " ep-first"}${LIST.test(after) ? "" : " ep-last"}`;
        // 주석만 있는 줄은 조판의 줄 간격과 문단 여백을 쓰지 않는다.
        if (parsed.comments.length) {
          let outside = line.text;
          for (const item of [...parsed.comments].reverse()) outside = outside.slice(0, item.from) + outside.slice(item.to);
          if (!outside.trim()) className += " comment-line";
        }
        if (className) decorations.push(Decoration.line({ class: className.trim(), attributes }).range(line.from));
        for (const item of parsed.hides) {
          if (parsed.kind === "task" && item.type === "prefix") {
            const widget = new TaskCheckbox(!!parsed.checked, view.state.readOnly, line.text.slice(parsed.prefix));
            hide(item.from, item.to, Decoration.replace({ widget }));
          } else hide(item.from, item.to);
        }
        for (const item of parsed.spans)
          if (item.to > item.from) decorations.push(marks[item.type].range(line.from + item.from, line.from + item.to));
        for (const link of parsed.links) {
          const mark = Decoration.mark({ class: "ep-link", attributes: { "data-href": link.href, title: link.href } });
          decorations.push(mark.range(line.from + link.from, line.from + link.to));
        }
        for (const item of parsed.comments) decorations.push(comment.range(line.from + item.from, line.from + item.to));
        open = parsed.open;
      }
      if (line.to >= range.to || line.number >= doc.lines) break;
      line = doc.line(line.number + 1);
    }
  }
  return { decorations: Decoration.set(decorations, true), atomic: Decoration.set(atomic, true), columns: Decoration.set(columns, true) };
}

export const refreshDecorations = StateEffect.define<null>();

// 기호 숨김과 줄 모양. 조합 중에는 다시 계산하지 않고 위치만 옮겨 두었다가 조합이 끝난 뒤에 계산한다.
const plugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    atomic: DecorationSet;
    columns: DecorationSet;
    stale = false;
    destroyed = false;
    constructor(view: EditorView) {
      ({ decorations: this.decorations, atomic: this.atomic, columns: this.columns } = build(view));
    }
    update(update: ViewUpdate) {
      const refreshed = update.transactions.some((tr) => tr.effects.some((effect) => effect.is(refreshDecorations)));
      const readOnlyChanged = update.startState.readOnly !== update.state.readOnly;
      if (!update.docChanged && !update.viewportChanged && !readOnlyChanged && !refreshed && !this.stale) return;
      if (update.view.composing && !refreshed) {
        if (update.docChanged) {
          this.decorations = this.decorations.map(update.changes);
          this.atomic = this.atomic.map(update.changes);
          this.columns = this.columns.map(update.changes);
          this.stale = true;
        }
        if (this.stale) return;
      }
      ({ decorations: this.decorations, atomic: this.atomic, columns: this.columns } = build(update.view));
      this.stale = false;
    }
    destroy() {
      this.destroyed = true;
    }
  },
  {
    decorations: (value) => value.decorations,
    eventHandlers: {
      compositionend(_event, view) {
        setTimeout(() => {
          if (!this.destroyed && this.stale) view.dispatch({ effects: refreshDecorations.of(null) });
        }, 30);
      },
    },
  },
);

// 숨긴 줄머리 기호 앞에는 커서를 두지 않는다. 그 자리에서 지우면 앞 문단과 합쳐지면서 기호가 글자로 드러나기 때문이다.
const cursorAfterPrefix = EditorState.transactionFilter.of((tr) => {
  if ((!tr.selection && !tr.docChanged) || tr.isUserEvent("input.type.compose")) return tr;
  const selection = tr.newSelection.main;
  if (!selection.empty) return tr;
  const doc = tr.newDoc, line = doc.lineAt(selection.head);
  const offset = selection.head - line.from;
  if (offset >= line.length && line.length > 0 && offset > 0) return tr;
  if (tr.startState.field(markup).code.length && inCodeBlock(tr.startState, tr.changes.invertedDesc.mapPos(line.from))) return tr;
  const open = commentOpenBefore(doc, line.number, tr.startState.field(markup).comments);
  const prefix = editPrefixLength(line.text, open, tr.startState.facet(taskLists));
  if (offset >= prefix) return tr;
  // 글 첫머리에서 왼쪽으로 움직였으면 앞 줄 끝으로 보낸다.
  const previous = tr.changes.mapPos(tr.startState.selection.main.head);
  const movedLeft = !tr.docChanged && tr.isUserEvent("select") && !tr.isUserEvent("select.pointer") &&
    previous === line.from + prefix && line.from > 0;
  return [tr, { selection: { anchor: movedLeft ? line.from - 1 : line.from + prefix }, sequential: true }];
});

export function episodeDecorations(): Extension {
  return [
    markup,
    plugin,
    // 검색 강조나 굵게 표시가 셀을 여러 칸으로 쪼개지 않게 가장 바깥에 둔다.
    EditorView.outerDecorations.of((view) => view.plugin(plugin)?.columns ?? Decoration.none),
    EditorView.atomicRanges.of((view) => view.plugin(plugin)?.atomic ?? Decoration.none),
    cursorAfterPrefix,
  ];
}

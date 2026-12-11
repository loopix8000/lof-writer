import { EditorState, StateEffect, StateField, type Extension, type Range, type Text } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { commentOpenAfter, editPrefixLength, parseEditLine } from "../../core/episode-text.mjs";
import { ImageWidget } from "./images";

const COMMENT_OPEN = "<!--";

// 원고 어딘가에 주석 열기가 있는지. 없으면 줄마다 주석 상태를 따질 필요가 없다.
export const hasComment = StateField.define<boolean>({
  create: (state) => state.doc.toString().includes(COMMENT_OPEN),
  update(value, tr) {
    if (!tr.docChanged) return value;
    let touched = false;
    tr.changes.iterChangedRanges((fromA, toA, fromB, toB) => {
      if (touched) return;
      const before = tr.startState.doc, after = tr.newDoc;
      touched = before.sliceString(before.lineAt(fromA).from, before.lineAt(toA).to).includes(COMMENT_OPEN) ||
        after.sliceString(after.lineAt(fromB).from, after.lineAt(toB).to).includes(COMMENT_OPEN);
    });
    return touched ? tr.newDoc.toString().includes(COMMENT_OPEN) : value;
  },
});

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
  const { doc } = view.state, comments = view.state.field(hasComment);
  const decorations: Range<Decoration>[] = [], atomic: Range<Decoration>[] = [];
  let done = 0;
  for (const range of view.visibleRanges) {
    let line = doc.lineAt(range.from);
    let open = commentOpenBefore(doc, line.number, comments);
    for (;;) {
      if (line.number > done) {
        done = line.number;
        const parsed = parseEditLine(line.text, open);
        const before = line.number > 1 ? doc.line(line.number - 1).text : "";
        const after = line.number < doc.lines ? doc.line(line.number + 1).text : "";
        const hide = (from: number, to: number) => {
          const item = hidden.range(line.from + from, line.from + to);
          decorations.push(item);
          atomic.push(item);
        };
        let className = "", attributes: Record<string, string> | undefined;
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
        for (const item of parsed.hides) hide(item.from, item.to);
        for (const item of parsed.spans)
          if (item.to > item.from) decorations.push(marks[item.type].range(line.from + item.from, line.from + item.to));
        for (const item of parsed.comments) decorations.push(comment.range(line.from + item.from, line.from + item.to));
        open = parsed.open;
      }
      if (line.to >= range.to || line.number >= doc.lines) break;
      line = doc.line(line.number + 1);
    }
  }
  return { decorations: Decoration.set(decorations, true), atomic: Decoration.set(atomic, true) };
}

export const refreshDecorations = StateEffect.define<null>();

// 기호 숨김과 줄 모양. 조합 중에는 다시 계산하지 않고 위치만 옮겨 두었다가 조합이 끝난 뒤에 계산한다.
const plugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    atomic: DecorationSet;
    stale = false;
    destroyed = false;
    constructor(view: EditorView) {
      ({ decorations: this.decorations, atomic: this.atomic } = build(view));
    }
    update(update: ViewUpdate) {
      const refreshed = update.transactions.some((tr) => tr.effects.some((effect) => effect.is(refreshDecorations)));
      if (!update.docChanged && !update.viewportChanged && !refreshed && !this.stale) return;
      if (update.view.composing && !refreshed) {
        if (update.docChanged) {
          this.decorations = this.decorations.map(update.changes);
          this.atomic = this.atomic.map(update.changes);
          this.stale = true;
        }
        if (this.stale) return;
      }
      ({ decorations: this.decorations, atomic: this.atomic } = build(update.view));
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
  const open = commentOpenBefore(doc, line.number, tr.startState.field(hasComment));
  const prefix = editPrefixLength(line.text, open);
  if (offset >= prefix) return tr;
  // 글 첫머리에서 왼쪽으로 움직였으면 앞 줄 끝으로 보낸다.
  const previous = tr.changes.mapPos(tr.startState.selection.main.head);
  const movedLeft = !tr.docChanged && tr.isUserEvent("select") && !tr.isUserEvent("select.pointer") &&
    previous === line.from + prefix && line.from > 0;
  return [tr, { selection: { anchor: movedLeft ? line.from - 1 : line.from + prefix }, sequential: true }];
});

export function episodeDecorations(): Extension {
  return [
    hasComment,
    plugin,
    EditorView.atomicRanges.of((view) => view.plugin(plugin)?.atomic ?? Decoration.none),
    cursorAfterPrefix,
  ];
}

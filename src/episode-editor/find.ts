import { StateEffect, StateField, Transaction } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import { isolateHistory, redo, undo } from "@codemirror/commands";
import type { FindRange } from "../EditorFind";
import type { SourceEditorHandle } from "../SourceEditor";
import { toggleSourceJsdocComment } from "../comment-commands";
import { searchLine, searchPattern } from "../search-pattern";
import { isCommented } from "./commands";
import { insertPlainText } from "./typing";

const findMarks = StateEffect.define<{ hits: FindRange[]; active: number }>();

// 찾기 결과 강조.
export const findHighlights = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, tr) {
    marks = marks.map(tr.changes);
    for (const effect of tr.effects) if (effect.is(findMarks)) {
      const length = tr.newDoc.length;
      marks = Decoration.set(effect.value.hits.filter((hit) => hit.to <= length && hit.to > hit.from).map((hit, index) => Decoration.mark({
        class: `editor-find-hit${index === effect.value.active ? " current" : ""}`,
      }).range(hit.from, hit.to)), true);
    }
    return marks;
  },
  provide: (field) => EditorView.decorations.from(field),
});

// 검색 결과로 열었을 때 index번째 일치를 골라 보여 준다.
export function revealMatch(view: EditorView, query: string, index: number, caseSensitive?: boolean) {
  if (!query) return;
  const pattern = searchPattern(query, caseSensitive);
  const hits: [number, number][] = [];
  let offset = 0;
  for (const line of view.state.doc.iterLines()) {
    for (const [from, to] of searchLine(line, pattern)) hits.push([offset + from, offset + to]);
    offset += line.length + 1;
  }
  const hit = hits[index] ?? hits[hits.length - 1];
  if (!hit) return;
  view.dispatch({ selection: { anchor: hit[0], head: hit[1] }, effects: EditorView.scrollIntoView(hit[0], { y: "center" }) });
  view.focus();
}

// 찾기·바꾸기 창(EditorFind)이 원문 편집기와 같은 방식으로 이 편집기를 다루게 한다.
export function findHandle(getView: () => EditorView | null, manualLineBreak: () => boolean): SourceEditorHandle {
  const replace = (from: number, to: number, text: string, caret = from + text.length) => {
    const view = getView();
    if (!view || view.state.readOnly) return;
    view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: caret }, scrollIntoView: true, annotations: Transaction.userEvent.of("input") });
    view.focus();
  };
  return {
    get view() { return getView(); },
    undo(focus = true) {
      const view = getView();
      if (view && !view.state.readOnly && undo(view) && focus) view.focus();
    },
    redo(focus = true) {
      const view = getView();
      if (view && !view.state.readOnly && redo(view) && focus) view.focus();
    },
    replaceRanges(ranges, text) {
      const view = getView();
      if (!view || view.state.readOnly || !ranges.length) return;
      view.dispatch({
        changes: ranges.map(({ from, to }) => ({ from, to, insert: text })),
        annotations: [Transaction.userEvent.of("input.replace"), isolateHistory.of("full")],
      });
    },
    highlight(hits, active) {
      getView()?.dispatch({ effects: findMarks.of({ hits, active }) });
    },
    revealRange(hit) {
      getView()?.dispatch({ selection: { anchor: hit.from, head: hit.to }, effects: EditorView.scrollIntoView(hit.from, { y: "center" }) });
    },
    replace,
    paste(text) {
      const view = getView();
      if (view) { insertPlainText(view, text, manualLineBreak()); view.focus(); }
    },
    toggleComment() {
      const view = getView();
      if (view && toggleSourceJsdocComment(view)) view.focus();
    },
    isCommented() {
      const view = getView();
      return !!view && isCommented(view);
    },
    insertImage() {},
    reveal(query, index, caseSensitive) {
      const view = getView();
      if (view) revealMatch(view, query, index, caseSensitive);
    },
  };
}

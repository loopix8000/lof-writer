import { StateEffect, StateField, type EditorState, type Extension, type Text } from "@codemirror/state";
import { Decoration, EditorView, GutterMarker, gutter } from "@codemirror/view";
import type { Bookmark } from "../types";
import { blockAt, blockCount, blockStart, blockText, markable } from "./blocks";

// 원고 북마크. 맨 위 블록의 첫 줄에 붙이고, 왼쪽 여백의 리본을 눌러 넣고 뺀다.
// 붙인 자리는 편집하는 동안 문단을 따라 옮겨 가고, 저장할 때는 블록 순서와 앞부분 글로 남긴다.
export const setBookmarks = StateEffect.define<number[]>();
export const toggleBookmark = StateEffect.define<number>();
export const flashLine = StateEffect.define<number | null>();
const hoverLine = StateEffect.define<number | null>();

type BookmarkState = { marks: readonly number[]; hover: number | null; flash: number | null };
const bookmarkedLine = Decoration.line({ class: "ep-bookmarked" });

// 블록의 첫 줄 시작이 아닌 자리(문단이 합쳐져 사라진 북마크)는 뺀다.
function valid(doc: Text, positions: number[]) {
  const out: number[] = [];
  for (const pos of [...new Set(positions)].sort((a, b) => a - b)) {
    if (pos < 0 || pos > doc.length) continue;
    const block = blockAt(doc, pos);
    if (blockStart(doc, block) === pos && markable(doc, block)) out.push(pos);
  }
  return out;
}

export const bookmarkField = StateField.define<BookmarkState>({
  create: () => ({ marks: [], hover: null, flash: null }),
  update(value, tr) {
    let { marks, hover, flash } = value;
    if (tr.docChanged) {
      if (marks.length) marks = valid(tr.newDoc, marks.map((pos) => tr.changes.mapPos(pos, -1)));
      hover = null;
      if (flash !== null) flash = tr.changes.mapPos(flash, -1);
    }
    for (const effect of tr.effects) {
      if (effect.is(setBookmarks)) {
        marks = valid(tr.newDoc, effect.value);
        if (flash !== null && !marks.includes(flash)) flash = null;
      } else if (effect.is(toggleBookmark)) {
        const removing = marks.includes(effect.value);
        marks = removing ? marks.filter((pos) => pos !== effect.value) : valid(tr.newDoc, [...marks, effect.value]);
        if (removing && flash === effect.value) flash = null;
      } else if (effect.is(hoverLine)) hover = effect.value;
      else if (effect.is(flashLine)) flash = effect.value;
    }
    return marks === value.marks && hover === value.hover && flash === value.flash ? value : { marks, hover, flash };
  },
  provide: (field) => EditorView.decorations.compute([field], (state) => {
    // 여백을 확보할 줄과 일시적인 강조가 겹치면 하나의 줄 장식으로 합친다.
    const { marks, hover, flash } = state.field(field), length = state.doc.length;
    if (hover === null && flash === null)
      return marks.length ? Decoration.set(marks.map((pos) => bookmarkedLine.range(pos))) : Decoration.none;
    const lines = new Map<number, string>();
    if (hover !== null && hover <= length) lines.set(state.doc.lineAt(hover).from, "bookmark-target");
    if (flash !== null && flash <= length) {
      const pos = state.doc.lineAt(flash).from;
      lines.set(pos, lines.has(pos) ? "bookmark-target bookmark-flash" : "bookmark-flash");
    }
    const ranges = marks.map((pos) => {
      const highlight = lines.get(pos);
      if (!highlight) return bookmarkedLine.range(pos);
      lines.delete(pos);
      return Decoration.line({ class: `ep-bookmarked ${highlight}` }).range(pos);
    });
    for (const [pos, name] of lines) ranges.push(Decoration.line({ class: name }).range(pos));
    return Decoration.set(ranges, lines.size > 0);
  }),
});

export const isBookmarked = (state: EditorState, pos: number) => state.field(bookmarkField).marks.includes(pos);

const snippet = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, 80);

// 지금 붙어 있는 북마크를 문서 순서대로 읽는다.
export function readBookmarks(state: EditorState): Bookmark[] {
  return state.field(bookmarkField).marks.map((pos) => {
    const index = blockAt(state.doc, pos);
    return { index, text: snippet(blockText(state.doc, index)) };
  });
}

// 저장된 북마크를 지금 본문의 위치로 바꾼다. 앞부분 글이 같은 블록 중 원래 순서에 가장 가까운 것을 고르고,
// 그런 블록이 없으면 같은 순서의 블록에 붙인다.
export function resolveBookmarks(doc: Text, saved: Bookmark[] = []): number[] {
  if (!saved.length) return [];
  const count = blockCount(doc);
  const texts = saved.some((bookmark) => bookmark.text)
    ? Array.from({ length: count }, (_, block) => snippet(blockText(doc, block)))
    : [];
  const used = new Set<number>();
  for (const bookmark of saved) {
    let best = -1;
    if (bookmark.text)
      for (let block = 0; block < count; block++) {
        if (used.has(block) || texts[block] !== bookmark.text || !markable(doc, block)) continue;
        if (best < 0 || Math.abs(block - bookmark.index) < Math.abs(best - bookmark.index)) best = block;
      }
    if (best < 0 && bookmark.index >= 0 && bookmark.index < count && markable(doc, bookmark.index) && !used.has(bookmark.index))
      best = bookmark.index;
    if (best >= 0) used.add(best);
  }
  return [...used].sort((a, b) => a - b).map((block) => blockStart(doc, block));
}

// pos가 든 블록에 북마크를 붙일 수 있으면 그 블록의 첫 줄 시작 위치, 아니면 -1.
export function bookmarkTarget(doc: Text, pos: number) {
  const block = blockAt(doc, Math.max(0, Math.min(pos, doc.length)));
  return markable(doc, block) ? blockStart(doc, block) : -1;
}

class Ribbon extends GutterMarker {
  elementClass = "bookmarked";
}
const ribbon = new Ribbon();

// 왼쪽 여백의 북마크 자리. 모든 줄에 누를 자리를 두고 리본은 CSS로 그린다.
export function bookmarks(canToggle: () => boolean): Extension {
  const target = (view: EditorView, from: number) =>
    !view.dom.closest(".mobile-app") && canToggle() ? bookmarkTarget(view.state.doc, from) : -1;
  const hover = (view: EditorView, pos: number | null) => {
    if (view.state.field(bookmarkField).hover !== pos) view.dispatch({ effects: hoverLine.of(pos) });
  };
  return [
    bookmarkField,
    gutter({
      class: "ep-bookmark-gutter",
      renderEmptyElements: true,
      lineMarker: (view, line) => (view.state.field(bookmarkField).marks.includes(line.from) ? ribbon : null),
      lineMarkerChange: (update) => update.startState.field(bookmarkField).marks !== update.state.field(bookmarkField).marks,
      domEventHandlers: {
        mousedown(view, line, event) {
          if ((event as MouseEvent).button !== 0) return false;
          const pos = target(view, line.from);
          if (pos < 0) return false;
          event.preventDefault();
          const added = !isBookmarked(view.state, pos);
          view.dispatch({ effects: [toggleBookmark.of(pos), ...(added ? [flashLine.of(pos)] : [])] });
          return true;
        },
        mousemove(view, line) {
          const pos = target(view, line.from);
          hover(view, pos < 0 ? null : pos);
          return false;
        },
        mouseleave(view) {
          hover(view, null);
          return false;
        },
      },
    }),
  ];
}

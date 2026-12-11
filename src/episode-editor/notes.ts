import { StateEffect, StateField, type Extension, type Text } from "@codemirror/state";
import { GutterMarker, ViewPlugin, gutter, type EditorView, type ViewUpdate } from "@codemirror/view";
import type { NoteMark } from "../note-links";
import { blockCount, blockStart, blockText } from "./blocks";

// 원고의 메모 표시. 퀵 노트가 인용한 문장이 있는 블록의 왼쪽 여백에 메모 아이콘을 달고, 누르면 그 메모를 연다.
export const setNotes = StateEffect.define<NoteMark[]>();
const refreshNotes = StateEffect.define<null>();

type NoteState = { list: NoteMark[]; hits: Map<number, NoteMark[]> };
const squash = (text: string) => text.replace(/\s+/g, " ").trim();

// 메모마다 인용 문장이 처음 나오는 블록을 찾아, 그 블록의 첫 줄 시작 위치에 모은다.
function locate(doc: Text, list: NoteMark[]) {
  const hits = new Map<number, NoteMark[]>();
  if (!list.length) return hits;
  const texts = Array.from({ length: blockCount(doc) }, (_, block) => squash(blockText(doc, block)));
  for (const note of list) {
    const needle = squash(note.text);
    if (!needle) continue;
    const block = texts.findIndex((text) => text.includes(needle));
    if (block < 0) continue;
    const pos = blockStart(doc, block);
    hits.set(pos, [...(hits.get(pos) ?? []), note]);
  }
  return hits;
}

const noteField = StateField.define<NoteState>({
  create: () => ({ list: [], hits: new Map() }),
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setNotes)) return { list: effect.value, hits: locate(tr.newDoc, effect.value) };
      if (effect.is(refreshNotes)) return { list: value.list, hits: locate(tr.newDoc, value.list) };
    }
    if (!tr.docChanged || !value.hits.size) return value;
    // 입력하는 동안에는 위치만 옮기고, 입력이 멈추면 다시 찾는다.
    const hits = new Map<number, NoteMark[]>();
    for (const [pos, notes] of value.hits) hits.set(tr.changes.mapPos(pos, -1), notes);
    return { list: value.list, hits };
  },
});

class NoteIcon extends GutterMarker {
  elementClass = "noted";
}
const icon = new NoteIcon();

export function noteMarks(onOpen: (notes: NoteMark[], event: MouseEvent) => void): Extension {
  return [
    noteField,
    ViewPlugin.fromClass(class {
      timer: ReturnType<typeof setTimeout> | undefined;
      constructor(readonly view: EditorView) {}
      update(update: ViewUpdate) {
        if (!update.docChanged || !update.state.field(noteField).list.length) return;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.view.dispatch({ effects: refreshNotes.of(null) }), 400);
      }
      destroy() {
        clearTimeout(this.timer);
      }
    }),
    gutter({
      class: "ep-note-gutter",
      lineMarker: (view, line) => (view.state.field(noteField).hits.has(line.from) ? icon : null),
      lineMarkerChange: (update) => update.startState.field(noteField).hits !== update.state.field(noteField).hits,
      domEventHandlers: {
        mousedown(view, line, event) {
          const notes = view.state.field(noteField).hits.get(line.from);
          if (!notes || (event as MouseEvent).button !== 0) return false;
          event.preventDefault();
          onOpen(notes, event as MouseEvent);
          return true;
        },
      },
    }),
  ];
}

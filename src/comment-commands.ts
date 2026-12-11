import { Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

// CodeMirror 편집기(원문 편집기·회차 편집기)가 함께 쓰는 주석(<!-- -->) 명령.
const COMMENT_OPEN = "<!--", COMMENT_CLOSE = "-->";

export function enclosingSourceComment(view: EditorView) {
  const { from, to } = view.state.selection.main;
  const text = view.state.doc.toString();
  for (const match of text.matchAll(/<!--[\s\S]*?-->/g)) {
    const start = match.index ?? 0;
    if (start <= from && to <= start + match[0].length) return { start, raw: match[0] };
    if (start > from) break;
  }
  return null;
}

export function toggleSourceJsdocComment(view: EditorView): boolean {
  if (view.state.readOnly) return false;
  const { from, to } = view.state.selection.main;
  const enclosing = enclosingSourceComment(view);
  if (enclosing) {
    const { start, raw } = enclosing;
    const openLen = raw.match(/^<!--\s?/)?.[0].length ?? COMMENT_OPEN.length;
    const closeLen = raw.match(/\s?-->$/)?.[0].length ?? COMMENT_CLOSE.length;
    const inner = raw.slice(openLen, raw.length - closeLen);
    const mapPosition = (pos: number) => start + Math.max(0, Math.min(inner.length, pos - start - openLen));
    view.dispatch({
      changes: { from: start, to: start + raw.length, insert: inner },
      selection: { anchor: mapPosition(from), head: mapPosition(to) },
      scrollIntoView: true,
      annotations: Transaction.userEvent.of("input"),
    });
    return true;
  }
  if (from === to) {
    view.dispatch({
      changes: { from, to, insert: `${COMMENT_OPEN}  ${COMMENT_CLOSE}` },
      selection: { anchor: from + COMMENT_OPEN.length + 1 },
      scrollIntoView: true,
      annotations: Transaction.userEvent.of("input"),
    });
    return true;
  }
  const selected = view.state.sliceDoc(from, to);
  if (/^\s*<!--[\s\S]*-->\s*$/.test(selected)) {
    const unwrapped = selected.replace(/^(\s*)<!--\s?/, "$1").replace(/\s?-->(\s*)$/, "$1");
    view.dispatch({
      changes: { from, to, insert: unwrapped },
      selection: { anchor: from, head: from + unwrapped.length },
      scrollIntoView: true,
      annotations: Transaction.userEvent.of("input"),
    });
    return true;
  }
  const wrapped = `${COMMENT_OPEN} ${selected} ${COMMENT_CLOSE}`;
  view.dispatch({
    changes: { from, to, insert: wrapped },
    selection: { anchor: from + COMMENT_OPEN.length + 1, head: to + COMMENT_OPEN.length + 1 },
    scrollIntoView: true,
    annotations: Transaction.userEvent.of("input"),
  });
  return true;
}

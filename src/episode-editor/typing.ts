import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { commentOpenAfter, escapeEditText } from "../../core/episode-text.mjs";
import { commentBackspace, commentPairEnter, pairedBackspace, smartClosingEnter, typingPlan } from "../../core/typing.mjs";
import { commentOpenBefore, inCodeBlock, markup, taskLists } from "./decorations";
import { parseLine } from "./commands";
import { insertCellText, normalizeTableLines, tableEnter } from "./tables";

export type TypingContext = {
  options: () => Record<string, any>;
  manualLineBreak: () => boolean;
};

const COMMENT_OPEN = "<!--", COMMENT_CLOSE = "-->";
const LIST_PREFIX = { bullet: "- ", task: "- [ ] ", quote: "> " } as const;

// 커서 앞뒤의 글(줄머리 기호 제외)과 입력 보조에 넘길 설정.
function around(view: EditorView, from: number, to: number, context: TypingContext) {
  const { state } = view, line = state.doc.lineAt(from);
  if (to > line.to) return null;
  const parsed = parseLine(state, line), start = line.from + parsed.prefix;
  if (from < start) return null;
  const before = state.sliceDoc(start, from), after = state.sliceDoc(to, line.to);
  const open = commentOpenBefore(state.doc, line.number, state.field(markup).comments);
  const inComment = commentOpenAfter(before, open);
  const options: Record<string, any> = { ...context.options(), inComment, inCode: false };
  return { line, parsed, before, after, inComment, options };
}

// 글자 그대로 넣을 글을 붙여 넣는다. 여러 줄이면 줄마다 문단이 되고, 자동 관리에서는 사이의 빈 줄을 뺀다.
export function insertPlainText(view: EditorView, text: string, manual: boolean, from = view.state.selection.main.from, to = view.state.selection.main.to) {
  const { state } = view;
  if (state.readOnly) return false;
  if (insertCellText(view, from, to, text, true)) return true;
  const lines = text.split(/\r\n?|\n/);
  const line = state.doc.lineAt(from), parsed = parseLine(state, line);
  const atStart = from === line.from && parsed.prefix === 0;
  const code = inCodeBlock(state, from), tasks = state.facet(taskLists);
  const tables = tasks && !code && text.includes("|") ? normalizeTableLines(lines) : null;
  const kept = manual || code ? lines : lines.filter((item, index) =>
    item.trim() !== "" || index === 0 || index === lines.length - 1 ||
    (tables && lines[index - 1].startsWith("|") && lines[index + 1].startsWith("|")));
  if (tables?.startsWithTable && from > line.from && parsed.kind !== "hr" && parsed.kind !== "image") kept.unshift("");
  if (tables?.endsWithTable) kept.push("");
  let insert = code ? lines.join("\n") : kept.map((item, index) => {
    const start = index > 0 || atStart;
    if (tasks && start && /^\|.*\|\s*$/.test(item)) return item;
    const task = tasks && start && /^[-+*][ \t]+\[([ xX])\](?:[ \t]|$)/.exec(item);
    if (task) return "- [" + task[1] + "] " + escapeEditText(item.slice(task[0].length));
    return escapeEditText(item, start);
  }).join("\n");
  // 구분선 줄에는 글을 넣지 않고 다음 줄에 넣는다.
  if (parsed.kind === "hr" || parsed.kind === "image") { from = to = line.to; insert = "\n" + insert; }
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
    scrollIntoView: true,
    userEvent: "input.paste",
  });
  return true;
}

// 입력한 글 때문에 문단이 '- ' · '+ ' · '* ' · '1. '로 시작해 목록으로 읽히게 되면, 기호 앞에 숨은 이스케이프(\)를 넣어
// 글자로 남긴다(예: '- 끝 -'). 회차 원고에서는 목록을 서식 버튼으로만 만든다.
function keepListMarkerAsText(view: EditorView, at: NonNullable<ReturnType<typeof around>>, from: number, to: number, text: string) {
  if (at.inComment || at.parsed.kind !== "p" || at.parsed.prefix !== 0) return false;
  const { line } = at, offset = from - line.from;
  const next = line.text.slice(0, offset) + text + line.text.slice(to - line.from);
  const marker = /^(?:[-+*]|\d{1,9}(\.)) /.exec(next);
  if (!marker) return false;
  // 글머리 기호는 기호 앞, 번호 목록은 점 앞에 이스케이프를 넣는다.
  const escapeAt = marker[1] ? marker[0].length - 2 : 0, end = offset + text.length;
  // escapeAt은 입력 뒤 줄에서의 위치다. 입력한 글의 앞·안·뒤 중 어디인지에 따라 넣을 자리가 다르다.
  const changes = escapeAt < offset
    ? [{ from: line.from + escapeAt, insert: "\\" }, { from, to, insert: text }]
    : escapeAt <= end
      ? [{ from, to, insert: text.slice(0, escapeAt - offset) + "\\" + text.slice(escapeAt - offset) }]
      : [{ from, to, insert: text }, { from: to + escapeAt - end, insert: "\\" }];
  const caret = from + text.length + (escapeAt <= end ? 1 : 0);
  view.dispatch({ changes, selection: { anchor: caret }, scrollIntoView: true, userEvent: "input.type" });
  return true;
}

function handleInput(view: EditorView, from: number, to: number, text: string, context: TypingContext) {
  if (view.composing || view.state.readOnly || inCodeBlock(view.state, from)) return false;
  if (/[\\|]/.test(text) && insertCellText(view, from, to, text)) return true;
  // 키보드 클립보드의 여러 줄 입력도 붙여 넣기와 같은 문단으로 넣는다.
  if (/[\r\n]/.test(text)) return insertPlainText(view, text, context.manualLineBreak(), from, to);
  const { state } = view, line = state.doc.lineAt(from), kind = parseLine(state, line).kind;
  if ((kind === "hr" || kind === "image") && to <= line.to) {
    // 구분선 줄에서 입력하면 다음 줄에 쓴다.
    view.dispatch({
      changes: { from: line.to, insert: "\n" + text },
      selection: { anchor: line.to + 1 + text.length },
      scrollIntoView: true,
      userEvent: "input.type",
    });
    return true;
  }
  if (text.length !== 1) return false;
  const at = around(view, from, to, context);
  if (!at) return false;
  const { before, after, options } = at;
  if (!state.facet(taskLists) && keepListMarkerAsText(view, at, from, to, text)) return true;
  // 줄 첫머리에서 -----, ——-, ***를 입력하면 구분선으로 바꾸고 다음 줄로 옮긴다.
  if (options.autoDividerReplacement !== false && !at.inComment && from === to && after === "" &&
      at.parsed.kind === "p" && /^(?:----|——)-$|^\*{3}$/.test(before + text)) {
    view.dispatch({
      changes: { from: at.line.from, to: at.line.to, insert: "---\n" },
      selection: { anchor: at.line.from + 4 },
      scrollIntoView: true,
      userEvent: "input.type",
    });
    return true;
  }
  const plan = typingPlan(before, state.sliceDoc(from, to), after, text, options);
  if (!plan) return false;
  if (plan.skip) view.dispatch({ selection: { anchor: from + plan.skip }, scrollIntoView: true });
  else if (plan.wrap)
    view.dispatch({
      changes: [{ from, insert: plan.open }, { from: to, insert: plan.close }],
      selection: { anchor: from + plan.open.length, head: to + plan.open.length },
      scrollIntoView: true,
      userEvent: "input.type",
    });
  else {
    const start = from - plan.deleteBefore;
    view.dispatch({
      changes: { from: start, to: to + (plan.deleteAfter || 0), insert: plan.insert },
      selection: { anchor: start + plan.caret },
      scrollIntoView: true,
      userEvent: "input.type",
    });
  }
  return true;
}

// 입력 보조(따옴표·괄호 자동 닫기, 대치어, 구분선 자동 전환, 주석 짝).
// Android 키보드는 keydown에 글자를 넘기지 않으므로 입력 처리 단계에서 받는다. 조합 중에는 손대지 않는다.
export const typingAssist = (context: TypingContext): Extension =>
  EditorView.inputHandler.of((view, from, to, text) => handleInput(view, from, to, text, context));

// Enter 한 번이 새 문단이다. 목록·인용에서는 다음 줄도 같은 모양으로 잇고, 빈 항목에서는 목록을 끝낸다.
export const insertParagraph = (context: TypingContext) => (view: EditorView) => {
  const { state } = view;
  if (state.readOnly) return false;
  const { from, to } = state.selection.main;
  if (tableEnter(view)) return true;
  if (inCodeBlock(state, from)) {
    view.dispatch({ ...state.replaceSelection("\n"), userEvent: "input", scrollIntoView: true });
    return true;
  }
  const line = state.doc.lineAt(from);
  const parsed = parseLine(state, line);
  const continued = parsed.kind === "bullet" || parsed.kind === "task" || parsed.kind === "quote" || parsed.kind === "ordered";
  const prefix = !continued ? ""
    : parsed.kind === "ordered" ? `${(parsed.number ?? 0) + 1}. `
    : LIST_PREFIX[parsed.kind as keyof typeof LIST_PREFIX];
  const insertAt = (start: number, end: number, insert: string, caret = insert.length) => {
    view.dispatch({ changes: { from: start, to: end, insert }, selection: { anchor: start + caret }, scrollIntoView: true, userEvent: "input" });
    return true;
  };
  if (from === to && !view.composing) {
    if (continued && line.length === parsed.prefix) return insertAt(line.from, line.to, "");
    const at = around(view, from, to, context);
    if (at) {
      // 주석 짝 사이(<!-- | -->)에서는 세 줄로 나누고 가운데 줄로 옮긴다.
      if (commentPairEnter(at.before, at.after, at.options)) {
        const start = from - (at.before.match(/[ \t]*$/)?.[0].length ?? 0);
        const end = to + (at.after.match(/^[ \t]*/)?.[0].length ?? 0);
        return insertAt(start, end, "\n\n", 1);
      }
      // 닫는 따옴표·괄호 바로 앞에서는 줄을 나누지 않고 다음 문단으로 넘어간다.
      if (smartClosingEnter(at.before, at.after, at.options)) return insertAt(line.to, line.to, "\n" + prefix);
    }
  }
  return insertAt(from, to, to <= line.to && from - line.from >= parsed.prefix ? "\n" + prefix : "\n");
};

// 자동으로 넣은 닫는 기호를 함께 지우고, 구분선 바로 다음 줄 첫머리에서는 구분선을 지운다.
export const deleteBackward = (context: TypingContext) => (view: EditorView) => {
  const { state } = view, selection = state.selection.main;
  if (state.readOnly || view.composing || !selection.empty) return false;
  const head = selection.head, line = state.doc.lineAt(head);
  if (head === line.from && line.number > 1) {
    const previous = state.doc.line(line.number - 1);
    const before = parseLine(state, previous).kind;
    if (parseLine(state, line).prefix === 0 && (before === "hr" || before === "image")) {
      view.dispatch({ changes: { from: previous.from, to: line.from }, scrollIntoView: true, userEvent: "delete.backward" });
      return true;
    }
    return false;
  }
  const at = around(view, head, head, context);
  if (!at || !at.before) return false;
  const comment = commentBackspace(at.before, at.after, at.options);
  const padding = comment && at.before.endsWith(`${COMMENT_OPEN} `) ? 1 : 0;
  const closer = comment ? COMMENT_CLOSE.length + padding : pairedBackspace(at.before, at.after, at.options) ? 1 : 0;
  if (!closer) return false;
  view.dispatch({
    changes: { from: head - 1 - padding, to: head + closer },
    selection: { anchor: head - 1 - padding },
    scrollIntoView: true,
    userEvent: "delete.backward",
  });
  return true;
};

// 줄 끝에서 Delete로 다음 줄을 당겨 올 때 그 줄의 줄머리 기호가 글자로 남지 않게 한다.
export function deleteForward(view: EditorView) {
  const { state } = view, selection = state.selection.main;
  if (state.readOnly || !selection.empty) return false;
  const line = state.doc.lineAt(selection.head);
  if (selection.head !== line.to) return false;
  const own = parseLine(state, line).kind;
  if (own === "hr" || own === "image") {
    view.dispatch({ changes: { from: line.from, to: Math.min(state.doc.length, line.to + 1) }, userEvent: "delete.forward" });
    return true;
  }
  if (line.number >= state.doc.lines) return false;
  const next = state.doc.line(line.number + 1), parsed = parseLine(state, next);
  if (parsed.kind === "hr" || parsed.kind === "image") {
    view.dispatch({ changes: { from: line.to, to: next.to }, userEvent: "delete.forward" });
    return true;
  }
  if (parsed.prefix > 0 && line.length > 0) {
    view.dispatch({ changes: { from: line.to, to: next.from + parsed.prefix }, userEvent: "delete.forward" });
    return true;
  }
  return false;
}

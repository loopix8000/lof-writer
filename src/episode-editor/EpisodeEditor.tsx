import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from "react";
import { createPortal } from "react-dom";
import { Annotation, Compartment, EditorState, Prec, Transaction } from "@codemirror/state";
import { EditorView, keymap, placeholder, type ViewUpdate } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, redo, redoDepth, undo, undoDepth } from "@codemirror/commands";
import {
  ArrowRightLeft, Bold, Bookmark as BookmarkIcon, ClipboardPaste, Code2, Copy, Heading2, ImagePlus, Italic, List, ListOrdered, ListTodo,
  MessageSquareCode, Minus, NotebookPen, Quote, Redo2, Scissors, SquareDashed, Strikethrough, Table2, Trash2, Undo2,
} from "lucide-react";
import { createEpisodeEncoder, editLineText, parseEditLine, toEditText } from "../../core/episode-text.mjs";
import { normalizeEditorStyle } from "../../core/typesetting.mjs";
import ContextMenu, { type MenuItem } from "../ContextMenu";
import EditorFind from "../EditorFind";
import FormatBar from "../FormatBar";
import LineBreakControl from "../LineBreakControl";
import { IMAGE_SIZES, ImageToolButton } from "../Writer";
import { toggleSourceJsdocComment } from "../comment-commands";
import { textCounts, type ManuscriptCounts } from "../manuscript-counts";
import { noteLinkTarget, type NoteMark } from "../note-links";
import { isRelativeDocumentLink } from "../document-links";
import { call, type Bookmark, type WritingRules } from "../types";
import type { UndoState } from "../useUndoState";
import { readEditorSelection, saveEditorSelection, type EditorSession } from "../workspace-state";
import { blockAt, blockStart, blockText } from "./blocks";
import {
  bookmarkField, bookmarkTarget, bookmarks, flashLine, isBookmarked, readBookmarks, resolveBookmarks, setBookmarks, toggleBookmark,
} from "./bookmarks";
import { clipboard, selectionText, type ClipboardContext } from "./clipboard";
import {
  activeFormats, convertBlankLines, insertDivider, isCommented, toggleBlock, toggleMark, type ActiveFormats, type BlockType, type MarkType,
} from "./commands";
import { episodeDecorations, markup, taskLists, toggleTaskChecked } from "./decorations";
import { findHandle, findHighlights, revealMatch } from "./find";
import {
  deleteImage, imageFiles, images, insertImage as insertImageBlock, saveImageFiles, selectedImage, setImageWidth, type EditorImage, type ImageSource,
} from "./images";
import { noteMarks, setNotes } from "./notes";
import { activeTable, insertTable, leaveTable, moveCell, tableEditing } from "./tables";
import { useTableTools } from "./TableTools";
import { deleteBackward, deleteForward, insertParagraph, insertPlainText, typingAssist, type TypingContext } from "./typing";
import { floatingBarInsets, revealCursorOnKeyboard } from "../floating-bars";

const externalChange = Annotation.define<boolean>();

// 그림은 독립된 문단이므로 표의 행 사이에 끼어들지 않게 한다.
function insertImage(view: EditorView, image: EditorImage, at = view.state.selection.main.head) {
  const { state } = view;
  const table = activeTable(state, Math.min(at, state.doc.length));
  insertImageBlock(view, image, table ? state.doc.line(table.last).to : at);
}

// 원고 위에 떠 있는 상단 바·하단 툴바에 커서가 가리지 않게, 커서를 화면 안으로 맞출 때 바 높이만큼 여백을 더한다.
const floatingBarMargins = EditorView.scrollMargins.of((view) => {
  const { top, bottom } = floatingBarInsets(view.dom);
  return top || bottom ? { top, bottom } : null;
});

export type EpisodeEditorProps = {
  id: string;
  body: string;
  revision: string;
  tables?: boolean;
  links?: boolean;
  onOpenLink?: (href: string, quote: string) => void;
  onChange: (body: string, delta?: ManuscriptCounts | null, markdownCopy?: boolean) => void;
  countingRules?: WritingRules;
  fontSize: number;
  lineHeight: number;
  typingOptions: Record<string, any>;
  editorStyle?: Record<string, any>;
  readOnly?: boolean;
  allowReadOnlyAnnotations?: boolean;
  inactive?: boolean;
  visible?: boolean;
  manualLineBreak?: boolean;
  copyWithBlankLines?: boolean;
  reveal?: { query: string; index: number; caseSensitive?: boolean; seq: number } | null;
  onToggleSource?: () => void;
  onReplaceSymbols?: () => void;
  lineBreak?: { def: boolean; defaultLabel: string; onChange: (manual: boolean) => void };
  bookmarks?: Bookmark[];
  onBookmarksChange?: (bookmarks: Bookmark[]) => void;
  jumpToBookmark?: { index: number; seq: number } | null;
  onQuickNote?: (text: string, at: { x: number; y: number }) => void;
  notes?: NoteMark[];
  onOpenNotes?: (notes: NoteMark[], at: { x: number; y: number }) => void;
  contextMenu?: boolean;
  images?: ImageSource;
  onCursorLine?: (line: number) => void;
  onUndoStateChange?: (state: UndoState) => void;
  session?: EditorSession;
};

const NO_FORMATS: ActiveFormats = {
  strong: false, em: false, del: false, heading: false, quote: false, bullet: false, ordered: false, task: false, comment: false,
};

// 한 줄 안의 일반 입력만 바로 센다. 줄 종류나 줄 수가 바뀌면 전체 계산 결과를 기다린다.
function countDelta(update: ViewUpdate, rules?: WritingRules): ManuscriptCounts | null {
  if (!rules || update.changes.empty) return null;
  if (update.startState.field(markup).comments || update.state.field(markup).comments) return null;
  let changed: { fromA: number; toA: number; fromB: number; toB: number } | null = null, ranges = 0;
  update.changes.iterChangedRanges((fromA, toA, fromB, toB) => { changed = { fromA, toA, fromB, toB }; ranges++; });
  if (ranges !== 1 || !changed) return null;
  const { fromA, toA, fromB, toB } = changed as { fromA: number; toA: number; fromB: number; toB: number };
  const oldLine = update.startState.doc.lineAt(fromA), newLine = update.state.doc.lineAt(fromB);
  if (toA > oldLine.to || toB > newLine.to) return null;
  const oldKind = parseEditLine(oldLine.text).kind, newKind = parseEditLine(newLine.text).kind;
  if (oldKind !== newKind || oldKind === "hr" || oldKind === "image" || oldKind === "empty") return null;
  const oldText = editLineText(oldLine.text), newText = editLineText(newLine.text);
  const many = update.startState.doc.lines > 1;
  if (many && (!oldText.trim() || !newText.trim())) return null;
  const before = textCounts(oldText, rules), after = textCounts(newText, rules);
  for (const key of Object.keys(after) as (keyof ManuscriptCounts)[]) after[key] -= before[key];
  if (many) { after.lines = 0; after.paragraphs = 0; }
  return after;
}

export default function EpisodeEditor(props: EpisodeEditorProps) {
  const { readOnly = false, inactive = false, visible = true, manualLineBreak = false, allowReadOnlyAnnotations = false } = props;
  const host = useRef<HTMLDivElement>(null), viewRef = useRef<EditorView | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const editable = !readOnly && !inactive;
  const tasks = !!props.tables;
  const { report: reportTable, controls: tableControls } = useTableTools(tasks && editable && visible);
  const annotationsEnabled = !inactive && visible && (!readOnly || allowReadOnlyAnnotations);
  const flags = useRef({ editable, inactive, visible, annotationsEnabled });
  flags.current = { editable, inactive, visible, annotationsEnabled };
  const style = normalizeEditorStyle({ ...props.typingOptions, ...props.editorStyle, fontSize: props.fontSize, lineHeight: props.lineHeight });
  const styleRef = useRef(style);
  styleRef.current = style;
  // 마지막으로 읽었거나 알린 본문. 밖에서 바뀐 본문만 편집기에 다시 넣는다.
  const lastBody = useRef(props.body);
  const pendingBody = useRef<string | null>(null);
  const encoder = useRef(createEpisodeEncoder());
  // 복잡한 Markdown은 문단 변환을 거치지 않아도 같은 편집기에서 서식을 표시하고 편집할 수 있다.
  const preserveMarkdown = useRef(false);
  const serialize = (state: EditorState) =>
    preserveMarkdown.current ? state.doc.toString() : encoder.current(state.doc.iterLines());
  const compartments = useRef({ editable: new Compartment(), attributes: new Compartment() });
  // 마지막으로 깔거나 알린 북마크 목록(같으면 다시 깔지 않는다).
  const bookmarkKey = useRef<string | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const contextSync = useRef<(() => void) | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [active, setActive] = useState<ActiveFormats>(NO_FORMATS);
  // 고른 이미지의 위치(편집기 영역 기준)와 너비. 이미지를 고르지 않았으면 null.
  const [imageTool, setImageTool] = useState<{ top: number; left: number; width: number | null } | null>(null);
  const imageToolKey = useRef("");
  const activeKey = useRef("");
  const handle = useRef(findHandle(() => viewRef.current, () => latest.current.manualLineBreak === true));
  const typing = useRef<TypingContext>({
    options: () => latest.current.typingOptions,
    manualLineBreak: () => latest.current.manualLineBreak === true,
  });
  const clipboardContext = useRef<ClipboardContext>({
    manualLineBreak: () => latest.current.manualLineBreak === true,
    copyWithBlankLines: () => latest.current.copyWithBlankLines === true,
    dividerText: () => String(styleRef.current.dividerText ?? "***"),
  });

  const editableExtension = () => [EditorState.readOnly.of(!flags.current.editable), EditorView.editable.of(flags.current.editable)];
  const attributesExtension = () => EditorView.contentAttributes.of({
    "aria-label": flags.current.inactive ? "다른 그룹 원고 본문" : "원고 본문",
    "aria-multiline": "true",
    role: "textbox",
    spellcheck: "false",
    "data-testid": flags.current.visible ? (flags.current.editable ? "manuscript" : "manuscript-readonly") : "",
  });
  const reportUndoState = (state: EditorState) => {
    const enabled = flags.current.editable && flags.current.visible;
    latest.current.onUndoStateChange?.({ canUndo: enabled && undoDepth(state) > 0, canRedo: enabled && redoDepth(state) > 0 });
  };
  const reportCursorLine = (state: EditorState) => {
    if (flags.current.visible && !flags.current.inactive)
      latest.current.onCursorLine?.(state.doc.lineAt(state.selection.main.head).number);
  };
  const reportFormats = (view: EditorView) => {
    const next = activeFormats(view), key = JSON.stringify(next);
    if (key === activeKey.current) return;
    activeKey.current = key;
    setActive(next);
  };
  // 고른 이미지 위에 크기·삭제 도구를 띄울 자리를 잰다.
  const reportImageTool = (view: EditorView) => {
    const selected = flags.current.editable ? selectedImage(view.state) : null;
    if (!selected) {
      if (imageToolKey.current) { imageToolKey.current = ""; setImageTool(null); }
      return;
    }
    view.requestMeasure({
      read: () => {
        const area = host.current?.getBoundingClientRect();
        if (!area) return null;
        const block = view.lineBlockAt(selected.from), start = view.coordsAtPos(selected.from, 1);
        return { top: view.documentTop + block.top - area.top, left: Math.max(0, (start?.left ?? area.left) - area.left), width: selected.image.width };
      },
      write: (next) => {
        const key = next ? JSON.stringify(next) : "";
        if (key === imageToolKey.current) return;
        imageToolKey.current = key;
        setImageTool(next);
      },
    });
  };
  // 저장된 북마크를 편집기에 다시 깐다.
  const loadBookmarks = () => {
    const view = viewRef.current;
    if (!view) return;
    const list = latest.current.onBookmarksChange || latest.current.bookmarks ? latest.current.bookmarks ?? [] : [];
    bookmarkKey.current = JSON.stringify(list);
    view.dispatch({ effects: setBookmarks.of(resolveBookmarks(view.state.doc, list)) });
  };
  const toggleBookmarkAt = (view: EditorView, pos: number) => {
    if (pos < 0) return;
    const added = !isBookmarked(view.state, pos);
    view.dispatch({ effects: [toggleBookmark.of(pos), ...(added ? [flashLine.of(pos)] : [])] });
  };
  // 밖에서 바뀐 본문(동기화·일괄 교정)을 달라진 구간만 바꿔 넣는다. 조합 중이면 끝난 뒤에 넣는다.
  const applyExternal = (body: string) => {
    const view = viewRef.current;
    if (!view) return;
    if (view.composing) { pendingBody.current = body; return; }
    pendingBody.current = null;
    lastBody.current = body;
    if (serialize(view.state) === body) return;
    const next = toEditText(body, latest.current.manualLineBreak === true);
    preserveMarkdown.current = !next.supported;
    const old = view.state.doc.toString(), text = next.text;
    let start = 0, endA = old.length, endB = text.length;
    while (start < endA && start < endB && old[start] === text[start]) start++;
    while (endA > start && endB > start && old[endA - 1] === text[endB - 1]) { endA--; endB--; }
    if (start === endA && start === endB) return;
    view.dispatch({
      changes: { from: start, to: endA, insert: text.slice(start, endB) },
      annotations: [externalChange.of(true), Transaction.addToHistory.of(false)],
    });
    // 바뀐 문단에 붙어 있던 북마크는 사라지므로 저장된 목록으로 다시 깐다.
    loadBookmarks();
  };

  useLayoutEffect(() => {
    if (!host.current) return;
    const { text, supported } = toEditText(latest.current.body, latest.current.manualLineBreak === true);
    preserveMarkdown.current = !supported;
    encoder.current = createEpisodeEncoder();
    lastBody.current = latest.current.body;
    pendingBody.current = null;
    bookmarkKey.current = null;
    const enter = insertParagraph(typing.current);
    const mark = (type: MarkType) => (view: EditorView) => toggleMark(view, type);
    const block = (type: BlockType) => (view: EditorView) => toggleBlock(view, type);
    const view = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: text,
        selection: readEditorSelection(latest.current.session, "episode", text.length),
        extensions: [
          history(),
          keymap.of([
            { key: "Enter", run: enter, shift: enter },
            { key: "Backspace", run: deleteBackward(typing.current) },
            { key: "Delete", run: deleteForward },
            { key: "Mod-b", run: mark("strong") },
            { key: "Mod-i", run: mark("em") },
            { key: "Mod-Shift-s", run: mark("del") },
            { key: "Mod-/", run: toggleSourceJsdocComment },
            { key: "Mod-Alt-2", run: block("heading") },
            { key: "Mod-Shift-b", run: block("quote") },
            { key: "Mod-Shift-8", run: block("bullet") },
            { key: "Mod-Shift-7", run: block("ordered") },
            ...(tasks ? [
              { key: "Mod-Shift-9", run: block("task") },
              { key: "Mod-Enter", run: (view: EditorView) => leaveTable(view) || toggleTaskChecked(view) },
              { key: "Tab", run: moveCell(1), shift: moveCell(-1) },
            ] : []),
            ...historyKeymap,
            ...defaultKeymap,
          ]),
          EditorView.lineWrapping,
          floatingBarMargins,
          placeholder("이곳에서 이야기를 시작해 보세요."),
          noteMarks((notes, event) => latest.current.onOpenNotes?.(notes, { x: event.clientX, y: event.clientY })),
          bookmarks(() => flags.current.annotationsEnabled && !!latest.current.onBookmarksChange),
          episodeDecorations(),
          taskLists.of(tasks),
          ...(tasks ? tableEditing : []),
          findHighlights,
          images((src) => latest.current.images?.resolve(src) ?? Promise.resolve(null)),
          typingAssist(typing.current),
          clipboard(clipboardContext.current),
          compartments.current.editable.of(editableExtension()),
          compartments.current.attributes.of(attributesExtension()),
          Prec.high(EditorView.domEventHandlers({
            click(event, view) {
              const href = (event.target as HTMLElement).closest<HTMLElement>(".ep-link")?.dataset.href;
              const { links, onOpenLink } = latest.current;
              if (!href || !links || !onOpenLink) return false;
              const note = noteLinkTarget(href);
              if (!note && !isRelativeDocumentLink(href)) return false;
              let quote = "";
              if (note) {
                const doc = view.state.doc, line = doc.lineAt(view.posAtDOM(event.target as HTMLElement));
                for (const text of doc.iterLines(line.number + 1)) {
                  if (text.startsWith(">") && (quote = editLineText(text).trim())) break;
                }
              }
              onOpenLink(href, quote);
              return true;
            },
            // 그림 파일을 붙여 넣거나 끌어 놓으면 작품의 assets/에 저장하고 이미지로 넣는다.
            paste: (event, view) => {
              const files = imageFiles(event.clipboardData), save = latest.current.images?.save;
              if (!files.length || !save || !flags.current.editable) return false;
              event.preventDefault();
              void saveImageFiles(files, save, (image) => insertImage(view, image));
              return true;
            },
            drop: (event, view) => {
              const files = imageFiles(event.dataTransfer), save = latest.current.images?.save;
              if (!files.length || !save || !flags.current.editable) return false;
              event.preventDefault();
              let at = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? undefined;
              void saveImageFiles(files, save, (image) => { insertImage(view, image, at); at = undefined; });
              return true;
            },
            compositionend: () => {
              // 조합 중에 미뤄 둔 외부 변경을 넣는다.
              setTimeout(() => { if (pendingBody.current !== null) applyExternal(pendingBody.current); }, 30);
              return false;
            },
          })),
          EditorView.updateListener.of((update) => {
            const external = update.transactions.some((tr) => tr.annotation(externalChange));
            if (update.docChanged) reportUndoState(update.state);
            if (update.docChanged || update.selectionSet) {
              const { anchor, head } = update.state.selection.main;
              saveEditorSelection(latest.current.session, "episode", { anchor, head });
              reportCursorLine(update.state);
              reportFormats(update.view);
              contextSync.current?.();
            }
            if (update.docChanged || update.selectionSet || update.geometryChanged) reportImageTool(update.view);
            if (tasks && (update.docChanged || update.selectionSet || update.geometryChanged || update.viewportChanged))
              reportTable(update.view);
            if (update.docChanged && flags.current.editable && !external) {
              const body = serialize(update.state);
              lastBody.current = body;
              latest.current.onChange(body, countDelta(update, latest.current.countingRules), preserveMarkdown.current);
            }
            // 북마크를 넣고 빼거나, 본문이 바뀌어 북마크 문단의 순서·글이 달라지면 알린다.
            const effects = update.transactions.flatMap((tr) => tr.effects);
            if (latest.current.onBookmarksChange && !effects.some((effect) => effect.is(setBookmarks))) {
              const toggled = effects.some((effect) => effect.is(toggleBookmark));
              const marked = update.startState.field(bookmarkField).marks.length || update.state.field(bookmarkField).marks.length;
              if (toggled || (update.docChanged && !external && marked)) {
                const list = readBookmarks(update.state), key = JSON.stringify(list);
                if (key !== bookmarkKey.current) {
                  bookmarkKey.current = key;
                  latest.current.onBookmarksChange(list);
                }
              }
            }
            if (toggledFlash(effects)) {
              clearTimeout(flashTimer.current);
              flashTimer.current = setTimeout(() => viewRef.current?.dispatch({ effects: flashLine.of(null) }), 1200);
            }
          }),
        ],
      }),
    });
    viewRef.current = view;
    // 처음 커서가 숨긴 줄머리 기호 앞에 놓이지 않게 한 번 맞춘다.
    const { anchor, head } = view.state.selection.main;
    view.dispatch({ selection: { anchor, head } });
    loadBookmarks();
    if (latest.current.notes?.length) view.dispatch({ effects: setNotes.of(latest.current.notes) });
    reportUndoState(view.state);
    reportCursorLine(view.state);
    reportFormats(view);
    // 글꼴을 늦게 불러오면 줄 높이가 달라지므로 다시 잰다.
    const remeasure = () => view.requestMeasure();
    document.fonts?.addEventListener?.("loadingdone", remeasure);
    // 키보드가 올라와 화면이 줄어들면 커서가 키보드·하단 툴바에 가리지 않게 다시 맞춘다(툴바 여백은 floatingBarMargins).
    const stopKeyboardWatch = revealCursorOnKeyboard(
      () => view.hasFocus,
      () => view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head) }),
    );
    return () => {
      document.fonts?.removeEventListener?.("loadingdone", remeasure);
      stopKeyboardWatch();
      clearTimeout(flashTimer.current);
      viewRef.current = null;
      view.destroy();
    };
  }, [props.id, tasks]);

  useLayoutEffect(() => {
    if (props.body !== lastBody.current) applyExternal(props.body);
  }, [props.body, props.revision]);

  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({ effects: [
      compartments.current.editable.reconfigure(editableExtension()),
      compartments.current.attributes.reconfigure(attributesExtension()),
    ] });
    if (!editable && view.hasFocus) view.contentDOM.blur();
    reportUndoState(view.state);
    if (visible) {
      view.requestMeasure();
      reportCursorLine(view.state);
      if (tasks) reportTable(view);
    }
    if (!visible || inactive) setMenu(null);
  }, [editable, inactive, visible]);

  const baseFont = style.fontFamily || '"Malgun Gothic", "Segoe UI", sans-serif';
  const ridiBatang = /^["']?RIDIBatang["']?\s*(?:,|$)/i.test(baseFont);
  const fontFamily = style.serifSymbols ? `"LofSerifSymbols", ${baseFont}` : baseFont;
  useLayoutEffect(() => {
    viewRef.current?.requestMeasure();
  }, [fontFamily, style.fontWeight, style.fontSize, style.lineHeight, style.letterSpacing, style.blockGap, style.indent, manualLineBreak]);

  // 문서를 열 때, 그리고 목록에서 북마크를 지우는 등 밖에서 목록이 바뀌었을 때 다시 깐다.
  const bookmarksJson = JSON.stringify(props.onBookmarksChange || props.bookmarks ? props.bookmarks ?? [] : []);
  useEffect(() => {
    if (viewRef.current && bookmarkKey.current !== bookmarksJson) loadBookmarks();
  }, [bookmarksJson, props.id]);
  // 이 원고를 인용한 메모 목록이 바뀌면 메모 표시를 다시 단다.
  const notesJson = JSON.stringify(props.notes ?? []);
  useEffect(() => {
    viewRef.current?.dispatch({ effects: setNotes.of(JSON.parse(notesJson)) });
  }, [notesJson, props.id]);
  useEffect(() => {
    const view = viewRef.current, jump = props.jumpToBookmark;
    if (!view || !jump) return;
    const pos = blockStart(view.state.doc, jump.index);
    if (pos < 0) return;
    view.dispatch({
      selection: { anchor: pos },
      effects: [EditorView.scrollIntoView(pos, { y: "center" }), flashLine.of(pos)],
    });
    view.focus();
  }, [props.jumpToBookmark?.seq, props.id]);
  useEffect(() => {
    const view = viewRef.current;
    if (view && props.reveal?.query) revealMatch(view, props.reveal.query, props.reveal.index, props.reveal.caseSensitive);
  }, [props.reveal?.seq, props.id]);

  const changeLineBreak = (manual: boolean) => {
    const view = viewRef.current, lineBreak = latest.current.lineBreak;
    if (!view || !lineBreak || !flags.current.editable) return;
    convertBlankLines(view, manual);
    lineBreak.onChange(manual);
  };
  // 파일을 골라 assets/에 저장하고 지금 커서 자리에 넣는다.
  const pickImage = async (view: EditorView) => {
    const image = await latest.current.images?.save?.();
    if (image && viewRef.current === view && flags.current.editable) insertImage(view, image);
  };
  const commands: Record<string, (view: EditorView) => unknown> = {
    image: (view) => void pickImage(view),
    undo, redo,
    enter: insertParagraph(typing.current),
    divider: insertDivider,
    heading: (view) => toggleBlock(view, "heading"),
    bold: (view) => toggleMark(view, "strong"),
    italic: (view) => toggleMark(view, "em"),
    strike: (view) => toggleMark(view, "del"),
    quote: (view) => toggleBlock(view, "quote"),
    bulletList: (view) => toggleBlock(view, "bullet"),
    orderedList: (view) => toggleBlock(view, "ordered"),
    taskList: (view) => toggleBlock(view, "task"),
    table: (view) => props.tables && insertTable(view, preserveMarkdown.current),
    comment: toggleSourceJsdocComment,
    toggleLineBreak: () => changeLineBreak(!latest.current.manualLineBreak),
  };
  const commandsRef = useRef(commands);
  commandsRef.current = commands;
  const run = (name: string, focus = true) => {
    const view = viewRef.current;
    if (!view || !flags.current.editable) return;
    commandsRef.current[name]?.(view);
    if (focus && name !== "undo" && name !== "redo") view.focus();
  };

  // 도구 막대와 모바일 입력 줄이 보내는 동작.
  useEffect(() => {
    if (!visible || inactive || !editable) return;
    const replaceSelection = (text: string, caret?: number) => {
      const view = viewRef.current;
      if (!view) return;
      const { from, to } = view.state.selection.main;
      view.dispatch({
        changes: { from, to, insert: text },
        selection: { anchor: from + (caret ?? text.length) },
        scrollIntoView: true,
        userEvent: "input",
      });
      view.focus();
    };
    const onInsert = (event: Event) => {
      const text = (event as CustomEvent<string>).detail;
      if (text) replaceSelection(text);
    };
    const onInsertPair = (event: Event) => {
      const detail = (event as CustomEvent<{ open: string; close: string }>).detail, view = viewRef.current;
      if (!view || !detail?.open || !detail?.close) return;
      const { from, to } = view.state.selection.main;
      const selected = view.state.sliceDoc(from, to);
      replaceSelection(`${detail.open}${selected}${detail.close}`, selected ? undefined : detail.open.length);
    };
    const onAction = (event: Event) => run((event as CustomEvent<string>).detail);
    window.addEventListener("lof:insert-text", onInsert);
    window.addEventListener("lof:insert-pair", onInsertPair);
    window.addEventListener("lof:editor-action", onAction);
    return () => {
      window.removeEventListener("lof:insert-text", onInsert);
      window.removeEventListener("lof:insert-pair", onInsertPair);
      window.removeEventListener("lof:editor-action", onAction);
    };
  }, [visible, inactive, editable, props.id]);

  // 모바일(Android) 커서 핸들·길게 누르기 메뉴에 편집 상태와 동작을 연결한다.
  useEffect(() => {
    if (!visible || inactive) return;
    const bridge = () => (window as any).lofAndroidEditor as
      | { setContextState?: (canBookmark: boolean, bookmarked: boolean, canQuickNote: boolean, canPaste: boolean, canComment: boolean, commented: boolean) => void }
      | undefined;
    let lastTouch: { x: number; y: number; at: number } | null = null;
    const recentTouch = (within: number) => (lastTouch && Date.now() - lastTouch.at < within ? lastTouch : null);
    const inside = () => {
      const view = viewRef.current, activeElement = document.activeElement;
      if (!view) return false;
      if (activeElement instanceof HTMLElement && (activeElement.tagName === "INPUT" || activeElement.tagName === "TEXTAREA")) return false;
      const anchor = document.getSelection()?.anchorNode;
      return view.hasFocus || (!!activeElement && view.dom.contains(activeElement)) ||
        (!!anchor && view.dom.contains(anchor)) || !!recentTouch(2500);
    };
    // 북마크·메모를 붙일 블록. 읽기 전용에서는 방금 누른 자리의 블록을 쓴다.
    const targetPos = (view: EditorView) => {
      const touch = flags.current.editable ? null : recentTouch(2500);
      const hit = touch ? view.posAtCoords({ x: touch.x, y: touch.y }) : null;
      return bookmarkTarget(view.state.doc, hit ?? view.state.selection.main.head);
    };
    let timer: ReturnType<typeof setTimeout> | undefined, lastState = "";
    const syncState = () => {
      clearTimeout(timer);
      timer = undefined;
      const native = bridge(), view = viewRef.current;
      if (!native?.setContextState || !view) return;
      const within = inside(), annotate = flags.current.annotationsEnabled && within;
      const pos = annotate && latest.current.onBookmarksChange ? targetPos(view) : -1;
      const canPaste = flags.current.editable && within;
      const state = [
        pos >= 0, pos >= 0 && isBookmarked(view.state, pos), annotate && !!latest.current.onQuickNote,
        canPaste, canPaste, canPaste && isCommented(view),
      ] as const;
      const key = state.join(",");
      // JavascriptInterface 호출은 동기식이다. 메뉴 상태가 같으면 다시 호출하지 않는다.
      if (key !== lastState) {
        native.setContextState(...state);
        lastState = key;
      }
    };
    const schedule = () => {
      if (!bridge()?.setContextState || timer !== undefined) return;
      timer = setTimeout(syncState, 80);
    };
    const pasteText = (text: string) => {
      const view = viewRef.current;
      if (!view || !flags.current.editable || !inside()) return;
      insertPlainText(view, text, latest.current.manualLineBreak === true);
      view.focus();
    };
    const contextAction = (action: string) => {
      const view = viewRef.current;
      if (!view) return;
      if (action === "comment") {
        if (!flags.current.editable || !inside()) return;
        toggleSourceJsdocComment(view);
        syncState();
        return;
      }
      if (!flags.current.annotationsEnabled) return;
      if (action === "bookmark") {
        if (!latest.current.onBookmarksChange) return;
        toggleBookmarkAt(view, targetPos(view));
        syncState();
        return;
      }
      if (action === "quickNote") {
        if (!latest.current.onQuickNote) return;
        const { from, to } = view.state.selection.main;
        const selection = document.getSelection();
        const native = selection && !selection.isCollapsed && selection.anchorNode && selection.focusNode &&
          view.dom.contains(selection.anchorNode) && view.dom.contains(selection.focusNode) ? selection.toString() : "";
        const selected = from !== to ? selectionText(view.state, from, to, clipboardContext.current) : "";
        const pos = targetPos(view);
        const block = pos >= 0 ? blockText(view.state.doc, blockAt(view.state.doc, pos)).trim() : "";
        const text = native.trim() ? native : selected.trim() ? selected : block;
        let at = {
          x: Math.max(12, Math.round((window.innerWidth - Math.min(380, window.innerWidth - 32)) / 2)),
          y: Math.max(56, Math.round(window.innerHeight * 0.14)),
        };
        if (!window.matchMedia?.("(max-width: 760px)").matches) {
          const coords = view.coordsAtPos(from);
          if (coords) at = { x: coords.left, y: coords.bottom };
        }
        setTimeout(() => latest.current.onQuickNote?.(text, at), 20);
      }
    };
    const onTouchStart = (event: TouchEvent) => {
      const view = viewRef.current, touch = event.touches[0];
      lastTouch = view && touch && event.target instanceof Node && view.dom.contains(event.target)
        ? { x: touch.clientX, y: touch.clientY, at: Date.now() } : null;
      schedule();
    };
    (window as any).__lofSyncEditorContextState = syncState;
    (window as any).__lofPasteEditorText = pasteText;
    (window as any).__lofEditorContextAction = contextAction;
    contextSync.current = schedule;
    syncState();
    document.addEventListener("selectionchange", schedule);
    document.addEventListener("focusin", schedule);
    document.addEventListener("focusout", schedule);
    document.addEventListener("touchstart", onTouchStart, { passive: true });
    return () => {
      clearTimeout(timer);
      contextSync.current = null;
      document.removeEventListener("selectionchange", schedule);
      document.removeEventListener("focusin", schedule);
      document.removeEventListener("focusout", schedule);
      document.removeEventListener("touchstart", onTouchStart);
      bridge()?.setContextState?.(false, false, false, false, false, false);
      if ((window as any).__lofSyncEditorContextState === syncState) {
        delete (window as any).__lofSyncEditorContextState;
        delete (window as any).__lofEditorContextAction;
        delete (window as any).__lofPasteEditorText;
      }
    };
  }, [visible, inactive, editable, props.id]);

  // 집필 화면의 우클릭 메뉴. 기본 메뉴 대신 잘라내기·복사·붙여넣기·북마크·메모 추가·전체 선택을 띄운다.
  const openMenu = (event: ReactMouseEvent) => {
    const view = viewRef.current;
    if (!props.contextMenu || !view) return;
    event.preventDefault();
    const { anchor, head, from, to } = view.state.selection.main;
    const selection = document.getSelection();
    // 읽기 전용에서는 편집기 선택이 따라오지 않으므로 화면에서 고른 글을 쓴다.
    const native = readOnly && selection && !selection.isCollapsed && selection.anchorNode &&
      view.dom.contains(selection.anchorNode) ? selection.toString() : "";
    const text = native || (from !== to ? selectionText(view.state, from, to, clipboardContext.current) : "");
    const selected = !!text.trim();
    const hit = from === to || readOnly ? view.posAtCoords({ x: event.clientX, y: event.clientY }) : null;
    const target = bookmarkTarget(view.state.doc, hit ?? from);
    const blockNote = target >= 0 ? blockText(view.state.doc, blockAt(view.state.doc, target)).trim() : "";
    const refocus = () => { view.dispatch({ selection: { anchor, head } }); view.focus(); };
    const paste = async () => {
      const clip = await call<{ text?: string; image?: string }>("readClipboard").catch(() => ({}) as { text?: string; image?: string });
      refocus();
      // 클립보드에 글이 있으면 붙여 넣기 규칙대로 넣고, 그림만 있으면 assets/에 저장해 이미지로 넣는다.
      if (clip.text) insertPlainText(view, clip.text, latest.current.manualLineBreak === true);
      else if (clip.image && saveImage) await addImage({ name: "image.png", data: clip.image });
    };
    const saveImage = props.images?.save;
    const addImage = async (file?: { name: string; data: string }) => {
      const image: EditorImage | null | undefined = await saveImage?.(file);
      if (image) { refocus(); insertImage(view, image); }
      else refocus();
    };
    const onQuickNote = props.onQuickNote;
    const items: MenuItem[] = [
      {
        label: "잘라내기", shortcut: "Ctrl+X", icon: <Scissors size={15} />, disabled: !editable || !selected,
        action: () => void navigator.clipboard.writeText(text).then(() => {
          refocus();
          view.dispatch({ changes: { from, to }, selection: { anchor: from }, userEvent: "delete.cut" });
        }, refocus),
      },
      {
        label: "복사", shortcut: "Ctrl+C", icon: <Copy size={15} />, disabled: !selected,
        action: () => void navigator.clipboard.writeText(text).finally(refocus),
      },
      { label: "붙여넣기", shortcut: "Ctrl+V", icon: <ClipboardPaste size={15} />, disabled: !editable, action: () => void paste() },
      "separator",
      ...(props.onBookmarksChange && target >= 0 && annotationsEnabled
        ? [{
            label: isBookmarked(view.state, target) ? "북마크 해제" : "북마크",
            icon: <BookmarkIcon size={15} />,
            action: () => { toggleBookmarkAt(view, target); refocus(); },
          }]
        : []),
      ...(onQuickNote
        ? [{
            label: "메모 추가", icon: <NotebookPen size={15} />, disabled: !annotationsEnabled,
            action: () => onQuickNote(selected ? text : blockNote, { x: event.clientX, y: event.clientY }),
          }]
        : []),
      ...(saveImage && from === to
        ? [{ label: "이미지 삽입", icon: <ImagePlus size={15} />, disabled: !editable, action: () => void addImage() }]
        : []),
      "separator",
      {
        label: "전체 선택", shortcut: "Ctrl+A", icon: <SquareDashed size={15} />,
        action: () => { view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } }); view.focus(); },
      },
    ];
    setMenu({
      x: event.clientX,
      y: event.clientY,
      items: items.filter((item, index) => item !== "separator" || (index > 0 && items[index - 1] !== "separator")),
    });
  };

  const contentVars: CSSProperties = {
    fontSize: `${style.fontSize}px`,
    lineHeight: style.lineHeight,
    fontFamily,
    fontWeight: style.fontWeight,
    letterSpacing: `${style.letterSpacing}em`,
    textAlign: style.textAlign as CSSProperties["textAlign"],
    ["--editor-font-family" as any]: fontFamily,
    ["--editor-font-size" as any]: `${style.fontSize}px`,
    ["--editor-font-weight" as any]: String(style.fontWeight),
    ["--editor-paper" as any]: style.textareaBgColor || "var(--surface)",
    ["--editor-letter-spacing" as any]: `${style.letterSpacing}em`,
    ["--editor-line-height" as any]: String(style.lineHeight),
    ["--editor-block-gap" as any]: `${manualLineBreak ? 0 : style.blockGap}em`,
    ["--editor-indent" as any]: `${style.indent}em`,
    ["--editor-text-align" as any]: style.textAlign,
    ["--editor-divider-padding-y" as any]: `${style.dividerPaddingY}em`,
    ["--editor-divider-thickness" as any]: `${style.dividerThickness}px`,
    ["--editor-divider-text" as any]: JSON.stringify(style.dividerText),
  };
  const tools = [
    { label: "실행 취소 (Ctrl+Z)", icon: Undo2, command: "undo" },
    { label: "다시 실행", icon: Redo2, command: "redo" },
    { label: "굵게", icon: Bold, command: "bold", active: active.strong },
    { label: "기울임 (Ctrl+I)", icon: Italic, command: "italic", active: active.em },
    { label: "취소선", icon: Strikethrough, command: "strike", active: active.del },
    { label: "소제목", icon: Heading2, command: "heading", active: active.heading },
    { label: "인용", icon: Quote, command: "quote", active: active.quote },
    { label: "글머리 목록", icon: List, command: "bulletList", active: active.bullet },
    { label: "번호 목록", icon: ListOrdered, command: "orderedList", active: active.ordered },
    ...(tasks ? [{ label: "체크리스트 (Ctrl+Shift+9)", icon: ListTodo, command: "taskList", active: active.task }] : []),
    ...(props.tables && !readOnly ? [{ label: "표 삽입", icon: Table2, command: "table" }] : []),
    { label: "장면 구분", icon: Minus, command: "divider" },
    { label: "주석 (Ctrl+/)", icon: MessageSquareCode, command: "comment", active: active.comment },
  ];
  return (
    <>
      <EditorFind sourceRef={handle} body={props.body} enabled={visible && !inactive} editable={editable} />
      <FormatBar inactive={inactive} visible={visible}>
        {props.onToggleSource && (
          <>
            <button type="button" aria-label="Markdown 원문 / 편집" title="Markdown 원문 / 편집" aria-pressed={false}
              onMouseDown={(event) => event.preventDefault()} onClick={props.onToggleSource}>
              <Code2 size={16} />
            </button>
            <i className="format-divider" />
          </>
        )}
        {tools.map((tool) => (
          <button key={tool.label} type="button" aria-label={tool.label}
            title={tool.command === "table" ? "표 삽입 (3행 × 3열)" : tool.label}
            disabled={tool.command === "table" && !!tableControls}
            aria-pressed={tool.active}
            className={tool.active ? "active" : ""}
            onMouseDown={(event) => event.preventDefault()} onClick={() => run(tool.command)}>
            <tool.icon size={16} />
          </button>
        ))}
        {props.onReplaceSymbols && !readOnly && (
          <button type="button" aria-label="기호 일괄 대치 (따옴표·말줄임표 교정)" title="기호 일괄 대치 (따옴표·말줄임표 교정)"
            onMouseDown={(event) => event.preventDefault()} onClick={() => { if (editable) props.onReplaceSymbols?.(); }}>
            <ArrowRightLeft size={16} />
          </button>
        )}
        {props.images?.save && !readOnly && (
          <button type="button" aria-label="이미지 삽입" title="이미지 삽입 (assets 폴더에 저장)"
            onMouseDown={(event) => event.preventDefault()} onClick={() => run("image")}>
            <ImagePlus size={16} />
          </button>
        )}
        {props.lineBreak && visible && (
          <>
            <i className="format-divider" />
            <LineBreakControl
              manual={manualLineBreak}
              def={props.lineBreak.def}
              defaultLabel={props.lineBreak.defaultLabel}
              // 본문의 빈 줄도 함께 바꾸므로, 고칠 수 없는 원고(집필 완료)에서는 바꾸지 않는다.
              disabled={readOnly}
              onChange={changeLineBreak}
            />
          </>
        )}
      </FormatBar>
      <div
        className={`editor-content episode-editor${manualLineBreak ? " manual-break" : ""}${style.pageViewEnabled ? " page-view" : ""}${props.onBookmarksChange ? " bookmarkable" : ""}`}
        data-ridi-weight={ridiBatang ? style.fontWeight : undefined}
        data-divider-style={style.dividerStyle}
        data-page-view={style.pageViewEnabled ? style.pageViewFlow : undefined}
        style={contentVars}
        onContextMenu={openMenu}
      >
        <div ref={host} className="episode-host" />
        {tableControls}
        {imageTool && editable && visible && !inactive && (
          <div className="table-tools image-tools episode-image-tools" role="toolbar" aria-label="이미지 편집"
            style={{ top: imageTool.top, left: imageTool.left }}>
            <div className="table-tools-group">
              {IMAGE_SIZES.map(([label, width]) => (
                <ImageToolButton key={label} aria-label={`이미지 크기: ${label}`} title={width ? `너비 ${width}px` : "원래 크기"}
                  className={imageTool.width === width ? "active" : ""}
                  onPress={() => { if (viewRef.current) setImageWidth(viewRef.current, width); }}>
                  <span>{label}</span>
                </ImageToolButton>
              ))}
            </div>
            <div className="table-tools-group danger">
              <ImageToolButton aria-label="이미지 삭제" title="이미지 삭제"
                onPress={() => { if (viewRef.current) deleteImage(viewRef.current); }}>
                <Trash2 size={14} />
                <span>삭제</span>
              </ImageToolButton>
            </div>
          </div>
        )}
      </div>
      {menu && createPortal(
        <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />,
        document.querySelector(".app") ?? document.body,
      )}
    </>
  );
}

// 북마크를 새로 붙여 문단을 잠깐 강조했는지.
function toggledFlash(effects: readonly { is: (type: typeof flashLine) => boolean; value: unknown }[]) {
  return effects.some((effect) => effect.is(flashLine) && effect.value !== null);
}

import { logicalDocumentPath, memoPathInSpace } from "../document-paths";
import SyncIssueBanner from "../SyncIssueBanner";
import type { OpenDocumentLink } from "../document-links";
import {
  Archive,
  ArrowDown01,
  ArrowDown10,
  Bookmark as BookmarkIcon,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  Download,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  LayoutGrid,
  Link2,
  Lock,
  MoreVertical,
  PanelLeft,
  Pencil,
  PenLine,
  Pilcrow,
  Plus,
  Search,
  SlidersHorizontal,
  StickyNote,
  TextCursorInput,
  Trash2,
  X,
} from "lucide-react";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { GoalCheck, useGoalCelebration } from "../GoalCelebration";
import { writingUnit } from "../../core/platforms.mjs";
import {
  lineBreakDefault,
  normalizeStatus,
  STATUS_LABELS,
  STATUS_SHORT,
} from "../../core/episode.mjs";
import { requiresSource } from "../../core/text.mjs";
import {
  normalizeEditorStyle,
  resolveKindPrefs,
} from "../../core/typesetting.mjs";
import BookmarkList from "../app/BookmarkList";
import { icons, labels } from "../app/document-ui";
import { episodeGroupSize, parentOfRel } from "../app/file-tree-model";
import { type Dialog } from "../app/model";
import type { LargeDocumentMode } from "../app/useLargeDocumentMode";
import TypesettingSettings from "../app/TypesettingSettings";
import type { FileTreeController } from "../app/useFileTree";
import EditorScroll, { type EditorScrollPositions } from "../EditorScroll";
import type { MenuItem } from "../ContextMenu";
import EpisodeProperties from "../EpisodeProperties";
import PlatformCount from "../PlatformCount";
import MobileSyncStatus from "./MobileSyncStatus";
import {
  call,
  type AutoSyncStatus,
  type Doc,
  type Kind,
  type Library,
  type Project,
  type WritingRules,
} from "../types";
import { workspaceKey } from "../workspace-state";
import { useUndoState } from "../useUndoState";
import useDocumentSearch from "../useDocumentSearch";
import Writer from "../Writer";
import type { QuickNoteSource } from "../QuickNote";
import MobileEditorToolbar, { MobileEditorMenuActions, MobileMoreMenu } from "./MobileEditorToolbar";
import { useLiquidGlass } from "../liquid-glass";
import {
  MobileActionSheet,
  MobileFolderPickerSheet,
  MobilePromptSheet,
  type MobileActionItem,
} from "./MobileActionSheet";
import { compareNames, useDocumentSort, useEpisodeSort } from "./useEpisodeSort";
import { useEpisodeGroupMenu } from "./useEpisodeGroupMenu";
import { useEpisodeGroups } from "./useEpisodeGroups";
import MobilePillTabs from "./MobilePillTabs";

type TreeTab = "episode" | "document";

type RightWidgetTab = "widgets" | "typesetting" | "bookmarks";

export default function MobileEditorView({
  lib,
  project,
  active,
  saveStatus,
  conflict,
  autoSync,
  syncChecking,
  syncAvailable,
  prefs,
  savePrefs,
  saveKindPrefs,
  writingRules,
  stats,
  platformChars,
  charsWithoutSpaces,
  charsWithSpaces,
  sessionCount,
  source,
  setSource,
  largeDocument,
  reveal,
  scrollPositions,
  tree,
  setArchive,
  docImages,
  attempt,
  edit,
  counterUpdate,
  manualSave,
  flush,
  syncIssue,
  retrySync,
  replaceActiveSymbols,
  openDoc,
  openLinkedDocument,
  closeDocument,
  createDoc,
  patchDoc,
  archiveDoc,
  duplicateDoc,
  copyDocManuscript,
  openBinding,
  bindDocument,
  openNoteLink,
  showHistory,
  projectMenu,
  onUpdateProjectWriting,
  setDialog,
  message,
  report,
  numberOf,
  bookmarkJump,
  setBookmarkJump,
  onQuickNote,
}: {
  lib: Library;
  project?: Project;
  active: Doc;
  saveStatus: string;
  conflict: boolean;
  autoSync: AutoSyncStatus;
  syncChecking: boolean;
  syncAvailable: boolean;
  prefs: Record<string, any>;
  savePrefs: (patch: Record<string, any>) => Promise<void>;
  saveKindPrefs: (
    kind: Kind | "document",
    patch: Record<string, any>,
  ) => Promise<void>;
  writingRules: WritingRules;
  stats: any;
  platformChars: number;
  charsWithoutSpaces: number;
  charsWithSpaces: number;
  sessionCount: number;
  source: boolean;
  setSource: React.Dispatch<React.SetStateAction<boolean>>;
  largeDocument: LargeDocumentMode;
  reveal: any;
  scrollPositions: EditorScrollPositions;
  tree: FileTreeController;
  setArchive: React.Dispatch<React.SetStateAction<boolean>>;
  docImages: (
    doc: Doc,
    editable: boolean,
  ) => {
    resolve: (src: string) => Promise<string | null>;
    save?: (
      file?: { name: string; data: string },
    ) => Promise<{ src: string; alt: string } | null>;
  };
  attempt: (fn: () => Promise<any>) => () => Promise<any>;
  edit: (patch: Partial<Doc>, markdownCopy?: boolean) => void;
  counterUpdate: (body: string, delta: any) => void;
  manualSave: () => Promise<void>;
  flush: () => Promise<void>;
  syncIssue?: string;
  retrySync: (discard?: boolean) => Promise<void>;
  replaceActiveSymbols: () => void;
  openDoc: (id: string, pinned?: boolean) => Promise<void>;
  openLinkedDocument: (id: string) => Promise<void>;
  closeDocument: () => Promise<void>;
  createDoc: (
    kind: Kind,
    opts?: { title?: string; episodeId?: string },
  ) => Promise<void>;
  patchDoc: (id: string, patch: Partial<Doc>) => Promise<void>;
  archiveDoc: (doc: Doc) => Promise<void>;
  duplicateDoc: (doc: Doc) => Promise<void>;
  copyDocManuscript: (doc: Doc, rawMarkdown?: boolean, notify?: boolean) => Promise<void>;
  openBinding: (id: string) => Promise<void>;
  bindDocument: (id: string, episodeId: string | null) => Promise<void>;
  openNoteLink: OpenDocumentLink;
  showHistory: () => Promise<void>;
  projectMenu: () => MenuItem[];
  onUpdateProjectWriting: (rules: WritingRules) => void;
  setDialog: React.Dispatch<React.SetStateAction<Dialog | null>>;
  message: (text: string, action?: { label: string; run: () => void }, duration?: number) => void;
  report: (e: any) => void;
  numberOf: (d: Doc) => any;
  bookmarkJump?: { docId: string; index: number; seq: number } | null;
  setBookmarkJump?: React.Dispatch<
    React.SetStateAction<{ docId: string; index: number; seq: number } | null>
  >;
  onQuickNote?: (source: QuickNoteSource) => void;
}) {
  const archive = tree.archive;
  // 왼쪽 파일트리 드로어 / 오른쪽 위젯 드로어 상태
  const [leftDrawerOpen, setLeftDrawerOpen] = useState(false);
  const { celebration } = useGoalCelebration();
  const reducedMotion = useReducedMotion();
  const [rightDrawerOpen, setRightDrawerOpen] = useState(false);
  const [rightTab, setRightTab] = useState<RightWidgetTab>("widgets");
  const [treeTab, setTreeTab] = useState<TreeTab>(
    active.kind === "episode" ? "episode" : "document",
  );
  const [treeFilter, setTreeFilter] = useState("");
  const documentSearch = useDocumentSearch(treeFilter, active.projectId, lib, leftDrawerOpen);
  const { sort: episodeSort, toggleSort: toggleEpisodeSort } = useEpisodeSort();
  const { sort: documentSort, toggleSort: toggleDocumentSort } = useDocumentSort();
  const [collapsedPaths, setCollapsedPaths] = useState<Record<string, boolean>>({});
  const [createMenuFolder, setCreateMenuFolder] = useState<string | null>(null);
  const [newFolderParent, setNewFolderParent] = useState<string | null>(null);
  const [renamingDoc, setRenamingDoc] = useState<Doc | null>(null);
  const [moveFolderDoc, setMoveFolderDoc] = useState<Doc | null>(null);

  // 하단 플로팅 필 툴바 우측 더보기 플로팅 팝업 & 상단 속성 작은 플로팅 팝업 상태
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [propPopup, setPropPopup] = useState<{
    x: number;
    y: number;
    align?: "left" | "center";
    drawer?: boolean;
    project?: boolean;
    compact?: boolean;
    items: Array<
      | "separator"
      | {
          label: string;
          icon?: React.ReactNode;
          badge?: string;
          checked?: boolean;
          danger?: boolean;
          disabled?: boolean;
          action: () => void;
        }
    >;
  } | null>(null);
  const propPopupWidth = propPopup?.compact ? 200 : 220;
  const [, setTypesettingKind] = useState<"episode" | "document">(
    active.kind === "episode" ? "episode" : "document",
  );

  const screenRef = useRef<HTMLDivElement>(null);
  // 원고 위에 떠 있는 상단 바의 세 섬(서랍 버튼·제목·글자 수)에 리퀴드 글라스를 건다. 기본은 꺼져 있고 설정에서 켠다.
  const topbarGlass = prefs.liquidGlassTopbar === true;
  const treeButtonRef = useRef<HTMLButtonElement>(null);
  const titleNavRef = useRef<HTMLDivElement>(null);
  const charBadgeRef = useRef<HTMLButtonElement>(null);
  useLiquidGlass(treeButtonRef, topbarGlass);
  useLiquidGlass(titleNavRef, topbarGlass);
  useLiquidGlass(charBadgeRef, topbarGlass);
  const suppressPointerUntil = useRef(0);
  // 가로 스와이프와 세로 스크롤·일반 탭을 구분한다.
  const touchRef = useRef<{
    x: number;
    y: number;
    time: number;
    ignore: boolean;
    horizontal: boolean;
  } | null>(null);

  const isProtected =
    active.kind === "episode" && normalizeStatus(active.status) === "completed";
  const kindPrefs = resolveKindPrefs(prefs, active.kind);

  // 회차의 집필 상태를 고르는 플로팅 메뉴. 열려 있는 회차는 편집 중인 원고와 함께 저장한다.
  const statusMenuItems = (doc: Doc): NonNullable<typeof propPopup>["items"] => {
    const current = normalizeStatus(doc.status);
    const pick = (status: string) => () => {
      if (status === current) return;
      const done = () => {
        if (status === "completed")
          message("원고 보호 모드로 전환되었습니다. 집필 완료된 에피소드는 편집이 제한됩니다.");
      };
      if (doc.id === active.id) {
        edit({ status });
        done();
      } else {
        attempt(async () => {
          const saving = patchDoc(doc.id, { status });
          done();
          await saving;
        })();
      }
    };
    return [
      {
        label: STATUS_LABELS.in_progress,
        icon: <PenLine size={16} />,
        checked: current === "in_progress",
        action: pick("in_progress"),
      },
      {
        label: STATUS_LABELS.revision,
        icon: <Pencil size={16} />,
        checked: current === "revision",
        action: pick("revision"),
      },
      {
        label: STATUS_LABELS.completed,
        icon: <CheckCircle2 size={16} />,
        badge: "원고 보호",
        checked: current === "completed",
        action: pick("completed"),
      },
    ];
  };

  const showStatusMenu = (doc: Doc, x: number, y: number) => {
    setPropPopup({
      x,
      y,
      align: "center",
      items: statusMenuItems(doc),
    });
  };

  const showDrawerMenu = (doc: Doc, x: number, y: number) => {
    const target = doc.id === active.id ? active : doc;
    setPropPopup({
      x,
      y,
      align: "center",
      drawer: true,
      items: [
        {
          label: "이름 변경",
          icon: <TextCursorInput size={16} />,
          action: () => setRenamingDoc(target),
        },
        ...(target.kind === "episode"
          ? ["separator" as const, ...statusMenuItems(target), "separator" as const]
          : []),
        ...(target.kind !== "episode"
          ? [{
              label: "폴더 이동",
              icon: <FolderOpen size={16} />,
              disabled: archive || !logicalDocumentPath(target.relPath).startsWith("doc/"),
              action: () => setMoveFolderDoc(target),
            }]
          : []),
        {
          label: target.archived ? "보관함에서 꺼내기" : "보관함으로 이동",
          icon: <Archive size={16} />,
          action: attempt(() => archiveDoc(target)),
        },
        {
          label: "영구 삭제",
          icon: <Trash2 size={16} />,
          danger: true,
          action: () => {
            setLeftDrawerOpen(false);
            setDialog({ type: "deleteDoc", value: target.id });
          },
        },
      ],
    });
  };

  // 회차 제목을 누르면 제목 아래에 집필 상태 메뉴를 띄운다
  const openStatusMenu = (e: React.MouseEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    showStatusMenu(active, rect.left + rect.width / 2, rect.bottom + 6);
  };

  // 드로어 문서 목록은 꾹 누르면 문서 관리 메뉴를 띄운다.
  const longPressRef = useRef<{
    timer: number;
    x: number;
    y: number;
    fired: boolean;
  } | null>(null);
  const cancelLongPress = () => {
    if (longPressRef.current) window.clearTimeout(longPressRef.current.timer);
  };
  useEffect(() => {
    return () => {
      if (longPressRef.current) window.clearTimeout(longPressRef.current.timer);
      longPressRef.current = null;
    };
  }, [leftDrawerOpen]);
  // 새 문서가 화면에 그려진 뒤 서랍을 닫는다. 먼저 닫으면 이전 본문이 밀려 들어왔다가 바뀌면서 깜빡인다.
  const [leftDrawerClosing, setLeftDrawerClosing] = useState(false);
  const drawerCloseTimer = useRef<number | undefined>(undefined);
  const drawerOpenSeq = useRef(0);
  useEffect(() => () => window.clearTimeout(drawerCloseTimer.current), []);
  const openLeftDrawer = () => {
    drawerOpenSeq.current++;
    window.clearTimeout(drawerCloseTimer.current);
    setLeftDrawerClosing(false);
    setLeftDrawerOpen(true);
  };
  const closeLeftDrawer = () => {
    window.clearTimeout(drawerCloseTimer.current);
    setLeftDrawerClosing(true);
    drawerCloseTimer.current = window.setTimeout(() => {
      setLeftDrawerOpen(false);
      setLeftDrawerClosing(false);
    }, 200);
  };
  const openFromDrawer = (id: string) => {
    const seq = ++drawerOpenSeq.current;
    if (id === active.id) {
      closeLeftDrawer();
      return;
    }
    void attempt(async () => {
      try {
        await openDoc(id, false);
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      } finally {
        if (seq === drawerOpenSeq.current) closeLeftDrawer();
      }
    })();
  };
  const drawerLongPress = (doc: Doc) => ({
    onPointerDown: (e: React.PointerEvent) => {
      cancelLongPress();
      if (!e.isPrimary || e.button !== 0) {
        longPressRef.current = null;
        return;
      }
      const press = { timer: 0, x: e.clientX, y: e.clientY, fired: false };
      press.timer = window.setTimeout(() => {
        press.fired = true;
        navigator.vibrate?.(12);
        showDrawerMenu(doc, press.x, press.y + 12);
      }, 450);
      longPressRef.current = press;
    },
    onPointerMove: (e: React.PointerEvent) => {
      const press = longPressRef.current;
      if (press && !press.fired && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) {
        cancelLongPress();
        longPressRef.current = null;
      }
    },
    onPointerUp: cancelLongPress,
    onPointerLeave: cancelLongPress,
    onPointerCancel: () => {
      cancelLongPress();
      longPressRef.current = null;
    },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });
  // 꾹 눌러 메뉴를 띄운 뒤 따라오는 클릭으로 문서가 열리지 않게 한다.
  const consumeLongPress = () => {
    const fired = !!longPressRef.current?.fired;
    longPressRef.current = null;
    return fired;
  };
  // 10만 자가 넘는 문서는 열 때 고른 편집 모드를 따른다.
  const sourceMode = source || largeDocument.sourceFor(active);
  const { undoState, onUndoStateChange } = useUndoState(`${lib.root}\n${active.id}\n${sourceMode}`);
  const norm = normalizeEditorStyle(prefs, active.kind);
  const num = numberOf(active);

  // 안드로이드 뒤로가기 시 열려 있는 드로어나 팝업/시트를 먼저 닫음
  useEffect(() => {
    (window as any).__lofEditorSubBack = () => {
      if (propPopup) {
        setPropPopup(null);
        return true;
      }
      if (renamingDoc) {
        setRenamingDoc(null);
        return true;
      }
      if (moveFolderDoc) {
        setMoveFolderDoc(null);
        return true;
      }
      if (newFolderParent !== null) {
        setNewFolderParent(null);
        return true;
      }
      if (createMenuFolder !== null) {
        setCreateMenuFolder(null);
        return true;
      }
      if (moreMenuOpen) {
        setMoreMenuOpen(false);
        return true;
      }
      if (leftDrawerOpen) {
        setLeftDrawerOpen(false);
        return true;
      }
      if (rightDrawerOpen) {
        setRightDrawerOpen(false);
        return true;
      }
      return false;
    };
    return () => {
      delete (window as any).__lofEditorSubBack;
    };
  }, [
    propPopup,
    renamingDoc,
    moveFolderDoc,
    newFolderParent,
    createMenuFolder,
    moreMenuOpen,
    leftDrawerOpen,
    rightDrawerOpen,
  ]);

  useEffect(() => {
    const screen = screenRef.current;
    if (!screen) return;
    const blurManuscript = () => {
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && screen.contains(focused) && focused.closest(".m-manuscript-sheet")) {
        focused.blur();
      }
    };
    const consumeSwipe = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      suppressPointerUntil.current = Date.now() + 650;
      blurManuscript();
    };
    const handleTouchStart = (e: TouchEvent) => {
      touchRef.current = null;
      // 다음 터치는 스와이프 뒤에 따라오는 합성 클릭과 구분한다.
      suppressPointerUntil.current = 0;
      if (e.touches.length !== 1) return;
      const target = e.target instanceof Element ? e.target : null;
      const t = e.touches[0];
      touchRef.current = {
        x: t.clientX,
        y: t.clientY,
        time: Date.now(),
        ignore: Boolean(target?.closest(
          "input, textarea, select, .tableWrapper, .table-tools, .editor-find, .m-editor-title-nav, .m-doc-scope-bar, .m-pill-tabs, .m-floating-pill-bar, .m-floating-popup-menu, .m-floating-anchor-popup",
        )),
        horizontal: false,
      };
    };
    const handleTouchMove = (e: TouchEvent) => {
      const start = touchRef.current;
      if (!start || start.ignore) return;
      if (e.touches.length !== 1) { touchRef.current = null; return; }
      const dx = Math.abs(e.touches[0].clientX - start.x);
      const dy = Math.abs(e.touches[0].clientY - start.y);
      if (!start.horizontal) {
        if (Date.now() - start.time > 650 || (dy > 12 && dy > dx)) {
          touchRef.current = null;
          return;
        }
        if (dx < 12 || dx < dy * 1.65) return;
        start.horizontal = true;
      }
      consumeSwipe(e);
    };
    const handleTouchEnd = (e: TouchEvent) => {
      const start = touchRef.current;
      touchRef.current = null;
      if (!start || start.ignore || e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - start.x;
      const dy = e.changedTouches[0].clientY - start.y;
      const swipe = Date.now() - start.time <= 650 && Math.abs(dx) >= 56 && Math.abs(dx) >= Math.abs(dy) * 1.65;
      if (start.horizontal || swipe) consumeSwipe(e);
      if (!swipe) return;
      if (dx > 0) {
        if (rightDrawerOpen) setRightDrawerOpen(false);
        else if (!leftDrawerOpen || leftDrawerClosing) {
          setTreeTab(active.kind === "episode" ? "episode" : "document");
          openLeftDrawer();
        }
      } else {
        if (leftDrawerOpen) setLeftDrawerOpen(false);
        else if (!rightDrawerOpen) setRightDrawerOpen(true);
      }
    };
    const handleTouchCancel = () => { touchRef.current = null; };
    const suppressSyntheticPointer = (e: MouseEvent) => {
      if (e.detail === 0 || Date.now() >= suppressPointerUntil.current) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const handleFocus = () => {
      if (leftDrawerOpen || rightDrawerOpen || Date.now() < suppressPointerUntil.current) blurManuscript();
    };
    if (leftDrawerOpen || rightDrawerOpen) blurManuscript();
    // React의 터치 리스너는 passive이므로 기본 동작을 취소할 수 있는 네이티브 리스너를 쓴다.
    const options = { capture: true, passive: false };
    screen.addEventListener("touchstart", handleTouchStart, options);
    screen.addEventListener("touchmove", handleTouchMove, options);
    screen.addEventListener("touchend", handleTouchEnd, options);
    screen.addEventListener("touchcancel", handleTouchCancel, true);
    screen.addEventListener("mousedown", suppressSyntheticPointer, true);
    screen.addEventListener("click", suppressSyntheticPointer, true);
    screen.addEventListener("focusin", handleFocus, true);
    return () => {
      touchRef.current = null;
      screen.removeEventListener("touchstart", handleTouchStart, true);
      screen.removeEventListener("touchmove", handleTouchMove, true);
      screen.removeEventListener("touchend", handleTouchEnd, true);
      screen.removeEventListener("touchcancel", handleTouchCancel, true);
      screen.removeEventListener("mousedown", suppressSyntheticPointer, true);
      screen.removeEventListener("click", suppressSyntheticPointer, true);
      screen.removeEventListener("focusin", handleFocus, true);
    };
  }, [active.id, active.kind, leftDrawerOpen, rightDrawerOpen]);

  // 프로젝트 내 문서 분류 (왼쪽 파일트리 & 오른쪽 위젯 공용)
  const projectDocs = useMemo(
    () =>
      lib.documents.filter(
        (d) => d.projectId === active.projectId && !!d.archived === archive,
      ),
    [lib.documents, active.projectId, archive],
  );

  const episodes = useMemo(
    () => projectDocs.filter((d) => d.kind === "episode"),
    [projectDocs],
  );
  const docItems = useMemo(
    () => projectDocs.filter((d) => d.kind === "plot" || d.kind === "memo")
      .sort((a, b) => compareNames(a.title || "제목 없음", b.title || "제목 없음", documentSort)),
    [projectDocs, documentSort],
  );
  const { isGroupOpen, toggleGroup, setGroups } = useEpisodeGroups(lib.root, active.projectId, archive);
  const episodeGroup = episodeGroupSize(prefs.episodeGroupSize);
  const episodeGroupMenu = useEpisodeGroupMenu((open) => setGroups(Array.from({ length: Math.ceil(episodes.length / episodeGroup) }, (_, i) => i * episodeGroup), open));
  const filteredEpisodes = (episodeSort === "desc" ? [...episodes].reverse() : episodes)
    .filter(ep => documentSearch.matches(ep.id === active.id ? active : ep, numberOf(ep)));

  // 상단 제목 표시줄의 < > 버튼과 좌우 슬라이드로 이전·다음 회차를 연다.
  const episodeIndex = episodes.findIndex((ep) => ep.id === active.id);
  const prevEpisode = episodeIndex > 0 ? episodes[episodeIndex - 1] : undefined;
  const nextEpisode =
    episodeIndex >= 0 ? episodes[episodeIndex + 1] : undefined;
  const openSibling = (doc?: Doc) => {
    if (doc) attempt(() => openDoc(doc.id, false))();
  };
  const titleTouchRef = useRef<{ x: number; y: number } | null>(null);
  const handleTitleTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    titleTouchRef.current =
      e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
  };
  const handleTitleTouchEnd = (e: React.TouchEvent) => {
    const start = titleTouchRef.current;
    titleTouchRef.current = null;
    if (!start || active.kind !== "episode" || e.changedTouches.length !== 1) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    // 왼쪽으로 밀면 다음 회차, 오른쪽으로 밀면 이전 회차
    openSibling(dx < 0 ? nextEpisode : prevEpisode);
  };

  // 문서 폴더 경로는 doc/ 아래 기준이라 문서 경로에서도 doc/를 떼고 비교한다.
  const docFolderOf = (d: Doc) =>
    parentOfRel(memoPathInSpace(d.relPath));

  const allFolders = useMemo(() => {
    const set = new Set<string>(
      tree.memoEntries
        .filter((e) => e.type === "folder" && !!e.archived === archive)
        .map((e) => e.path),
    );
    for (const d of docItems) {
      const f = docFolderOf(d);
      if (f) {
        const parts = f.split("/");
        let acc = "";
        for (const p of parts) {
          acc = acc ? `${acc}/${p}` : p;
          set.add(acc);
        }
      }
    }
    return Array.from(set).sort((a, b) => compareNames(a, b, documentSort));
  }, [tree.memoEntries, docItems, documentSort, archive]);

  const moveDrawerDocument = async (doc: Doc, folder: string) => {
    if (!logicalDocumentPath(doc.relPath).startsWith("doc/") || docFolderOf(doc) === folder) return;
    await tree.moveDocPaths([memoPathInSpace(doc.relPath)], folder);
    if (folder) {
      setCollapsedPaths((previous) => {
        const next = { ...previous };
        let path = "";
        for (const part of folder.split("/")) {
          path = path ? `${path}/${part}` : part;
          next[path] = false;
        }
        return next;
      });
    }
    message(folder ? `'${folder}' 폴더로 이동했습니다.` : "최상위 위치로 이동했습니다.");
  };

  const toggleFolder = (path: string) => {
    setCollapsedPaths((prev) => ({ ...prev, [path]: !prev[path] }));
  };

  // 현재 회차에 연결된 플롯/메모 (오른쪽 위젯 보드용)
  const boundEpisode = useMemo(
    () =>
      active.kind === "episode"
        ? active
        : active.episodeId
          ? episodes.find((ep) => ep.id === active.episodeId)
          : undefined,
    [active, episodes],
  );

  const linkedPlots = useMemo(
    () =>
      active.kind === "episode"
        ? docItems.filter(
            (d) => d.kind === "plot" && d.episodeId === active.id,
          )
        : [],
    [active, docItems],
  );

  const linkedMemos = useMemo(
    () =>
      active.kind === "episode"
        ? docItems.filter(
            (d) => d.kind === "memo" && d.episodeId === active.id,
          )
        : [],
    [active, docItems],
  );

  const createMenuItems: MobileActionItem[] =
    createMenuFolder !== null
      ? [
          {
            label: "새 플롯 문서",
            icon: <FileText size={18} />,
            action: attempt(async () => {
              const target = createMenuFolder;
              setCreateMenuFolder(null);
              await tree.addDocFile(target, "plot");
              closeLeftDrawer();
            }),
          },
          {
            label: "새 메모 문서",
            icon: <StickyNote size={18} />,
            action: attempt(async () => {
              const target = createMenuFolder;
              setCreateMenuFolder(null);
              await tree.addDocFile(target, "memo");
              closeLeftDrawer();
            }),
          },
          "separator",
          {
            label: "새 폴더 만들기",
            icon: <FolderPlus size={18} />,
            action: () => {
              const target = createMenuFolder;
              setCreateMenuFolder(null);
              setNewFolderParent(target);
            },
          },
        ]
      : [];

  // 왼쪽 드로어 내부 문서 트리 재귀 렌더링
  const renderDrawerDocTree = (
    parentPath: string,
    depth: number,
  ): React.ReactNode => {
    const childFolders = allFolders.filter((f) => {
      const idx = f.lastIndexOf("/");
      const parent = idx >= 0 ? f.slice(0, idx) : "";
      return parent === parentPath;
    });

    const childDocs = docItems.filter((d) => docFolderOf(d) === parentPath);

    return (
      <>
        {childFolders.map((folderPath) => {
          const name = folderPath.split("/").pop() || folderPath;
          const isCollapsed = Boolean(collapsedPaths[folderPath]);
          const countInFolder = docItems.filter((d) => {
            const f = docFolderOf(d);
            return f === folderPath || f.startsWith(`${folderPath}/`);
          }).length;

          return (
            <div key={`folder:${folderPath}`} className="m-tree-node">
              <div className="m-tree-row m-tree-folder">
                <button
                  type="button"
                  className="m-tree-row-main"
                  onClick={() => toggleFolder(folderPath)}
                >
                  <span className="m-tree-chevron">
                    {isCollapsed ? (
                      <ChevronRight size={15} />
                    ) : (
                      <ChevronDown size={15} />
                    )}
                  </span>
                  <span className="m-tree-icon folder">
                    {isCollapsed ? (
                      <Folder size={16} />
                    ) : (
                      <FolderOpen size={16} />
                    )}
                  </span>
                  <span className="m-tree-label">{name}</span>
                  {countInFolder > 0 && (
                    <span className="m-tree-count">{countInFolder}</span>
                  )}
                </button>
                {!archive && <button
                  type="button"
                  className="m-tree-action-btn"
                  aria-label={`${name} 폴더에 추가`}
                  onClick={() => setCreateMenuFolder(folderPath)}
                >
                  <Plus size={15} />
                </button>}
              </div>
              {!isCollapsed && (
                <div className="m-tree-children">
                  {renderDrawerDocTree(folderPath, depth + 1)}
                </div>
              )}
            </div>
          );
        })}

        {childDocs.map((d) => {
          const isCur = d.id === active.id;
          const isPlot = d.kind === "plot";
          const Icon = icons[d.kind];
          return (
            <div
              key={d.id}
              className={`m-tree-row m-doc-tree-item ${isCur ? "active" : ""}`}
            >
              <button
                type="button"
                className="m-tree-row-main"
                {...drawerLongPress(d)}
                onClick={() => {
                  if (consumeLongPress()) return;
                  openFromDrawer(d.id);
                }}
              >
                <span className={`m-tree-icon ${isPlot ? "plot" : "memo"}`}>
                  <Icon size={16} />
                </span>
                <span className="m-tree-label">{d.title || "제목 없음"}</span>
                <span className={`m-tree-kind-tag ${isPlot ? "plot" : "memo"}`}>
                  {isPlot ? "플롯" : "메모"}
                </span>
              </button>
            </div>
          );
        })}
      </>
    );
  };

  const renderDrawerEpisode = (ep: Doc) => {
    const isCur = ep.id === active.id;
    const n = numberOf(ep);
    const st = normalizeStatus(isCur ? active.status : ep.status);
    return (
      <div key={ep.id} className={`m-tree-row m-episode-row ${isCur ? "active" : ""}`}>
        <button
          type="button"
          className="m-tree-row-main"
          {...drawerLongPress(ep)}
          onClick={() => {
            if (consumeLongPress()) return;
            openFromDrawer(ep.id);
          }}
        >
          <span className={`m-ep-pill ${/^\d/.test(String(n)) ? "" : "named"}`}>{n}</span>
          <span className="m-tree-label">{ep.title || "제목 없음"}</span>
          {st !== "in_progress" && (
            <span className={`m-status-dot-badge ${st === "completed" ? "completed" : ""}`}>
              {STATUS_SHORT[st]}
            </span>
          )}
          <span className="m-tree-meta">
            {(ep.platformCharacters ?? ep.characters ?? 0).toLocaleString()}{writingUnit(writingRules)}
          </span>
        </button>
      </div>
    );
  };

  const goalReached = active.kind === "episode" && !!stats && writingRules.goal > 0 && platformChars >= writingRules.goal;
  const charCountLabel =
    active.kind === "episode"
      ? `${stats ? platformChars.toLocaleString() : "…"}${writingUnit(writingRules)}`
      : `${stats ? charsWithoutSpaces.toLocaleString() : "…"}자`;

  return (
    <div
      className={`m-screen m-editor-screen${leftDrawerClosing ? " m-drawer-closing" : leftDrawerOpen ? " m-drawer-push-left" : rightDrawerOpen ? " m-drawer-push-right" : ""}`}
      ref={screenRef}
    >
      {/* 심플하고 깔끔한 상단 헤더 */}
      <header className="m-topbar m-editor-topbar">
        <div className="m-editor-topbar-left">
          <button
            ref={treeButtonRef}
            type="button"
            className="m-icon-btn"
            aria-label="파일 트리 열기 (왼쪽에서 슬라이드)"
            title="파일 트리"
            onClick={() => {
              setTreeTab(active.kind === "episode" ? "episode" : "document");
              openLeftDrawer();
            }}
          >
            <PanelLeft size={19} />
          </button>
        </div>

        <div
          ref={titleNavRef}
          className="m-editor-title-nav"
          onTouchStart={handleTitleTouchStart}
          onTouchEnd={handleTitleTouchEnd}
        >
          {active.kind === "episode" && (
            <button
              type="button"
              className="m-title-nav-btn"
              aria-label="이전 회차"
              disabled={!prevEpisode}
              onClick={() => openSibling(prevEpisode)}
            >
              <ChevronLeft size={18} />
            </button>
          )}
          {active.kind === "episode" ? (
            <button
              type="button"
              className="m-editor-title-label m-editor-title-status-btn"
              aria-label={`집필 상태 변경 (현재 ${STATUS_LABELS[normalizeStatus(active.status)]})`}
              onClick={openStatusMenu}
            >
              <span
                className={`m-save-dot ${saveStatus === "저장됨" ? "saved" : "pending"}`}
                title={saveStatus}
              />
              <span className="m-editor-doc-title">
                {active.title || "제목 없음"}
              </span>
              {isProtected && (
                <Lock size={13} className="m-editor-title-lock" aria-hidden />
              )}
            </button>
          ) : (
            <span className="m-editor-title-label">
              <span
                className={`m-save-dot ${saveStatus === "저장됨" ? "saved" : "pending"}`}
                title={saveStatus}
              />
              <span className="m-editor-doc-title">
                {active.title || "제목 없음"}
              </span>
            </span>
          )}
          {active.kind === "episode" && (
            <button
              type="button"
              className="m-title-nav-btn"
              aria-label="다음 회차"
              disabled={!nextEpisode}
              onClick={() => openSibling(nextEpisode)}
            >
              <ChevronRight size={18} />
            </button>
          )}
        </div>

        <div className="m-topbar-actions">
          <button
            ref={charBadgeRef}
            type="button"
            className="m-char-badge-btn"
            aria-label={`${goalReached ? "목표 분량 달성 · " : ""}${charCountLabel} · 글자 수 및 위젯 보드 열기 (오른쪽에서 슬라이드)`}
            title={goalReached ? "목표 분량 달성 · 위젯 보드" : "위젯 보드"}
            onClick={() => {
              setRightTab("widgets");
              setRightDrawerOpen(true);
            }}
          >
            <span className="m-char-badge-label">{charCountLabel}</span>
            <span className="m-char-badge-icon">
              <AnimatePresence initial={false}>
                <motion.span key={celebration ? "check" : "grid"} className="m-char-badge-icon-item"
                  initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.5, rotate: celebration ? -30 : 30 }}
                  animate={{ opacity: 1, scale: 1, rotate: 0 }}
                  exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.5 }}
                  transition={{ duration: reducedMotion ? 0.15 : 0.35, ease: "easeOut" }}>
                  {celebration ? <GoalCheck animate /> : <LayoutGrid size={17} />}
                </motion.span>
              </AnimatePresence>
            </span>
          </button>
          {!!celebration && <span className="goal-announcement" role="status">목표 분량을 달성했습니다.</span>}
        </div>
      </header>

      {/* 충돌 배너 */}
      {(syncIssue || conflict) && <SyncIssueBanner issue={syncIssue || "다른 곳에서 바뀐 원고와 이 기기의 임시본을 정리합니다."} retry={retrySync} />}

      <MobileSyncStatus status={autoSync} checking={syncChecking} available={syncAvailable} editing={saveStatus !== "저장됨"} />

      {/* 본문 에디터 스크롤 영역 */}
      <EditorScroll
        key={active.id}
        documentId={`mobile\n${active.id}`}
        scope={workspaceKey(lib.root, active.projectId)}
        positions={scrollPositions}
        visible={true}
        interrupt={Math.max(reveal?.docId === active.id ? reveal.seq : 0, bookmarkJump?.docId === active.id ? bookmarkJump.seq : 0)}
      >
        <article
          className="m-manuscript-sheet"
          style={{
            backgroundColor: norm.textareaBgColor || undefined,
            color: norm.editorTextColor || undefined,
          }}
        >
          <div className="m-manuscript-head-meta">
            <span className="m-doc-kind-label">
              {labels[active.kind]} · {num}
            </span>
          </div>

          <input
            type="text"
            className="m-document-title-input"
            aria-label="문서 제목"
            spellCheck={false}
            value={active.title}
            placeholder="제목을 입력해 주세요"
            readOnly={isProtected}
            onChange={(e) => {
              if (!isProtected) edit({ title: e.target.value });
            }}
          />

          <EpisodeProperties
            propertyPresets={prefs.propertyPresets}
            onSavePresets={(propertyPresets) => savePrefs({ propertyPresets })}
            favoriteTags={prefs.favoriteTags}
            key={active.id}
            doc={active}
            open={!!prefs.episodeInfoOpen}
            onToggle={() =>
              savePrefs({ episodeInfoOpen: !prefs.episodeInfoOpen }).catch(
                report,
              )
            }
            onEdit={(patch) => edit(patch)}
            onMenu={(rect, items) => {
              setPropPopup({
                x: rect.left,
                y: rect.bottom + 6,
                align: "left",
                compact: true,
                items: items.map((item: any) =>
                  item === "separator"
                    ? "separator"
                    : {
                        label: item.label,
                        icon: item.icon,
                        badge: item.badge,
                        checked: item.checked,
                        danger: item.danger,
                        disabled: item.disabled,
                        action: item.action || (() => {}),
                      },
                ),
              });
            }}
            onNotice={message}
            boundEpisode={boundEpisode}
            onBind={attempt(() => openBinding(active.id))}
            onUnbind={attempt(() => bindDocument(active.id, null))}
            onOpenBound={
              active.episodeId
                ? attempt(() => openLinkedDocument(active.episodeId!))
                : undefined
            }
          />

          <Writer
            key="mobile-writer"
            readOnly={isProtected}
            allowReadOnlyAnnotations={true}
            onUndoStateChange={onUndoStateChange}
            inactive={false}
            visible={true}
            manualLineBreak={!!active.manualLineBreak}
            copyWithBlankLines={prefs.copyWithBlankLines === true}
            id={active.id}
            session={{ scope: workspaceKey(lib.root, active.projectId), documentId: `mobile\n${active.id}` }}
            revision={active.revision}
            body={active.body}
            tables={active.kind === "memo" || active.kind === "plot"}
            reveal={reveal?.docId === active.id ? reveal : null}
            countingRules={writingRules}
            onChange={(body, delta, markdownCopy) => {
              counterUpdate(body, delta);
              edit({ body }, markdownCopy);
            }}
            fontSize={norm.fontSize}
            lineHeight={norm.lineHeight}
            source={sourceMode}
            typingOptions={{
              autoCloseQuotes: prefs.autoCloseQuotes,
              autoCloseBrackets: prefs.autoCloseBrackets,
              smartBrackets: prefs.smartBrackets,
              autoSymbolReplacement: prefs.autoSymbolReplacement,
              autoDividerReplacement: prefs.autoDividerReplacement,
              quoteStyle: prefs.quoteStyle,
              textReplacements: prefs.textReplacements,
            }}
            editorStyle={kindPrefs}
            onReplaceSymbols={replaceActiveSymbols}
            lineBreak={{
              def:
                active.kind === "episode"
                  ? lineBreakDefault(project, prefs.defaultManualLineBreak)
                  : false,
              defaultLabel:
                active.kind === "episode" ? "새 에피소드 기본값" : "기본값",
              onChange: (manualLineBreak) => edit({ manualLineBreak }),
            }}
            bookmarks={active.bookmarks}
            onBookmarksChange={(bookmarks) => edit({ bookmarks })}
            jumpToBookmark={
              bookmarkJump?.docId === active.id ? bookmarkJump : null
            }
            onQuickNote={
              onQuickNote
                ? (text, at) =>
                    onQuickNote({
                      projectId: active.projectId,
                      docId: active.id,
                      title:
                        active.kind === "episode" && numberOf(active)
                          ? `${numberOf(active)}. ${active.title || "제목 없음"}`
                          : active.title,
                      text,
                      episodeId:
                        active.kind === "episode"
                          ? active.id
                          : active.episodeId || undefined,
                      at,
                    })
                : undefined
            }
            links={active.kind === "memo" || active.kind === "plot"}
            onOpenLink={(href, quote) =>
              attempt(() => openNoteLink(href, quote, { projectId: active.projectId, docPath: active.relPath || "" }))()
            }
            notes={undefined}
            onOpenNotes={undefined}
            contextMenu={false}
            images={docImages(active, !isProtected)}
          />
          <div className="end-marker">✧</div>
        </article>
      </EditorScroll>

      <MobileEditorToolbar
        taskList={active.kind !== "episode"}
        canUndo={undoState.canUndo}
        canRedo={undoState.canRedo}
        disabled={isProtected}
        saveDisabled={saveStatus === "저장됨" || saveStatus === "저장 중"}
        moreOpen={moreMenuOpen}
        onToggleMore={() => setMoreMenuOpen((open) => !open)}
        onHistory={attempt(showHistory)}
        onSave={() => void manualSave().then(() => message("저장했습니다.", undefined, 1500)).catch(report)}
        onCopy={attempt(() =>
          copyDocManuscript(
            active,
            sourceMode || requiresSource(active.body),
            false,
          ),
        )}
        onAddPlot={() => {
          const epId =
            active.kind === "episode" ? active.id : active.episodeId;
          attempt(() =>
            createDoc("plot", epId ? { episodeId: epId } : undefined),
          )();
        }}
        onAddMemo={() => {
          const epId =
            active.kind === "episode" ? active.id : active.episodeId;
          attempt(() =>
            createDoc("memo", epId ? { episodeId: epId } : undefined),
          )();
        }}
      />

      {/* 하단 툴바 우측 더보기(⋮) 플로팅 팝업 메뉴 */}
      {moreMenuOpen && (
        <div
          className="m-floating-popup-backdrop"
          onClick={() => setMoreMenuOpen(false)}
          role="presentation"
        >
          <MobileMoreMenu label="편집 및 원고 더보기 메뉴">
            <MobileEditorMenuActions
              disabled={isProtected}
              tables={active.kind === "memo" || active.kind === "plot"}
              manualLineBreak={!!active.manualLineBreak}
              onReplaceSymbols={replaceActiveSymbols}
              onClose={() => setMoreMenuOpen(false)}
            />

            <div className="m-floating-popup-divider" />

            <div className="m-floating-popup-section">
              <button
                type="button"
                className="m-floating-popup-item"
                role="menuitem"
                onClick={() => {
                  setMoreMenuOpen(false);
                  if (sourceMode) {
                    setSource(false);
                    largeDocument.choose(active.id, false);
                  } else setSource(true);
                }}
              >
                <Code2 size={16} />
                <span>
                  {sourceMode ? "일반 편집 모드로 전환" : "Markdown 원문 편집"}
                </span>
              </button>

              <button
                type="button"
                className="m-floating-popup-item"
                role="menuitem"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setDialog({ type: "exportDocument", value: active.id });
                }}
              >
                <Download size={16} />
                <span>내보내기</span>
              </button>
              <button
                type="button"
                className="m-floating-popup-item"
                role="menuitem"
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => {
                  setMoreMenuOpen(false);
                  attempt(closeDocument)();
                }}
              >
                <X size={16} />
                <span>문서 닫기</span>
              </button>
            </div>

            <div className="m-floating-popup-divider" />

            <div className="m-floating-popup-section">
              <button
                type="button"
                className="m-floating-popup-item"
                role="menuitem"
                onClick={() => {
                  setMoreMenuOpen(false);
                  attempt(() => archiveDoc(active))();
                }}
              >
                <Archive size={16} />
                <span>
                  {active.archived ? "보관함에서 꺼내기" : "보관함으로 이동"}
                </span>
              </button>

              <button
                type="button"
                className="m-floating-popup-item danger"
                role="menuitem"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setDialog({ type: "deleteDoc", value: active.id });
                }}
              >
                <Trash2 size={16} />
                <span>영구 삭제</span>
              </button>
            </div>
          </MobileMoreMenu>
        </div>
      )}

      {/* 1. 왼쪽 슬라이드 드로어: 파일트리 (에피소드 / 문서 2탭 + Obsidian/Notion 트리) */}
      {leftDrawerOpen && (
        <div
          className={`m-drawer-backdrop${leftDrawerClosing ? " closing" : ""}`}
          onClick={() => setLeftDrawerOpen(false)}
          role="presentation"
        >
          <aside
            className={`m-slide-drawer left${leftDrawerClosing ? " closing" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-label={archive ? "보관함 파일 트리" : "파일 트리"}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="m-drawer-header">
              <div className="m-drawer-title-group">
                <button
                  type="button"
                  className="m-drawer-title-btn"
                  aria-label="작품 및 서재 메뉴"
                  aria-haspopup="menu"
                  aria-expanded={propPopup?.project === true}
                  onClick={(event) => {
                    const rect = event.currentTarget.getBoundingClientRect();
                    setPropPopup({
                      x: rect.left,
                      y: rect.bottom + 8,
                      project: true,
                      items: projectMenu().map(item => item === "separator" ? item : {
                        ...item,
                        action: () => {
                          setLeftDrawerOpen(false);
                          item.action();
                        },
                      }),
                    });
                  }}
                >
                  <ChevronDown size={18} aria-hidden="true" style={{ flexShrink: 0 }} />
                  <strong>{project?.title || "제목 없는 작품"}</strong>
                </button>
                {archive && <small>보관함</small>}
              </div>
              <button
                type="button"
                className="m-icon-btn"
                aria-label="파일 트리 닫기"
                onClick={() => setLeftDrawerOpen(false)}
              >
                <X size={19} />
              </button>
            </div>

            <div className="m-drawer-controls">
              <MobilePillTabs<TreeTab>
                value={treeTab}
                label="파일 트리 분류"
                onChange={setTreeTab}
                items={[
                  { value: "episode", label: "에피소드", icon: <BookOpen size={14} />, count: episodes.length },
                  { value: "document", label: "문서", icon: <FileText size={14} />, count: docItems.length },
                ]}
              />

              <div className="m-modern-toolbar">
                <div className="m-soft-search">
                  <Search size={14} className="m-filter-icon" />
                  <input
                    type="search"
                    className="m-filter-input"
                    placeholder="제목·내용·#태그 검색..."
                    aria-label="제목·내용·태그 검색"
                    value={treeFilter}
                    onChange={(e) => setTreeFilter(e.target.value)}
                  />
                  {treeFilter && (
                    <button
                      type="button"
                      className="m-filter-clear"
                      onClick={() => setTreeFilter("")}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  className="m-sort-btn"
                  aria-label="보관함 보기"
                  aria-pressed={archive}
                  title={archive ? "일반 목록 보기" : "보관함 보기"}
                  onClick={() => setArchive((previous) => !previous)}
                >
                  <Archive size={16} />
                </button>
                <button
                    type="button"
                    className="m-sort-btn"
                    aria-label={(treeTab === "episode" ? episodeSort : documentSort) === "asc" ? "오름차순 정렬" : "내림차순 정렬"}
                    title={(treeTab === "episode" ? episodeSort : documentSort) === "asc" ? "오름차순 정렬" : "내림차순 정렬"}
                    onClick={treeTab === "episode" ? toggleEpisodeSort : toggleDocumentSort}
                  >
                    {(treeTab === "episode" ? episodeSort : documentSort) === "asc" ? (
                      <ArrowDown01 size={16} />
                    ) : (
                      <ArrowDown10 size={16} />
                    )}
                </button>
              </div>
            </div>

            <div className="m-drawer-body m-tree-scroll">
              {(documentSearch.pending || documentSearch.error) && (
                <p className="document-search-status" role="status">
                  {documentSearch.error || "본문 검색 중..."}
                </p>
              )}
              {treeTab === "episode" ? (
                <div className="m-tree-container">
                  {!treeFilter.trim() && episodes.length > episodeGroup
                    ? Array.from({ length: Math.ceil(episodes.length / episodeGroup) }, (_, group) => group * episodeGroup)
                      .sort((a, b) => episodeSort === "desc" ? b - a : a - b)
                      .map((start) => {
                        const group = episodes.slice(start, start + episodeGroup);
                        const items = episodeSort === "desc" ? [...group].reverse() : group;
                        const isOpen = isGroupOpen(start);
                        return (
                          <div key={start} className="m-tree-node">
                            <div className="m-tree-row m-tree-folder">
                              <button
                                type="button"
                                className="m-tree-row-main"
                                aria-expanded={isOpen}
                                {...episodeGroupMenu.bind(() => toggleGroup(start))}
                              >
                                <span className="m-tree-chevron">
                                  {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                                </span>
                                <span className="m-tree-label">
                                  {episodeSort === "desc"
                                    ? `${start + items.length} – ${start + 1}화`
                                    : `${start + 1} – ${start + items.length}화`}
                                </span>
                                <span className="m-tree-count">{items.length}</span>
                              </button>
                            </div>
                            {isOpen && <div className="m-tree-children">{items.map(renderDrawerEpisode)}</div>}
                          </div>
                        );
                      })
                    : filteredEpisodes.map(renderDrawerEpisode)}
                </div>
              ) : (
                <div className="m-tree-container">
                  {treeFilter.trim()
                    ? docItems
                        .filter(d => documentSearch.matches(d.id === active.id ? active : d))
                        .map((d) => {
                          const isCur = d.id === active.id;
                          const isPlot = d.kind === "plot";
                          const Icon = icons[d.kind];
                          return (
                            <div
                              key={d.id}
                              className={`m-tree-row m-doc-tree-item ${isCur ? "active" : ""}`}
                            >
                              <button
                                type="button"
                                className="m-tree-row-main"
                                {...drawerLongPress(d)}
                                onClick={() => {
                                  if (consumeLongPress()) return;
                                  openFromDrawer(d.id);
                                }}
                              >
                                <span
                                  className={`m-tree-icon ${isPlot ? "plot" : "memo"}`}
                                >
                                  <Icon size={16} />
                                </span>
                                <span className="m-tree-label">
                                  {d.title || "제목 없음"}
                                </span>
                                <span
                                  className={`m-tree-kind-tag ${isPlot ? "plot" : "memo"}`}
                                >
                                  {isPlot ? "플롯" : "메모"}
                                </span>
                              </button>
                            </div>
                          );
                        })
                    : renderDrawerDocTree("", 0)}
                </div>
              )}
            </div>

            {!archive && <div className="m-drawer-footer">
              {treeTab === "episode" ? (
                <button
                  type="button"
                  className="m-btn-primary m-tree-add-btn"
                  onClick={() => {
                    setLeftDrawerOpen(false);
                    attempt(() => createDoc("episode"))();
                  }}
                >
                  <Plus size={17} />
                  <span>새 에피소드</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="m-btn-primary m-tree-add-btn"
                  onClick={() => setCreateMenuFolder("")}
                >
                  <Plus size={17} />
                  <span>추가</span>
                </button>
              )}
            </div>}
          </aside>
        </div>
      )}

      {/* 2. 오른쪽 슬라이드 드로어: 위젯 영역 (원고 통계 / 연결된 플롯·메모 / 문서 속성 / 조판 / 북마크) */}
      {rightDrawerOpen && (
        <div
          className="m-drawer-backdrop"
          onClick={() => setRightDrawerOpen(false)}
          role="presentation"
        >
          <aside
            className="m-slide-drawer right"
            role="dialog"
            aria-modal="true"
            aria-label="위젯 보드"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="m-drawer-header">
              <div className="m-drawer-title-group">
                <strong>위젯 보드</strong>
                <small>
                  공백·줄바꿈 포함 {charsWithSpaces.toLocaleString()}자 · 공백 제외{" "}
                  {charsWithoutSpaces.toLocaleString()}자
                </small>
              </div>
              <button
                type="button"
                className="m-icon-btn"
                aria-label="위젯 보드 닫기"
                onClick={() => setRightDrawerOpen(false)}
              >
                <X size={19} />
              </button>
            </div>

            <div className="m-drawer-controls">
              <MobilePillTabs<RightWidgetTab>
                value={rightTab}
                label="위젯 보드 보기"
                onChange={setRightTab}
                items={[
                  { value: "widgets", label: "위젯", icon: <SlidersHorizontal size={14} /> },
                  { value: "typesetting", label: "조판", icon: <Pilcrow size={14} /> },
                  { value: "bookmarks", label: "북마크", icon: <BookmarkIcon size={14} /> },
                ]}
              />
            </div>

            <div className="m-drawer-body m-widget-drawer-scroll">
              {rightTab === "widgets" && (
                <div className="m-widget-stack">
                  <PlatformCount
                    stats={stats}
                    rules={writingRules}
                    documentOnly={active.kind !== "episode"}
                    onChange={onUpdateProjectWriting}
                  />

                  <section className="widget session-widget">
                    <span>
                      {active.kind === "episode"
                        ? "이번 회차에서 새로 쓴 글"
                        : "이번 문서에서 새로 쓴 글"}
                    </span>
                    <strong>
                      +{sessionCount.toLocaleString()}
                      <small>자</small>
                    </strong>
                  </section>

                  {/* 연결된 문서 (플롯 / 메모 / 회차) 위젯 */}
                  {active.kind === "episode" ? (
                    <section className="widget episode-plots">
                      <div className="widget-title">
                        <span>이 회차의 플롯</span>
                        <span className="widget-title-tools">
                          <small>{linkedPlots.length}</small>
                          <button
                            type="button"
                            className="widget-quick-add"
                            aria-label="이 회차에 플롯 만들기"
                            onClick={() => {
                              setRightDrawerOpen(false);
                              attempt(() =>
                                createDoc("plot", { episodeId: active.id }),
                              )();
                            }}
                          >
                            <Plus size={14} />
                          </button>
                        </span>
                      </div>
                      {linkedPlots.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          className="memo-card"
                          onClick={() => {
                            setRightDrawerOpen(false);
                            attempt(() => openLinkedDocument(d.id))();
                          }}
                        >
                          <FileText size={15} />
                          <span>{d.title || "제목 없음"}</span>
                          <ChevronRight size={13} />
                        </button>
                      ))}
                      {!linkedPlots.length && (
                        <p className="widget-empty">연결된 플롯이 없습니다.</p>
                      )}

                      <div className="widget-title widget-subtitle">
                        <span>이 회차의 메모</span>
                        <span className="widget-title-tools">
                          <small>{linkedMemos.length}</small>
                          <button
                            type="button"
                            className="widget-quick-add"
                            aria-label="이 회차에 메모 만들기"
                            onClick={() => {
                              setRightDrawerOpen(false);
                              attempt(() =>
                                createDoc("memo", { episodeId: active.id }),
                              )();
                            }}
                          >
                            <Plus size={14} />
                          </button>
                        </span>
                      </div>
                      {linkedMemos.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          className="memo-card"
                          onClick={() => {
                            setRightDrawerOpen(false);
                            attempt(() => openLinkedDocument(d.id))();
                          }}
                        >
                          <StickyNote size={15} />
                          <span>{d.title || "제목 없음"}</span>
                          <ChevronRight size={13} />
                        </button>
                      ))}
                      {!linkedMemos.length && (
                        <p className="widget-empty">연결된 메모가 없습니다.</p>
                      )}
                    </section>
                  ) : (
                    <section className="widget episode-plots">
                      <div className="widget-title">
                        <span>연결된 회차</span>
                        <span className="widget-title-tools">
                          <button
                            type="button"
                            className="widget-quick-add"
                            title="회차에 연결"
                            onClick={() => {
                              setRightDrawerOpen(false);
                              attempt(() => openBinding(active.id))();
                            }}
                          >
                            <Link2 size={14} />
                          </button>
                        </span>
                      </div>
                      {boundEpisode ? (
                        <button
                          type="button"
                          className="memo-card"
                          onClick={() => {
                            setRightDrawerOpen(false);
                            attempt(() => openLinkedDocument(boundEpisode.id))();
                          }}
                        >
                          <BookOpen size={15} />
                          <span>{boundEpisode.title || "제목 없음"}</span>
                          <ChevronRight size={13} />
                        </button>
                      ) : (
                        <p className="widget-empty">연결된 회차가 없습니다.</p>
                      )}
                    </section>
                  )}
                </div>
              )}

              {rightTab === "typesetting" && (
                <div className="m-widget-stack">
                  <TypesettingSettings
                    prefs={prefs}
                    savePrefs={savePrefs}
                    saveKindPrefs={saveKindPrefs}
                    report={report}
                    message={message}
                    setTypesettingKind={setTypesettingKind}
                    targetKind={
                      active.kind === "episode" ? "episode" : "document"
                    }
                    inPanel={true}
                  />
                </div>
              )}

              {rightTab === "bookmarks" && setBookmarkJump && (
                <div className="m-widget-stack">
                  <BookmarkList
                    active={active}
                    setBookmarkJump={(jump) => {
                      setBookmarkJump(jump);
                      setRightDrawerOpen(false);
                    }}
                    edit={edit}
                  />
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* 3. 상단 상태바 · 문서 속성 작은 플로팅 팝업 메뉴 */}
      {propPopup && (
        <div
          className="m-floating-popup-backdrop"
          onClick={() => setPropPopup(null)}
          role="presentation"
        >
          <div
            className={`m-floating-anchor-popup${propPopup.drawer ? " m-drawer-document-menu" : ""}${propPopup.project ? " m-drawer-project-menu" : ""}${propPopup.compact ? " m-property-popup" : ""}`}
            role="menu"
            aria-label={propPopup.project ? "작품 및 서재 메뉴" : propPopup.drawer ? "문서 관리" : "속성 선택 팝업"}
            style={{
              ...(propPopup.project ? {
                top: Math.max(12, Math.min(propPopup.y, window.innerHeight - 120)),
                left: Math.max(12, Math.min(propPopup.x, window.innerWidth - Math.min(300, window.innerWidth - 24) - 12)),
                maxHeight: Math.min(window.innerHeight * 0.6, window.innerHeight - Math.max(12, Math.min(propPopup.y, window.innerHeight - 120)) - 12),
              } : {
                top: `${Math.max(52, Math.min(propPopup.y, window.innerHeight - 280))}px`,
                left:
                  propPopup.align === "center"
                    ? `${Math.max(12, Math.min(propPopup.x - propPopupWidth / 2, window.innerWidth - propPopupWidth - 12))}px`
                    : `${Math.max(12, Math.min(propPopup.x, window.innerWidth - propPopupWidth - 12))}px`,
              }),
            }}
            onClick={(e) => e.stopPropagation()}
            onContextMenu={propPopup.drawer ? (e) => e.preventDefault() : undefined}
          >
            {propPopup.items.map((item, idx) =>
              item === "separator" ? (
                <div
                  key={`sep:${idx}`}
                  className="m-floating-popup-divider"
                  role="separator"
                />
              ) : (
                <button
                  key={`${item.label}:${idx}`}
                  type="button"
                  role={item.checked === undefined ? "menuitem" : "menuitemradio"}
                  aria-checked={item.checked}
                  disabled={item.disabled}
                  className={`m-floating-popup-item ${item.danger ? "danger" : ""} ${item.checked ? "checked" : ""}`}
                  onClick={() => {
                    setPropPopup(null);
                    item.action();
                  }}
                >
                  {item.icon && <span className="m-floating-popup-icon">{item.icon}</span>}
                  <span>{item.label}</span>
                  {item.badge && (
                    <small className="m-floating-popup-badge">
                      {item.badge}
                    </small>
                  )}
                  {item.checked && (
                    <Check size={15} className="m-floating-popup-check" />
                  )}
                </button>
              ),
            )}
          </div>
        </div>
      )}

      {/* 7. 왼쪽 파일트리 드로어 내 문서/폴더 생성 메뉴 */}
      <MobileActionSheet
        open={createMenuFolder !== null}
        title={
          createMenuFolder ? `${createMenuFolder}에 추가` : "문서 · 폴더 추가"
        }
        items={createMenuItems}
        onClose={() => setCreateMenuFolder(null)}
      />

      {episodeGroupMenu.sheet}

      <MobileFolderPickerSheet
        open={moveFolderDoc !== null}
        title="폴더 이동"
        currentFolder={moveFolderDoc ? docFolderOf(moveFolderDoc) : ""}
        folders={allFolders}
        onSelect={(folder) => {
          if (moveFolderDoc) {
            attempt(() => moveDrawerDocument(moveFolderDoc, folder))();
          }
        }}
        onClose={() => setMoveFolderDoc(null)}
      />

      <MobilePromptSheet
        open={renamingDoc !== null}
        title="이름 변경"
        placeholder="문서 이름 입력"
        initialValue={renamingDoc?.title || ""}
        confirmLabel="변경"
        onConfirm={(title) =>
          attempt(async () => {
            if (!renamingDoc || title === renamingDoc.title) return;
            await patchDoc(renamingDoc.id, { title });
          })()
        }
        onClose={() => setRenamingDoc(null)}
      />

      <MobilePromptSheet
        open={newFolderParent !== null}
        title="새 폴더 만들기"
        placeholder="폴더 이름 입력"
        initialValue=""
        confirmLabel="만들기"
        onConfirm={(name: string) =>
          attempt(async () => {
            const parent = newFolderParent || "";
            setNewFolderParent(null);
            await call("memoCreateFolder", {
              space: active.projectId,
              parent,
              name: name.trim() || "새 폴더",
            });
            message("폴더를 만들었습니다.");
            await tree.loadMemoFolders();
          })()
        }
        onClose={() => setNewFolderParent(null)}
      />
    </div>
  );
}

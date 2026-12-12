// 회차 본문(Markdown)과 회차 편집기의 편집용 글을 서로 바꾼다.
//
// 편집용 글은 한 줄이 한 문단이다. 줄머리 기호(## · > · - · 1. · - [ ])와 강조 기호(** · * · <s></s>)는 글에 그대로 두고
// 편집기가 숨긴다. 그 밖의 글자([ ] < > & _ ` ~ 와 짝 없는 *)는 보이는 그대로 두고, 저장할 때 서식 편집기의
// 저장 형식에 맞춰 이스케이프한다. 그래서 입력한 글자를 편집기가 바꿔 넣을 일이 없다.
// 물결표(~)는 원고의 문장 부호라 취소선으로 읽지 않는다. 취소선은 <s>…</s> 태그로만 쓴다(core/text.mjs의 strikeTag와 같다).
//
// 편집용 글로 바꾸면 손실되는 문법이 있으면 같은 편집기에서 본문 문자열을 그대로 유지한다.
import { escapeBlockMarkers, splitSoftBreaks } from "./text.mjs";
import { tableStart } from "./markdown-table.mjs";

const PUNCTUATION = /[\p{P}\p{S}]/u;
const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/;
const NAMED_ENTITY = /^&(lt|gt|quot|amp);/;
const NUMERIC_ENTITY = /^&#(?:\d{1,7}|[xX][0-9a-fA-F]{1,6});/;
const ENTITY_TEXT = { lt: "<", gt: ">", quot: '"', amp: "&" };
// 편집용 글에서 문단 첫머리에만 쓰는 이스케이프 대상. 줄머리 기호로 읽히지 않게 한다.
const START_ESCAPES = "-+#>![";
// 글자 그대로의 역슬래시 뒤에 오면 이스케이프로 읽힐 수 있는 글자.
const AFTER_BACKSLASH = "\\*<-+#>![.)";
// 취소선 태그. 서식 편집기가 저장하는 표기(소문자 <s>)만 읽는다.
const STRIKE_TAG = /^<\/?s>/;
// 문서 링크는 주소와 설명을 원문 그대로 보존한다. 이미지 표기는 별도로 다룬다.
const LINK = /\[((?:\\.|[^\]\\[])+)\]\((?:<([^>\n]+)>|((?:\\.|[^\s()\\]|\([^()]*\))+))(?:[ \t]+"[^"]*")?\)/y;
const MARK = {
  strong: ["\uE010", "\uE011"],
  em: ["\uE012", "\uE013"],
  del: ["\uE014", "\uE015"],
};
const COMMENT_MARK = ["\uE016", "\uE017"];

const isSpace = (c) => c === "" || /\s/.test(c);
// 강조 기호의 앞뒤 판정에서 물결표는 문장 부호로 보지 않는다(서식 편집기가 쓰는 marked의 GFM 규칙과 같다).
const isPunctuation = (c) => c !== "" && c !== "~" && PUNCTUATION.test(c);

function charBefore(text, index, start) {
  if (index <= start) return "";
  const code = text.charCodeAt(index - 1);
  return code >= 0xdc00 && code <= 0xdfff && index - 2 >= start ? text.slice(index - 2, index) : text[index - 1];
}
function charAfter(text, index) {
  if (index >= text.length) return "";
  const code = text.charCodeAt(index);
  return code >= 0xd800 && code <= 0xdbff && index + 1 < text.length ? text.slice(index, index + 2) : text[index];
}

// 한 줄의 인라인 글을 조각으로 나눈다. mode가 "md"이면 본문 Markdown, "edit"이면 편집용 글의 규칙으로 읽는다.
// open은 줄 첫머리에서 앞 줄의 주석(<!--)이 열려 있는지다.
function scanInline(src, start, mode, open) {
  const md = mode === "md";
  const items = [];
  const length = src.length;
  let i = start, textFrom = -1, reason = "", ticks = 0, underscores = 0, bracket = false;
  const flush = (to) => {
    if (textFrom < 0) return;
    items.push({ k: "text", from: textFrom, to, lit: src.slice(textFrom, to) });
    textFrom = -1;
  };
  while (i < length) {
    if (open || src.startsWith("<!--", i)) {
      flush(i);
      const close = src.indexOf("-->", open ? i : i + 4);
      const to = close < 0 ? length : close + 3;
      items.push({ k: "comment", from: i, to });
      open = close < 0;
      i = to;
      continue;
    }
    const c = src[i];
    if (c === "[" && src[i - 1] !== "!") {
      LINK.lastIndex = i;
      const link = LINK.exec(src);
      if (link) {
        flush(i);
        items.push({ k: "link", from: i, to: LINK.lastIndex, raw: link[0], text: link[1], href: link[2] ?? link[3] });
        i = LINK.lastIndex;
        continue;
      }
    }
    if (c === "\\") {
      const next = src[i + 1] ?? "";
      const escaped = md
        ? next !== "" && ASCII_PUNCTUATION.test(next)
        : next === "\\" || next === "*" || (next === "<" && STRIKE_TAG.test(src.slice(i + 1))) ||
          (i === start && next !== "" && START_ESCAPES.includes(next)) ||
          ((next === "." || next === ")") && i > start && /^\d{1,9}$/.test(src.slice(start, i)));
      if (escaped) {
        flush(i);
        items.push({ k: "esc", from: i, to: i + 2, lit: next });
        i += 2;
        continue;
      }
    } else if (c === "*") {
      flush(i);
      let end = i + 1;
      while (src[end] === c) end++;
      items.push({ k: "run", ch: c, from: i, to: end });
      i = end;
      continue;
    } else if (c === "<" && STRIKE_TAG.test(src.slice(i, i + 4))) {
      flush(i);
      const close = src[i + 1] === "/";
      const to = i + (close ? 4 : 3);
      items.push({ k: "tag", close, from: i, to });
      i = to;
      continue;
    } else if (md) {
      if (c === "&") {
        const rest = src.slice(i, i + 12);
        const named = NAMED_ENTITY.exec(rest);
        if (named) {
          flush(i);
          items.push({ k: "text", from: i, to: i + named[0].length, lit: ENTITY_TEXT[named[1]] });
          i += named[0].length;
          continue;
        }
        if (NUMERIC_ENTITY.test(rest)) reason ||= "문자 참조";
      } else if (c === "<") {
        if (/[A-Za-z/?!]/.test(src[i + 1] ?? "")) reason ||= "HTML 태그";
      } else if (c === "`") ticks++;
      else if (c === "_") underscores++;
      else if (c === "[") bracket = true;
      else if (c === "]" && bracket && /[([:]/.test(src[i + 1] ?? "")) reason ||= "링크·이미지";
    }
    if (textFrom < 0) textFrom = i;
    i++;
  }
  flush(length);
  if (ticks >= 2) reason ||= "코드 표시";
  if (underscores >= 2) reason ||= "밑줄 강조";
  return { items, open, reason };
}

// 강조 기호의 짝을 찾는다. 별표는 CommonMark의 강조 규칙을 따르고, 취소선은 <s>에서 처음 나오는 </s>까지다.
function resolveMarks(src, start, items, mode) {
  const stars = [], tags = [];
  for (const item of items) {
    if (item.k === "tag") tags.push(item);
    if (item.k !== "run") continue;
    const before = charBefore(src, item.from, start), after = charAfter(src, item.to);
    const spaceBefore = isSpace(before), spaceAfter = isSpace(after);
    if (item.ch === "*") {
      const punctBefore = isPunctuation(before), punctAfter = isPunctuation(after);
      stars.push({
        lo: item.from, hi: item.to, length: item.to - item.from,
        canOpen: !spaceAfter && (!punctAfter || spaceBefore || punctBefore),
        canClose: !spaceBefore && (!punctBefore || spaceAfter || punctAfter),
      });
    }
  }
  let pairs = [];
  const stack = [];
  for (const closer of stars) {
    if (closer.canClose) {
      while (closer.hi > closer.lo) {
        let found = -1;
        for (let s = stack.length - 1; s >= 0; s--) {
          const opener = stack[s];
          if (opener.hi <= opener.lo) continue;
          if ((opener.canClose || closer.canOpen) && (opener.length + closer.length) % 3 === 0 &&
              !(opener.length % 3 === 0 && closer.length % 3 === 0)) continue;
          found = s;
          break;
        }
        if (found < 0) break;
        const opener = stack[found];
        const use = opener.hi - opener.lo >= 2 && closer.hi - closer.lo >= 2 ? 2 : 1;
        pairs.push({ type: use === 2 ? "strong" : "em", of: opener.hi - use, ot: opener.hi, cf: closer.lo, ct: closer.lo + use });
        opener.hi -= use;
        closer.lo += use;
        stack.length = found + 1;
        if (opener.hi <= opener.lo) stack.pop();
      }
    }
    if (closer.canOpen && closer.hi > closer.lo) stack.push(closer);
  }
  let reason = "";
  const strikes = [];
  let opener = null, stray = false;
  for (const tag of tags) {
    if (!tag.close) {
      if (opener) stray = true;
      else opener = tag;
    } else if (opener) {
      strikes.push({ type: "del", of: opener.from, ot: opener.to, cf: tag.from, ct: tag.to });
      opener = null;
    } else stray = true;
  }
  // 짝이 없거나 겹친 태그는 서식 편집기가 지워 버리므로 본문에서는 지원하지 않고, 편집용 글에서는 글자로 둔다.
  if ((stray || opener) && mode === "md") reason ||= "HTML 태그";
  // 굵게·기울임과 엇갈린 취소선은 본문에서는 지원하지 않고, 편집용 글에서는 글자로 둔다.
  const crossing = (strike) => pairs.some((pair) =>
    (strike.of < pair.of && pair.of < strike.cf && strike.cf < pair.cf) ||
    (pair.of < strike.of && strike.of < pair.cf && pair.cf < strike.cf));
  const kept = strikes.filter((strike) => !crossing(strike));
  if (kept.length !== strikes.length && mode === "md") reason ||= "엇갈린 강조";
  pairs = pairs.concat(kept);
  const delims = [];
  for (const pair of pairs) {
    delims.push({ from: pair.of, to: pair.ot, type: pair.type, open: true });
    delims.push({ from: pair.cf, to: pair.ct, type: pair.type, open: false });
  }
  delims.sort((a, b) => a.from - b.from || a.to - b.to);
  const spans = pairs.map((pair) => ({ from: pair.ot, to: pair.cf, type: pair.type })).sort((a, b) => a.from - b.from);
  return { delims, spans, reason };
}

// 조각과 강조 기호를 글 순서대로 편다. 짝이 없는 기호는 글자(lit)가 된다.
function pieces(src, items, delims) {
  const out = [];
  let d = 0;
  for (const item of items) {
    if (item.k === "link") out.push(item);
    else if (item.k === "comment") out.push({ k: "comment", from: item.from, to: item.to, raw: src.slice(item.from, item.to) });
    else if (item.k === "tag") {
      while (d < delims.length && delims[d].from < item.from) d++;
      const delim = delims[d]?.from === item.from ? delims[d++] : null;
      const raw = src.slice(item.from, item.to);
      out.push(delim
        ? { k: "delim", from: item.from, to: item.to, type: delim.type, open: delim.open, raw }
        : { k: "lit", from: item.from, to: item.to, lit: raw });
    }
    else if (item.k !== "run") out.push({ k: "lit", from: item.from, to: item.to, lit: item.lit, esc: item.k === "esc" });
    else {
      let at = item.from;
      while (d < delims.length && delims[d].from < item.to) {
        const delim = delims[d++];
        if (delim.from > at) out.push({ k: "lit", from: at, to: delim.from, lit: item.ch.repeat(delim.from - at) });
        out.push({ k: "delim", from: delim.from, to: delim.to, type: delim.type, open: delim.open, raw: src.slice(delim.from, delim.to) });
        at = delim.to;
      }
      if (at < item.to) out.push({ k: "lit", from: at, to: item.to, lit: item.ch.repeat(item.to - at) });
    }
  }
  return out;
}

function parseInline(src, start, mode, open) {
  const scanned = scanInline(src, start, mode, open);
  const marks = resolveMarks(src, start, scanned.items, mode);
  return {
    parts: pieces(src, scanned.items, marks.delims),
    delims: marks.delims,
    spans: marks.spans,
    open: scanned.open,
    reason: scanned.reason || marks.reason,
  };
}

// 두 표기(본문·편집용 글)의 해석이 같은지 견주는 글.
const neutral = (parts) => parts.map((part) =>
  part.k === "lit" ? part.lit
    : part.k === "delim" ? MARK[part.type][part.open ? 0 : 1]
    : COMMENT_MARK[0] + part.raw + COMMENT_MARK[1]).join("");

// 서식 편집기의 글자 이스케이프와 같다: 문자 참조로 바꾼 뒤 Markdown 기호 앞에 역슬래시를 붙인다.
const escapeMarkdownText = (text) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/([\\`*_[\]~])/g, "\\$1");
const renderMarkdown = (parts) =>
  parts.map((part) => (part.k === "lit" ? escapeMarkdownText(part.lit) : part.raw)).join("");

function renderEdit(parts, escapeAll) {
  const chars = [];
  for (const part of parts) {
    if (part.k !== "lit") chars.push({ raw: part.raw });
    else for (const c of part.lit) chars.push({ c });
  }
  // 글자 그대로의 <s>·</s>는 취소선 태그로 읽히지 않게 늘 이스케이프한다. 문자 참조(&lt;)는 조각이 나뉘므로 조각을 넘어 살핀다.
  const litAhead = (index) => chars.slice(index, index + 4).map((item) => item.c ?? "\0").join("");
  const atoms = chars.map((item, index) => {
    if (item.c === undefined) return { out: item.raw };
    if (item.c === "\\") return { out: "\\", backslash: true };
    if (item.c === "<" && STRIKE_TAG.test(litAhead(index))) return { out: "\\<" };
    return { out: escapeAll && item.c === "*" ? "\\*" : item.c };
  });
  let text = "";
  atoms.forEach((atom, index) => {
    const next = atoms[index + 1]?.out[0] ?? "";
    text += atom.backslash && next !== "" && AFTER_BACKSLASH.includes(next) ? "\\\\" : atom.out;
  });
  return text;
}
function escapeStart(content) {
  const numbered = /^(\d{1,9})([.)])/.exec(content);
  if (numbered) return numbered[1] + "\\" + content.slice(numbered[1].length);
  return content && START_ESCAPES.includes(content[0]) ? "\\" + content : content;
}

// 이미지 한 줄(![설명|너비](경로 "제목")). 서식 편집기가 쓰는 이미지 표기와 같다.
const IMAGE_LINE = /^!\[((?:\\[[\]]|[^\]\\])*)\]\((?:<([^<>\n\\]*)>|([^\s<>()\\]+))(?:[ \t]+"([^"\\]*)")?\)$/;
export function parseImageLine(line) {
  const m = IMAGE_LINE.exec(line);
  if (!m) return null;
  const text = m[1].replace(/\\([[\]])/g, "$1");
  const sized = /^([\s\S]*)\|(\d{1,4})$/.exec(text);
  const width = sized && Number(sized[2]) > 0 ? Number(sized[2]) : null;
  const src = m[2] ?? m[3];
  if (!src) return null;
  return { src, alt: width ? sized[1] : text, title: m[4] || null, width };
}
// 이미지를 원고에 쓰는 표기. 경로에 빈칸·괄호가 있으면 <>로 감싸고, 너비는 설명 뒤에 |너비로 붙인다.
export function imageLine({ src, alt, title, width }) {
  const text = String(alt || "").replace(/\\/g, "").replace(/[[\]]/g, "\\$&") + (width ? `|${width}` : "");
  const path = String(src || "").replace(/[<>\n\\]/g, "");
  const dest = /[\s()]/.test(path) ? `<${path}>` : path;
  const caption = String(title || "").replace(/["\\]/g, "");
  return `![${text}](${dest}${caption ? ` "${caption}"` : ""})`;
}

// 편집용 글 한 줄의 종류와 줄머리 기호 길이(prefix).
function classifyEdit(line, open, tasks = true) {
  if (open) return { kind: "p", prefix: 0 };
  if (line === "") return { kind: "empty", prefix: 0 };
  let m;
  if ((m = /^(#{1,6}) /.exec(line))) return { kind: "heading", prefix: m[0].length, level: m[1].length };
  if (/^(?:-{3,}|\*{3,})$/.test(line)) return { kind: "hr", prefix: 0 };
  if (line.startsWith("![") && parseImageLine(line)) return { kind: "image", prefix: 0 };
  if ((m = /^> ?/.exec(line))) return { kind: "quote", prefix: m[0].length };
  if (tasks && (m = /^[-+*] \[([ xX])\] /.exec(line))) return { kind: "task", prefix: m[0].length, checked: m[1] !== " " };
  if (/^[-+*] /.test(line)) return { kind: "bullet", prefix: 2 };
  if ((m = /^(\d{1,9})\. /.exec(line))) return { kind: "ordered", prefix: m[0].length, number: Number(m[1]) };
  return { kind: "p", prefix: 0 };
}

// 본문 Markdown 한 줄의 종류. content는 줄머리 기호를 뺀 글이다.
function classifyMarkdown(line) {
  if (/^[ \t]/.test(line)) return { reason: "들여 쓴 줄" };
  if (/^(?:`{3,}|~{3,})/.test(line)) return { reason: "코드 블록" };
  let m;
  if (/^#{1,6}[ \t]*$/.test(line)) return { reason: "빈 제목" };
  if ((m = /^(#{1,6})[ \t]+(.*)$/.exec(line))) {
    const content = m[2].replace(/[ \t]+$/, "");
    if (/(?:^|[ \t])#+$/.test(content)) return { reason: "닫는 # 제목" };
    return { kind: "heading", level: m[1].length, content };
  }
  if (/^([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(line)) return { kind: "hr" };
  // 한 줄을 따로 차지한 이미지만 다룬다. 글 사이에 낀 이미지는 지원하지 않는다.
  if (line.startsWith("![")) {
    const image = parseImageLine(line.replace(/[ \t]+$/, ""));
    if (image) return { kind: "image", image };
  }
  if (/^>/.test(line)) return { kind: "quote" };
  // 내용이 없는 목록 표식은 서식 편집기도 글자로 읽는다.
  if (/^(?:\d{1,9}[.)]|[-+*])[ \t]*$/.test(line)) return { kind: "p", content: line.replace(/[ \t]+$/, "") };
  // 빈 체크 항목도 줄 끝 공백이 제거된 상태로 다시 열 수 있다.
  if ((m = /^[-+*][ \t]+\[([ xX])\](?:[ \t](.*))?$/.exec(line)))
    return { kind: "task", checked: m[1] !== " ", content: m[2] ?? "" };
  if ((m = /^([-+*])[ \t]+(.*)$/.exec(line))) return listItem({ kind: "bullet", marker: m[1], content: m[2] });
  if (/^\d{1,9}\)[ \t]/.test(line)) return { reason: "괄호 번호 목록" };
  if ((m = /^(\d{1,9})\.[ \t]+(.*)$/.exec(line))) return listItem({ kind: "ordered", number: Number(m[1]), content: m[2] });
  return { kind: "p", content: line.replace(/[ \t]+$/, "") };
}
function listItem(item) {
  item.content = item.content.replace(/[ \t]+$/, "");
  const inner = classifyMarkdown(item.content);
  if (inner.reason || inner.kind !== "p") return { reason: "목록 안의 블록" };
  return item;
}

const editPrefix = (item) =>
  item.kind === "heading" ? "#".repeat(item.level) + " "
    : item.kind === "quote" ? "> "
    : item.kind === "bullet" ? "- "
    : item.kind === "task" ? `- [${item.checked ? "x" : " "}] `
    : item.kind === "ordered" ? `${item.number}. `
    : "";

// 본문의 한 블록(item)을 편집용 글 한 줄로 바꾼다. 편집용 글로 다시 읽었을 때 같은 뜻이 되는 표기를 고른다.
function editLine(item, open) {
  if (item.kind === "hr") return { line: "---", open };
  if (item.kind === "image") return { line: imageLine(item.image), open };
  const parsed = parseInline(item.content, 0, "md", open);
  if (parsed.reason) return { reason: parsed.reason };
  const want = neutral(parsed.parts), prefix = editPrefix(item);
  for (const [escapeAll, start] of [[false, false], [false, true], [true, false], [true, true]]) {
    const body = renderEdit(parsed.parts, escapeAll);
    const line = prefix + (start ? escapeStart(body) : body);
    const kind = classifyEdit(line, open);
    if (kind.kind !== item.kind || kind.prefix !== prefix.length) continue;
    if (item.kind === "heading" && kind.level !== item.level) continue;
    if (item.kind === "task" && kind.checked !== item.checked) continue;
    if (neutral(parseInline(line, kind.prefix, "edit", open).parts) === want) return { line, open: parsed.open };
  }
  return { reason: "표기할 수 없는 글" };
}

const BLANK = /^[ \t]*$/;
const separators = (raw) => (raw.match(/\n\n/g) || []).length;
const isList = (kind) => kind === "bullet" || kind === "task" || kind === "ordered";

// 본문을 편집용 글로 바꾼다. 지원하지 않는 문법이 있으면 supported가 false이고 reason과 line(본문 줄 번호)을 알린다.
export function toEditText(body, manualLineBreak = false) {
  const lines = splitSoftBreaks(String(body ?? ""), !manualLineBreak).split("\n");
  const out = [];
  const fail = (reason, index) => ({ supported: false, text: String(body ?? "").replace(/\r\n?/g, "\n"), reason, line: index + 1 });
  let open = false, last = null, i = 0;
  const count = lines.length;
  const blankRun = () => {
    const from = i;
    while (i < count && BLANK.test(lines[i])) i++;
    return lines.slice(from, i);
  };
  const leading = blankRun();
  if (i >= count) return { supported: true, text: "" };
  let empties = separators(leading.length ? leading.join("\n") + "\n" : "");
  while (i < count) {
    for (let k = 0; k < empties; k++) out.push("");
    const gap = empties;
    const from = i;
    while (i < count && !BLANK.test(lines[i])) i++;
    const group = lines.slice(from, i);
    const items = [];
    if (open) {
      if (group.length > 1) return fail("주석 안의 이어진 줄", from);
      items.push({ kind: "p", content: group[0] });
    } else if (/^(?:&nbsp;|\u00A0)[ \t]*$/.test(group[0]) && group.length === 1) {
      items.push({ kind: "empty" });
    } else if (group.length > 1 && tableStart(group[0] + "\n" + group[1]) === 0 && group.every(isTableRow)) {
      // 별개의 표 두 개가 편집용 문단 변환에서 하나로 합쳐지지 않게 한다.
      if (out.length && isTableRow(out[out.length - 1])) out.push("");
      for (const row of group) out.push(row);
      last = null;
    } else if (group.every((line) => line.startsWith(">"))) {
      if (group.length % 2 === 0) return fail("인용 안의 이어진 줄", from);
      for (let g = 0; g < group.length; g++) {
        if (g % 2) {
          if (!/^>[ \t]*$/.test(group[g])) return fail("인용 안의 이어진 줄", from + g);
          continue;
        }
        const inner = classifyMarkdown(group[g].replace(/^> ?/, ""));
        if (inner.reason || inner.kind !== "p" || !inner.content) return fail("인용 안의 블록", from + g);
        items.push({ kind: "quote", content: inner.content });
      }
    } else if (group.length > 1) {
      return fail(manualLineBreak ? "강제 줄바꿈" : "이어진 줄", from);
    } else {
      const item = classifyMarkdown(group[0]);
      if (item.reason) return fail(item.reason, from);
      items.push(item);
    }
    for (const item of items) {
      if (item.kind === "empty") {
        out.push("");
        last = null;
        continue;
      }
      if (last && item === items[0]) {
        if (isList(item.kind) && isList(last.kind) && gap > 0 && item.kind !== "task" && last.kind !== "task")
          return fail("목록 사이의 빈 줄", from);
        if (item.kind === "quote" && last.kind === "quote" && gap === 0) return fail("이어 붙은 인용", from);
        if (item.kind === "bullet" && last.kind === "bullet" && gap === 0 && item.marker !== last.marker)
          return fail("목록 기호 섞임", from);
        if (item.kind === "ordered" && last.kind === "ordered" && gap === 0) item.number = last.number + 1;
      }
      const edited = editLine(item, open);
      if (edited.reason) return fail(edited.reason, from);
      out.push(edited.line);
      open = edited.open;
      last = item;
    }
    const run = blankRun();
    if (i >= count) {
      empties = separators(run.length ? "\n" + run.join("\n") : "");
      for (let k = 0; k < empties; k++) out.push("");
      break;
    }
    empties = Math.max(0, separators("\n" + run.join("\n") + "\n") - 1);
  }
  return { supported: true, text: out.join("\n") };
}

// 표의 구분선·셀 이스케이프·정렬 기호는 가공하지 않는다.
const isTableRow = (line) => /^\s*\|.*\|\s*$/.test(line);

// 편집용 글 한 줄을 본문 Markdown으로 바꾼다.
function markdownLine(line, open) {
  if (!open && isTableRow(line)) return { kind: "table", md: line, open };
  const kind = classifyEdit(line, open);
  if (kind.kind === "empty") return { kind: "empty", md: "", open };
  if (kind.kind === "hr") return { kind: "hr", md: "---", open };
  if (kind.kind === "image") return { kind: "image", md: line, open };
  const parsed = parseInline(line, kind.prefix, "edit", open);
  const inline = renderMarkdown(parsed.parts);
  // 주석 안에서 시작한 줄은 서식 편집기도 줄머리 기호를 이스케이프하지 않는다.
  const paragraph = open ? inline : escapeBlockMarkers(inline);
  const md =
    kind.kind === "heading" ? "#".repeat(kind.level) + " " + inline
      : kind.kind === "quote" ? "> " + paragraph
      : kind.kind === "bullet" ? "- " + paragraph
      : kind.kind === "task" ? `- [${kind.checked ? "x" : " "}] ` + paragraph
      : kind.kind === "ordered" ? paragraph
      : paragraph;
  return { kind: kind.kind, md: md.replaceAll("--&gt;", "-->"), number: kind.number, open: parsed.open };
}

const blankBlock = (md) => md.replace(/&nbsp;/g, "").replace(/[ \u00A0]/g, "").trim() === "";

// 편집용 글을 본문으로 바꾸는 함수를 만든다. 줄마다 변환 결과를 기억해 두므로, 입력할 때는 바뀐 줄만 다시 변환한다.
export function createEpisodeEncoder() {
  const cache = new Map();
  return function encode(lines) {
    const out = [];
    let open = false, previous = null, number = 0, empty = true, fence = "";
    for (const line of lines) {
      // 새로 입력한 코드 블록 안에도 목록이나 체크박스 예시가 들어갈 수 있다.
      const marker = !open && /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (fence || marker) {
        if (previous !== null) out.push(fence ? "\n" : "\n\n");
        out.push(line);
        if (!fence) fence = marker[1];
        else if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = "";
        previous = "code";
        empty = false;
        continue;
      }
      const cacheable = !open && !line.includes("<!--");
      let item = cacheable ? cache.get(line) : undefined;
      if (!item) {
        item = markdownLine(line, open);
        if (cacheable) {
          if (cache.size > 20000) cache.clear();
          cache.set(line, item);
        }
      }
      open = item.open;
      let md = item.md;
      if (item.kind === "empty") md = previous === "empty" ? "&nbsp;" : "";
      else if (item.kind === "ordered") {
        // 번호는 서식 편집기처럼 목록의 첫 번호에서 차례로 매긴다.
        number = previous === "ordered" ? number + 1 : item.number;
        md = `${number}. ${md}`;
      }
      if (previous !== null)
        out.push(previous === "quote" && item.kind === "quote" ? "\n>\n"
          : (isList(item.kind) || item.kind === "table") && item.kind === previous ? "\n"
          : "\n\n");
      out.push(md);
      empty &&= blankBlock(md);
      previous = item.kind;
    }
    return empty ? "" : out.join("");
  };
}

export const fromEditText = (text) => createEpisodeEncoder()(String(text ?? "").split("\n"));

// 줄을 지난 뒤에도 주석이 열려 있는지.
export function commentOpenAfter(line, open = false) {
  let at = 0;
  for (;;) {
    if (!open) {
      const start = line.indexOf("<!--", at);
      if (start < 0) return false;
      open = true;
      at = start + 4;
    } else {
      const close = line.indexOf("-->", at);
      if (close < 0) return true;
      open = false;
      at = close + 3;
    }
  }
}

// 편집기가 장식을 그릴 때 쓰는 편집용 글 한 줄의 구조.
// hides는 숨길 기호의 범위, spans는 서식을 입힐 글의 범위, comments는 주석 범위다.
export function parseEditLine(line, open = false, tasks = true) {
  const kind = classifyEdit(line, open, tasks);
  const result = { ...kind, hides: [], spans: [], comments: [], links: [], open };
  if (kind.kind === "empty" || kind.kind === "hr") return result;
  if (kind.kind === "image") return { ...result, image: parseImageLine(line) };
  const parsed = parseInline(line, kind.prefix, "edit", open);
  if (kind.prefix > 0) result.hides.push({ from: 0, to: kind.prefix, type: "prefix" });
  for (const part of parsed.parts) {
    if (part.k === "delim") result.hides.push({ from: part.from, to: part.to, type: "mark" });
    else if (part.k === "comment") result.comments.push({ from: part.from, to: part.to });
    else if (part.k === "link") {
      const from = part.from + 1, to = from + part.text.length;
      result.links.push({ from, to, href: part.href });
      result.hides.push({ from: part.from, to: from, type: "mark" }, { from: to, to: part.to, type: "mark" });
    } else if (part.esc) result.hides.push({ from: part.from, to: part.from + 1, type: "escape" });
  }
  result.spans = parsed.spans;
  result.open = parsed.open;
  return result;
}

// 글자 그대로 넣을 글(붙여 넣은 글 등)을 편집용 글로 바꾼다. 별표·취소선 태그나 줄머리 기호가 서식으로 읽히지 않게 한다.
// start는 문단 첫머리에 넣는지다.
export function escapeEditText(text, start = false) {
  if (!/[\\*<]/.test(text) && !(start && classifyEdit(text, false).kind !== "p")) return text;
  const parts = [{ k: "lit", lit: text }];
  for (const [escapeAll, first] of [[false, false], [false, true], [true, false], [true, true]]) {
    const body = renderEdit(parts, escapeAll), line = first ? escapeStart(body) : body;
    if (start && line !== "" && classifyEdit(line, false).kind !== "p") continue;
    if (neutral(parseInline(line, 0, "edit", false).parts) === text) return line;
  }
  return renderEdit(parts, true);
}

// 커서가 들어가면 안 되는 줄머리 범위의 길이. 구분선은 줄 전체가 숨겨지므로 줄 길이다.
export function editPrefixLength(line, open = false, tasks = true) {
  const kind = classifyEdit(line, open, tasks);
  return kind.kind === "hr" || kind.kind === "image" ? line.length : kind.prefix;
}

// 화면에 보이는 글(기호를 뺀 글). 글자 수 증감과 북마크의 문단 앞부분 글에 쓴다.
// comments가 참이면 주석도 보이는 글로 넣는다(서식 편집기의 문단 글과 같다).
export function editLineText(line, open = false, comments = false) {
  const kind = classifyEdit(line, open);
  if (kind.kind === "empty" || kind.kind === "hr" || kind.kind === "image") return "";
  return parseInline(line, kind.prefix, "edit", open).parts
    .map((part) => (part.k === "lit" ? part.lit : part.k === "link" ? part.text : part.k === "comment" && comments ? part.raw : "")).join("");
}

// 줄마다 맨 위 블록 번호를 매긴다. 서식 편집기와 같게 이어진 목록·인용은 한 블록, 빈 줄도 한 블록으로 센다.
export function editBlocks(lines) {
  const blocks = new Int32Array(lines.length);
  let open = false, previous = null, block = -1;
  lines.forEach((line, index) => {
    const kind = classifyEdit(line, open).kind;
    if (!(previous === kind && (kind === "quote" || isList(kind)))) block++;
    blocks[index] = block;
    previous = kind;
    if (open || line.includes("<!--")) open = commentOpenAfter(line, open);
  });
  return blocks;
}

// 본문에서 강제 줄바꿈(줄 끝의 공백 두 칸·역슬래시 뒤에 글이 이어지는 줄)의 수.
export function countHardBreaks(body) {
  const lines = String(body ?? "").split(/\r\n?|\n/);
  let total = 0;
  lines.forEach((line, index) => {
    if (/( {2,}|\\)$/.test(line) && line.trim() && (lines[index + 1] ?? "").trim()) total++;
  });
  return total;
}

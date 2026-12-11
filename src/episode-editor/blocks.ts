import type { Text } from "@codemirror/state";
import { commentOpenAfter, editBlocks, editLineText, parseEditLine } from "../../core/episode-text.mjs";

// 맨 위 블록 번호. 북마크와 메모 표시가 서식 편집기와 같은 문단을 가리키도록 같은 방식으로 센다
// (이어진 목록·인용은 한 블록, 빈 줄도 한 블록).
type BlockIndex = {
  lines: string[];
  // 줄(0부터)마다 블록 번호.
  blocks: Int32Array;
  // 블록마다 첫 줄 번호(1부터).
  first: number[];
  // 줄(0부터) 첫머리에서 주석이 열려 있는지. 주석이 없는 원고에서는 null.
  opens: boolean[] | null;
};

const cache = new WeakMap<Text, BlockIndex>();
export function blockIndex(doc: Text): BlockIndex {
  let value = cache.get(doc);
  if (!value) {
    const text = doc.toString(), lines = text.split("\n"), blocks = editBlocks(lines);
    const first: number[] = [];
    lines.forEach((_, i) => { if (i === 0 || blocks[i] !== blocks[i - 1]) first.push(i + 1); });
    let opens: boolean[] | null = null;
    if (text.includes("<!--")) {
      opens = [];
      let open = false;
      for (const line of lines) {
        opens.push(open);
        if (open || line.includes("<!--")) open = commentOpenAfter(line, open);
      }
    }
    cache.set(doc, (value = { lines, blocks, first, opens }));
  }
  return value;
}

// pos가 든 블록의 번호.
export const blockAt = (doc: Text, pos: number) => blockIndex(doc).blocks[doc.lineAt(pos).number - 1];

// 블록의 첫 줄 시작 위치. 없는 블록이면 -1.
export function blockStart(doc: Text, block: number) {
  const line = blockIndex(doc).first[block];
  return line === undefined ? -1 : doc.line(line).from;
}

// 북마크를 붙일 수 있는 블록인지. 구분선에는 붙이지 않는다.
export function markable(doc: Text, block: number) {
  const index = blockIndex(doc), line = index.first[block];
  if (line === undefined) return false;
  return parseEditLine(index.lines[line - 1], index.opens?.[line - 1] ?? false).kind !== "hr";
}

const lineTexts = new Map<string, string>();
// 블록의 글(기호를 뺀 글). 서식 편집기의 문단 글처럼 줄 사이에 아무것도 넣지 않는다.
export function blockText(doc: Text, block: number) {
  const index = blockIndex(doc), from = index.first[block];
  if (from === undefined) return "";
  let text = "";
  for (let i = from - 1; i < index.lines.length && index.blocks[i] === block; i++) {
    const line = index.lines[i], open = index.opens?.[i] ?? false;
    if (open || line.includes("<!--")) text += editLineText(line, open, true);
    else {
      let cached = lineTexts.get(line);
      if (cached === undefined) {
        if (lineTexts.size > 20000) lineTexts.clear();
        lineTexts.set(line, (cached = editLineText(line, false, true)));
      }
      text += cached;
    }
  }
  return text;
}

export const blockCount = (doc: Text) => blockIndex(doc).first.length;

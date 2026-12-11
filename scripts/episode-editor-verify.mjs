// 회차 편집기의 변환 계층을 실제 원고로 확인한다. 원고는 읽기만 하고 고치지 않는다.
//
//   node scripts/episode-editor-verify.mjs <서재 폴더> [--limit=20] [--json]
//
// 회차(episodes/ 아래 .md)마다 다음을 본다.
//   1. 지원하는 원고인지, 아니라면 이유가 무엇인지
//   2. 열기 → 저장 결과가 서식 편집기로 열어 저장한 본문과 같은지
//   3. 서식 편집기 저장 형식인 원고는 열기 → 저장 결과가 원문과 같은지
//   4. 맨 위 블록 수가 서식 편집기와 같은지(북마크 번호의 기준)
//   5. 강제 줄바꿈이 몇 개 있는지
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { Marked } from "marked";
import { getSchema, resolveExtensions } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { MarkdownManager } from "@tiptap/markdown";
import { EditorState } from "@tiptap/pm/state";
import { readMarkdown } from "../core/markdown.mjs";
import { requiresSource, splitSoftBreaks } from "../core/text.mjs";
import { countHardBreaks, editBlocks, fromEditText, toEditText } from "../core/episode-text.mjs";

const root = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const library = args.find((arg) => !arg.startsWith("--"));
const limit = Number(args.find((arg) => arg.startsWith("--limit="))?.slice(8) ?? 20);
const asJson = args.includes("--json");
if (!library) {
  console.error("사용법: node scripts/episode-editor-verify.mjs <서재 폴더> [--limit=20] [--json]");
  process.exit(2);
}

// 서식 편집기의 실제 구현(src/*.ts)을 변환해 읽는다. 저장 규칙을 이 도구에 복제하지 않는다.
const output = await fs.mkdtemp(path.join(os.tmpdir(), "lof-episode-verify-"));
const loaded = new Map();
async function transpile(file) {
  if (loaded.has(file)) return loaded.get(file);
  const target = path.join(output, path.relative(root, file).replace(/[\\/]/g, "__").replace(/\.ts$/, ".mjs"));
  loaded.set(file, target);
  const source = await fs.readFile(file, "utf8");
  let code = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  const imports = [...code.matchAll(/from "(\.\.?\/[^"]+)"/g)];
  for (const match of imports) {
    const resolved = path.resolve(path.dirname(file), match[1]);
    const typescript = await fs.stat(resolved + ".ts").then(() => resolved + ".ts", () => null);
    const href = pathToFileURL(typescript ? await transpile(typescript) : resolved).href;
    code = code.replaceAll(match[0], `from ${JSON.stringify(href)}`);
  }
  await fs.writeFile(target, code);
  return target;
}
const { createCachedMarkdown } = await import(pathToFileURL(await transpile(path.join(root, "src/cached-markdown.ts"))).href);
// 체크리스트 확장은 불러올 수 있을 때만 쓴다. 못 불러오면 체크리스트가 든 원고의 비교 결과가 다를 수 있다.
const tasks = await transpile(path.join(root, "src/task-extension.ts"))
  .then((file) => import(pathToFileURL(file).href))
  .then((module) => [module.MarkdownTasks])
  .catch((error) => {
    console.error(`체크리스트 확장을 불러오지 못했습니다: ${error?.message ?? error}`);
    return [];
  });

function richSave(body, manual) {
  const cached = createCachedMarkdown();
  const base = [StarterKit.configure({ document: false, link: false, underline: false }), cached.document, ...tasks];
  const manager = new MarkdownManager({ marked: new Marked(), extensions: resolveExtensions(base) });
  const doc = getSchema(base).nodeFromJSON(manager.parse(splitSoftBreaks(body, !manual)));
  const state = EditorState.create({ doc });
  return { markdown: cached.serialize({ state, markdown: manager }), blocks: doc.childCount };
}

async function walk(dir) {
  const files = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(full)));
    else if (/\.md$/i.test(entry.name) && /[\\/]episodes[\\/]/i.test(full)) files.push(full);
  }
  return files;
}

const firstDifference = (a, b) => {
  let at = 0;
  while (at < a.length && at < b.length && a[at] === b[at]) at++;
  const show = (text) => JSON.stringify(text.slice(Math.max(0, at - 20), at + 30));
  return { at, expected: show(a), actual: show(b) };
};

const report = {
  total: 0, requiresSource: 0, unsupported: 0, supported: 0,
  matchesRich: 0, canonical: 0, canonicalIdentical: 0, blocksMatch: 0,
  hardBreakDocuments: 0, hardBreaks: 0, manualDocuments: 0,
  reasons: {}, mismatches: [], blockMismatches: [], errors: [],
};
for (const file of await walk(path.resolve(library))) {
  const name = path.relative(path.resolve(library), file);
  try {
    const { body, properties } = readMarkdown(await fs.readFile(file, "utf8"));
    const manual = properties.manualLineBreak === true;
    report.total++;
    if (manual) report.manualDocuments++;
    const breaks = countHardBreaks(body);
    if (breaks) { report.hardBreakDocuments++; report.hardBreaks += breaks; }
    if (requiresSource(body, { images: true })) { report.requiresSource++; continue; }
    const edit = toEditText(body, manual);
    if (!edit.supported) {
      report.unsupported++;
      const reason = (report.reasons[edit.reason] ??= { count: 0, examples: [] });
      reason.count++;
      if (reason.examples.length < limit) reason.examples.push(`${name}:${edit.line}`);
      continue;
    }
    report.supported++;
    const rich = richSave(body, manual), saved = fromEditText(edit.text);
    if (saved === rich.markdown) report.matchesRich++;
    else if (report.mismatches.length < limit) report.mismatches.push({ name, ...firstDifference(rich.markdown, saved) });
    if (rich.markdown === body) {
      report.canonical++;
      if (saved === body) report.canonicalIdentical++;
    }
    const lines = edit.text.split("\n"), blocks = editBlocks(lines);
    const count = lines.length ? blocks[lines.length - 1] + 1 : 0;
    if (count === rich.blocks) report.blocksMatch++;
    else if (report.blockMismatches.length < limit) report.blockMismatches.push({ name, rich: rich.blocks, edit: count });
  } catch (error) {
    report.errors.push({ name, message: String(error?.message ?? error) });
  }
}
await fs.rm(output, { recursive: true, force: true });

if (asJson) console.log(JSON.stringify(report, null, 2));
else {
  console.log(`회차 ${report.total}개 (수동 줄바꿈 ${report.manualDocuments}개)`);
  console.log(`- 원문 편집으로 열리는 원고: ${report.requiresSource}개`);
  console.log(`- 지원하지 않는 원고(서식 편집기로 열림): ${report.unsupported}개`);
  for (const [reason, { count, examples }] of Object.entries(report.reasons).sort((a, b) => b[1].count - a[1].count))
    console.log(`    ${reason}: ${count}개  예) ${examples.slice(0, 3).join(", ")}`);
  console.log(`- 지원하는 원고: ${report.supported}개`);
  console.log(`    서식 편집기 저장 결과와 같음: ${report.matchesRich}/${report.supported}`);
  console.log(`    서식 편집기 저장 형식인 원고가 그대로 유지됨: ${report.canonicalIdentical}/${report.canonical}`);
  console.log(`    맨 위 블록 수가 같음: ${report.blocksMatch}/${report.supported}`);
  console.log(`- 강제 줄바꿈: ${report.hardBreaks}개 (원고 ${report.hardBreakDocuments}개)`);
  for (const item of report.mismatches)
    console.log(`  [저장 결과 다름] ${item.name} @${item.at}\n    서식 편집기: ${item.expected}\n    새 편집기:   ${item.actual}`);
  for (const item of report.blockMismatches)
    console.log(`  [블록 수 다름] ${item.name}: 서식 편집기 ${item.rich}, 새 편집기 ${item.edit}`);
  for (const item of report.errors) console.log(`  [오류] ${item.name}: ${item.message}`);
}
process.exitCode = report.mismatches.length || report.blockMismatches.length || report.errors.length ? 1 : 0;

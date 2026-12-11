import Strike from "@tiptap/extension-strike";

/**
 * 취소선은 <s>…</s> 태그로 저장한다. 읽기는 core/text.mjs의 strikeTag가 맡는다.
 * 물결표는 원고의 문장 부호이므로 ~~글~~을 입력하거나 붙여 넣어도 취소선으로 바꾸지 않는다.
 */
export const TagStrike = Strike.extend({
  renderMarkdown: (node, helpers) => `<s>${helpers.renderChildren(node)}</s>`,
  addInputRules() {
    return [];
  },
  addPasteRules() {
    return [];
  },
});

import { BulletList, OrderedList } from "@tiptap/extension-list";

/*
 * 회차 원고용 글머리·번호 목록. 줄 첫머리에 입력한 '- ' · '1. '이 목록으로 바뀌지 않는다(예: '- 끝 -').
 * 원고에 이미 있는 목록은 그대로 읽고, 새 목록은 서식 버튼으로만 만든다.
 */
export const ButtonOnlyBulletList = BulletList.extend({
  addInputRules() {
    return [];
  },
});
export const ButtonOnlyOrderedList = OrderedList.extend({
  addInputRules() {
    return [];
  },
});

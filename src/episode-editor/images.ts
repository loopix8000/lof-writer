import { Facet, type EditorState, type Extension } from "@codemirror/state";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { imageLine, parseImageLine } from "../../core/episode-text.mjs";

export type EditorImage = { src: string; alt: string; title?: string | null; width?: number | null };
export type ImageSource = {
  // 원고의 이미지 경로를 화면에 그릴 주소로 읽는다.
  resolve: (src: string) => Promise<string | null>;
  // 이미지를 작품의 assets/에 저장하고 원고에 쓸 경로를 돌려준다. file이 없으면 파일 선택 창을 띄운다.
  save?: (file?: { name: string; data: string }) => Promise<{ src: string; alt: string } | null>;
};

// 이미지 경로를 화면에 그릴 주소로 읽는 함수. 편집기를 만들 때 넣는다.
export const imageResolver = Facet.define<(src: string) => Promise<string | null>>();

// 이미지 줄 자리에 그리는 그림. 줄의 글(![설명](경로))은 숨긴다.
export class ImageWidget extends WidgetType {
  constructor(readonly image: { src: string; alt: string; title: string | null; width: number | null }) {
    super();
  }
  eq(other: ImageWidget) {
    const a = this.image, b = other.image;
    return a.src === b.src && a.alt === b.alt && a.title === b.title && a.width === b.width;
  }
  private apply(dom: HTMLElement) {
    const img = dom.firstElementChild as HTMLImageElement;
    img.style.width = this.image.width ? `${this.image.width}px` : "";
    img.alt = this.image.alt;
    dom.title = this.image.title || this.image.alt;
  }
  toDOM(view: EditorView) {
    const dom = document.createElement("span");
    dom.className = "md-image";
    const img = document.createElement("img");
    img.draggable = false;
    // 그림을 읽으면 줄 높이가 달라지므로 다시 잰다.
    img.onload = () => view.requestMeasure();
    dom.append(img);
    const src = this.image.src;
    dom.dataset.src = src;
    this.apply(dom);
    const show = (url: string | null) => {
      if (dom.dataset.src !== src) return;
      dom.classList.toggle("missing", !url);
      dom.dataset.missing = `이미지를 찾을 수 없습니다: ${src}`;
      if (url) img.src = url;
      else img.removeAttribute("src");
      view.requestMeasure();
    };
    const resolve = view.state.facet(imageResolver)[0];
    if (/^(https?:|data:)/i.test(src)) show(src);
    else if (resolve) resolve(src).then(show, () => show(null));
    else show(null);
    return dom;
  }
  // 크기나 설명만 바뀌었으면 그림을 다시 읽지 않는다.
  updateDOM(dom: HTMLElement, view: EditorView) {
    if (dom.dataset.src !== this.image.src) return false;
    this.apply(dom);
    view.requestMeasure();
    return true;
  }
  ignoreEvent() {
    return false;
  }
}

// 커서가 이미지 줄에 있으면 그 줄과 이미지 정보.
export function selectedImage(state: EditorState) {
  const selection = state.selection.main;
  if (!selection.empty) return null;
  const line = state.doc.lineAt(selection.head);
  if (!line.text.startsWith("![")) return null;
  const image = parseImageLine(line.text);
  return image ? { from: line.from, to: line.to, number: line.number, image } : null;
}

// 이미지를 넣는다. 빈 줄이면 그 자리에, 글이 있는 줄이면 그 다음 줄에 넣어 그림이 한 줄을 따로 차지하게 한다.
export function insertImage(view: EditorView, image: EditorImage, at?: number) {
  const { state } = view;
  if (state.readOnly) return;
  const line = state.doc.lineAt(Math.min(at ?? state.selection.main.head, state.doc.length));
  const last = line.number === state.doc.lines;
  let insert = line.length ? "\n" + imageLine(image) : imageLine(image);
  // 마지막 줄에 넣었으면 그 아래에 빈 줄을 하나 두어 바로 이어 쓸 수 있게 한다.
  if (last) insert += "\n";
  const from = line.length ? line.to : line.from, end = from + insert.length;
  view.dispatch({
    changes: { from, to: line.to, insert },
    selection: { anchor: last ? end : end + 1 },
    scrollIntoView: true,
    userEvent: "input",
  });
  view.focus();
}

// 고른 이미지의 너비를 바꾼다. null이면 원래 크기다.
export function setImageWidth(view: EditorView, width: number | null) {
  const selected = selectedImage(view.state);
  if (!selected || view.state.readOnly) return;
  const text = imageLine({ ...selected.image, width });
  view.dispatch({
    changes: { from: selected.from, to: selected.to, insert: text },
    selection: { anchor: selected.from + text.length },
    userEvent: "input",
  });
}

export function deleteImage(view: EditorView) {
  const selected = selectedImage(view.state);
  if (!selected || view.state.readOnly) return;
  const { doc } = view.state;
  // 줄째로 지운다. 마지막 줄이면 앞 줄바꿈을 함께 지운다.
  const from = selected.to < doc.length ? selected.from : Math.max(0, selected.from - 1);
  const to = selected.to < doc.length ? selected.to + 1 : selected.to;
  view.dispatch({ changes: { from, to }, selection: { anchor: Math.min(from, doc.length - (to - from)) }, userEvent: "delete" });
}

export const imageFiles = (data: DataTransfer | null) => [...(data?.files || [])].filter((file) => file.type.startsWith("image/"));
const fileData = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
// 붙여 넣거나 끌어 놓은 그림 파일을 차례로 assets/에 저장하고 넣는다.
export async function saveImageFiles(files: File[], save: NonNullable<ImageSource["save"]>, insert: (image: EditorImage) => void) {
  for (const file of files) {
    const image = await save({ name: file.name || "image.png", data: await fileData(file) });
    if (image) insert(image);
  }
}

// 이미지를 누르면 그 이미지를 고른다(커서를 이미지 줄에 둔다). 고른 이미지는 테두리로 표시한다.
export function images(resolve: (src: string) => Promise<string | null>): Extension {
  return [
    imageResolver.of(resolve),
    EditorView.domEventHandlers({
      mousedown(event, view) {
        const element = (event.target as HTMLElement).closest?.(".md-image");
        if (!element || !view.dom.contains(element)) return false;
        event.preventDefault();
        // 모바일에서는 키보드가 뜨지 않게 포커스를 풀고 이미지만 고른다.
        if (view.dom.closest(".mobile-app") && view.hasFocus) view.contentDOM.blur();
        view.dispatch({ selection: { anchor: view.state.doc.lineAt(view.posAtDOM(element)).to } });
        return true;
      },
    }),
    EditorView.decorations.compute(["selection", "doc"], (state) => {
      const selected = selectedImage(state);
      return selected ? Decoration.set([Decoration.line({ class: "ep-image-selected" }).range(selected.from)]) : Decoration.none;
    }),
  ];
}

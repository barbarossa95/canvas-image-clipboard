import { App, ItemView, normalizePath, TFile } from "obsidian";

const SUPPORTED_IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp"]);

interface CanvasNodeData {
  type?: unknown;
  file?: unknown;
}

interface CanvasElement {
  getData?: () => CanvasNodeData;
  isEditing: boolean;
}

interface CanvasPoint {
  x: number;
  y: number;
}

interface CanvasClipboardData {
  nodes?: unknown;
  edges?: unknown;
  center?: CanvasPoint;
  [key: string]: unknown;
}

interface InternalCanvas {
  selection?: Set<CanvasElement>;
  readonly?: boolean;
  wrapperEl?: HTMLElement;
  canvasEl?: { doc?: Document };
  getSelectionData?: () => CanvasClipboardData;
  posCenter?: () => CanvasPoint;
  cloneData?: (data: CanvasClipboardData, offset: CanvasPoint | null) => CanvasClipboardData;
  importData?: (data: CanvasClipboardData, replace: boolean) => Set<CanvasElement>;
  deselectAll?: () => void;
  requestSave?: () => void;
  select?: (element: CanvasElement) => void;
  handlePaste?: (event: ClipboardEvent) => void;
}

interface InternalCanvasView extends ItemView {
  canvas?: InternalCanvas;
}

export type CanvasFileKind = "image" | "file";

export interface SelectedCanvasFileContext {
  file: TFile;
  selectionData: string;
}

/** 图片仍然使用图片数据复制，其他 Vault 文件使用真实文件引用复制。 */
export function getCanvasFileKind(file: TFile): CanvasFileKind {
  return isSupportedImageExtension(file.extension) ? "image" : "file";
}

/** 兼容旧调用方的图片上下文类型别名。 */
export type SelectedCanvasImageContext = SelectedCanvasFileContext;

export function isSupportedImageExtension(extension: string): boolean {
  return SUPPORTED_IMAGE_EXTENSIONS.has(extension.toLowerCase());
}

/**
 * Canvas selection is not part of Obsidian's public API. Keep all access to the
 * internal Canvas object here so a future Obsidian change has one repair point.
 */
function getActiveCanvas(app: App): InternalCanvas | null {
  const view = app.workspace.getActiveViewOfType(ItemView) as InternalCanvasView | null;
  if (!view || view.getViewType() !== "canvas") {
    return null;
  }

  return view.canvas ?? null;
}

export function getSelectedCanvasFileContext(app: App): SelectedCanvasFileContext | null {
  const canvas = getActiveCanvas(app);
  const file = getSelectedFileFromCanvas(app, canvas);
  if (!canvas || !file) {
    return null;
  }

  const selectionData = canvas.getSelectionData?.();
  if (!selectionData || !Array.isArray(selectionData.nodes) || !Array.isArray(selectionData.edges)) {
    return null;
  }

  return {
    file,
    selectionData: JSON.stringify(selectionData)
  };
}

export function getSelectedFileFromCanvas(app: App, canvas: InternalCanvas | null): TFile | null {
  const selection = canvas?.selection;
  if (!selection || selection.size !== 1) {
    return null;
  }

  const element = selection.values().next().value as CanvasElement | undefined;
  const isEditing = element?.isEditing;

  if (isEditing) {
    return null;
  }
  
  const data = element?.getData?.();
  if (data?.type !== "file" || typeof data.file !== "string") {
    return null;
  }

  const abstractFile = app.vault.getAbstractFileByPath(normalizePath(data.file));
  if (!(abstractFile instanceof TFile)) {
    return null;
  }

  return abstractFile;
}

export function getSelectedCanvasImageContext(app: App): SelectedCanvasImageContext | null {
  const context = getSelectedCanvasFileContext(app);
  return context && getCanvasFileKind(context.file) === "image" ? context : null;
}

export function getSelectedCanvasImageFile(app: App): TFile | null {
  const file = getSelectedFileFromCanvas(app, getActiveCanvas(app));
  return file && getCanvasFileKind(file) === "image" ? file : null;
}

/**
 * Obsidian dispatches paste directly to the active Canvas instance before a
 * document-level listener can observe it. Wrap only that instance, and return
 * a cleanup function that restores its exact previous state.
 */
export function installCanvasPasteInterceptor(
  app: App,
  interceptor: (event: ClipboardEvent) => boolean
): (() => void) | null {
  const canvas = getActiveCanvas(app);
  const originalHandlePaste = canvas?.handlePaste;
  if (!canvas || !originalHandlePaste) {
    return null;
  }

  const hadOwnHandler = Object.prototype.hasOwnProperty.call(canvas, "handlePaste");
  const wrappedHandlePaste = (event: ClipboardEvent): void => {
    if (!interceptor(event)) {
      originalHandlePaste.call(canvas, event);
    }
  };
  canvas.handlePaste = wrappedHandlePaste;

  return () => {
    if (canvas.handlePaste !== wrappedHandlePaste) {
      return;
    }

    if (hadOwnHandler) {
      canvas.handlePaste = originalHandlePaste;
    } else {
      delete canvas.handlePaste;
    }
  };
}

/**
 * Replays the same clone/import sequence used by Obsidian's native Canvas paste.
 * Returning false leaves the paste event untouched so Obsidian can handle it.
 */
export function pasteCanvasSelectionData(app: App, serializedData: string): boolean {
  const canvas = getActiveCanvas(app);
  if (!canvas || canvas.readonly || !canvas.wrapperEl || canvas.canvasEl?.doc?.activeElement !== canvas.wrapperEl) {
    return false;
  }

  const { posCenter, cloneData, importData, deselectAll, requestSave, select } = canvas;
  if (!posCenter || !cloneData || !importData || !deselectAll || !requestSave || !select) {
    return false;
  }

  const data = JSON.parse(serializedData) as CanvasClipboardData;
  if (!Array.isArray(data.nodes) || !Array.isArray(data.edges)) {
    return false;
  }

  const pasteCenter = posCenter.call(canvas);
  const offset = data.center
    ? { x: pasteCenter.x - data.center.x, y: pasteCenter.y - data.center.y }
    : null;
  const clonedData = cloneData.call(canvas, data, offset);
  const importedElements = importData.call(canvas, clonedData, false);

  deselectAll.call(canvas);
  requestSave.call(canvas);
  importedElements.forEach((element) => select.call(canvas, element));
  return true;
}

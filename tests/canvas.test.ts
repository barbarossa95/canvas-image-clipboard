import { beforeEach, describe, expect, it, vi } from "vitest";

const { MockItemView, MockTFile } = vi.hoisted(() => {
  class HoistedMockItemView {}

  class HoistedMockTFile {
    extension: string;

    constructor(extension: string) {
      this.extension = extension;
    }
  }

  return {
    MockItemView: HoistedMockItemView,
    MockTFile: HoistedMockTFile
  };
});

vi.mock("obsidian", () => ({
  ItemView: MockItemView,
  TFile: MockTFile,
  normalizePath: (path: string) => path.replace(/^\/+/, "")
}));

import {
  getCanvasFileKind,
  getSelectedCanvasFileContext,
  getSelectedCanvasImageContext,
  getSelectedCanvasImageFile,
  isSupportedImageExtension,
  installCanvasPasteInterceptor,
  pasteCanvasSelectionData,
  getSelectedFileFromCanvas
} from "../src/canvas";

function createApp(options: {
  viewType?: string;
  selection?: unknown[];
  file?: InstanceType<typeof MockTFile> | null;
}) {
  const selection = new Set(options.selection ?? []);
  const view = {
    getViewType: () => options.viewType ?? "canvas",
    canvas: { selection }
  };

  return {
    workspace: {
      getActiveViewOfType: () => view
    },
    vault: {
      getAbstractFileByPath: () => options.file ?? null
    }
  };
}

function node(data: unknown, isEditing: boolean = false) {
  return { getData: () => data, isEditing };
}

describe("getSelectedCanvasImageFile", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns the selected supported image file", () => {
    const file = new MockTFile("png");
    const app = createApp({ selection: [node({ type: "file", file: "Images/test.png" })], file });
    expect(getSelectedCanvasImageFile(app as never)).toBe(file);
  });

  it("captures Obsidian's native Canvas selection data with the image file", () => {
    const file = new MockTFile("png");
    const app = createApp({ selection: [node({ type: "file", file: "Images/test.png" })], file });
    const selectionData = {
      nodes: [{ id: "image", type: "file", file: "Images/test.png" }],
      edges: [],
      center: { x: 10, y: 20 }
    };
    (app.workspace.getActiveViewOfType() as never as { canvas: { getSelectionData(): unknown } }).canvas.getSelectionData = () => selectionData;

    const context = getSelectedCanvasImageContext(app as never);
    expect(context?.file).toBe(file);
    expect(JSON.parse(context?.selectionData ?? "null")).toEqual(selectionData);
  });

  it.each(["png", "jpg", "jpeg", "webp", "PNG"])("supports the %s extension", (extension) => {
    expect(isSupportedImageExtension(extension)).toBe(true);
  });

  it.each([
    ["a non-Canvas view", { viewType: "markdown", selection: [node({ type: "file", file: "a.png" })], file: new MockTFile("png") }],
    ["no selection", { selection: [], file: new MockTFile("png") }],
    ["multiple selected nodes", { selection: [node({ type: "file", file: "a.png" }), node({ type: "file", file: "b.png" })], file: new MockTFile("png") }],
    ["a text node", { selection: [node({ type: "text", text: "hello" })], file: null }],
    ["a non-image file", { selection: [node({ type: "file", file: "note.md" })], file: new MockTFile("md") }],
    ["a missing file", { selection: [node({ type: "file", file: "missing.png" })], file: null }]
  ])("returns null for %s", (_label, options) => {
    expect(getSelectedCanvasImageFile(createApp(options as never) as never)).toBeNull();
  });
});

describe("getSelectedCanvasFileContext", () => {
  it("returns a selected Markdown file and preserves Canvas selection data", () => {
    const file = new MockTFile("md");
    const app = createApp({ selection: [node({ type: "file", file: "Notes/test.md" })], file });
    const selectionData = { nodes: [{ type: "file", file: "Notes/test.md" }], edges: [] };
    (app.workspace.getActiveViewOfType() as never as { canvas: { getSelectionData(): unknown } }).canvas.getSelectionData = () => selectionData;

    expect(getSelectedCanvasFileContext(app as never)).toEqual({ file, selectionData: JSON.stringify(selectionData) });
  });

  it("returns a selected image file without filtering it out", () => {
    const file = new MockTFile("png");
    const app = createApp({ selection: [node({ type: "file", file: "Images/test.png" })], file });
    (app.workspace.getActiveViewOfType() as never as { canvas: { getSelectionData(): unknown } }).canvas.getSelectionData = () => ({ nodes: [], edges: [] });

    expect(getSelectedCanvasFileContext(app as never)?.file).toBe(file);
  });
});

describe("getCanvasFileKind", () => {
  it.each([["png", "image"], ["jpg", "image"], ["jpeg", "image"], ["webp", "image"], ["PNG", "image"], ["md", "file"], ["TXT", "file"]])(
    "classifies %s as %s",
    (extension, kind) => expect(getCanvasFileKind(new MockTFile(extension) as never)).toBe(kind)
  );
});

describe("pasteCanvasSelectionData", () => {
  it("clones and imports the node like Obsidian's native Canvas paste", () => {
    const wrapperEl = {};
    const importedElement = {};
    const cloneData = vi.fn((data, offset) => ({ ...data, offset }));
    const importData = vi.fn(() => new Set([importedElement]));
    const deselectAll = vi.fn();
    const requestSave = vi.fn();
    const select = vi.fn();
    const canvas = {
      wrapperEl,
      canvasEl: { doc: { activeElement: wrapperEl } },
      posCenter: () => ({ x: 110, y: 220 }),
      cloneData,
      importData,
      deselectAll,
      requestSave,
      select
    };
    const app = {
      workspace: {
        getActiveViewOfType: () => ({ getViewType: () => "canvas", canvas })
      }
    };
    const data = JSON.stringify({
      nodes: [{ id: "image", type: "file", file: "Images/test.png" }],
      edges: [],
      center: { x: 10, y: 20 }
    });

    expect(pasteCanvasSelectionData(app as never, data)).toBe(true);
    expect(cloneData).toHaveBeenCalledWith(expect.anything(), { x: 100, y: 200 });
    expect(importData).toHaveBeenCalledWith(expect.objectContaining({ offset: { x: 100, y: 200 } }), false);
    expect(deselectAll).toHaveBeenCalledOnce();
    expect(requestSave).toHaveBeenCalledOnce();
    expect(select).toHaveBeenCalledWith(importedElement);
  });

  it("does not intercept paste when the Canvas itself is not focused", () => {
    const wrapperEl = {};
    const app = {
      workspace: {
        getActiveViewOfType: () => ({
          getViewType: () => "canvas",
          canvas: {
            wrapperEl,
            canvasEl: { doc: { activeElement: {} } }
          }
        })
      }
    };

    expect(pasteCanvasSelectionData(app as never, JSON.stringify({ nodes: [], edges: [] }))).toBe(false);
  });
});

describe("installCanvasPasteInterceptor", () => {
  it("handles matching pastes before Obsidian and restores the original handler", () => {
    const originalHandlePaste = vi.fn();
    const interceptor = vi.fn(() => true);
    const canvas = { handlePaste: originalHandlePaste };
    const app = {
      workspace: {
        getActiveViewOfType: () => ({ getViewType: () => "canvas", canvas })
      }
    };
    const event = {} as ClipboardEvent;

    const restore = installCanvasPasteInterceptor(app as never, interceptor);
    canvas.handlePaste(event);
    expect(interceptor).toHaveBeenCalledWith(event);
    expect(originalHandlePaste).not.toHaveBeenCalled();

    restore?.();
    canvas.handlePaste(event);
    expect(originalHandlePaste).toHaveBeenCalledWith(event);
  });

  it("forwards non-matching pastes to Obsidian", () => {
    const originalHandlePaste = vi.fn();
    const canvas = { handlePaste: originalHandlePaste };
    const app = {
      workspace: {
        getActiveViewOfType: () => ({ getViewType: () => "canvas", canvas })
      }
    };
    const event = {} as ClipboardEvent;

    installCanvasPasteInterceptor(app as never, () => false);
    canvas.handlePaste(event);
    expect(originalHandlePaste).toHaveBeenCalledWith(event);
  });
});

describe("getSelectedFileFromCanvas", () => {
    it("returns null when selection is undefined", () => {
      const canvas = {} as never;
      expect(getSelectedFileFromCanvas(createApp({}) as never, canvas)).toBeNull();
    });

    it("returns null when selection is in editing mode", () => {
      const canvas = {} as never;
      const file = new MockTFile("md");
      
      expect(getSelectedFileFromCanvas(createApp({ selection: [node({ type: "file", file: "note.md"}, true)], file}) as never, canvas)).toBeNull();
    });

    it("returns md file when selection is not in editing mode", () => {
      const file = new MockTFile("md");
      const selection = new Set([node({ type: "file", file: "note.md"}, false)]);
      const canvas = {
        selection
      } as never;
      
      const app = createApp({ selection: [node({ type: "file", file: "note.md"}, false)], file}) as never

      expect(getSelectedFileFromCanvas(app, canvas)).toBe(file);
    });

    it("returns image file when selection is not in editing mode", () => {
      const file = new MockTFile("png");
      const selection = new Set([node({ type: "file", file: "Images/test.png" }, false)]);
      const canvas = {
        selection
      } as never;
      
      const app = createApp({ selection: [node({ type: "file", file: "Images/test.png" }, false)], file}) as never

      expect(getSelectedFileFromCanvas(app, canvas)).toBe(file);
    });
})


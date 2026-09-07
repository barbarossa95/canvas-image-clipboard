import { Notice, Plugin, type Hotkey, type KeymapEventHandler } from "obsidian";
import {
  getCanvasFileKind,
  getSelectedCanvasFileContext,
  installCanvasPasteInterceptor,
  pasteCanvasSelectionData,
  type CanvasFileKind,
  type SelectedCanvasFileContext
} from "./canvas";
import {
  copyImageFileToClipboard,
  copyRegularFileToClipboard,
  isCurrentClipboardFile,
  isCurrentClipboardImage
} from "./clipboard";
import { DEFAULT_COPY_HOTKEY, cloneHotkey, normalizeStoredHotkey } from "./hotkey";
import { CanvasImageClipboardSettingTab } from "./settings";

interface CopiedCanvasFile {
  kind: CanvasFileKind;
  clipboardSignature: string;
  selectionData: string;
}

interface CanvasImageClipboardSettings {
  copyHotkey: Hotkey;
}

export default class CanvasImageClipboardPlugin extends Plugin {
  settings: CanvasImageClipboardSettings = {
    copyHotkey: cloneHotkey(DEFAULT_COPY_HOTKEY)
  };

  private copiedCanvasFile: CopiedCanvasFile | null = null;
  private copyHotkeyHandler: KeymapEventHandler | null = null;
  private restoreCanvasPasteInterceptor: (() => void) | null = null;

  async onload(): Promise<void> {
    const storedSettings = (await this.loadData()) as Partial<CanvasImageClipboardSettings> | null;
    this.settings.copyHotkey = normalizeStoredHotkey(storedSettings?.copyHotkey);

    this.addCommand({
      id: "copy-selected-canvas-image-to-clipboard",
      name: "Copy selected Canvas file to clipboard",
      checkCallback: (checking) => {
        const context = getSelectedCanvasFileContext(this.app);
        if (!context) {
          return false;
        }

        if (!checking) {
          void this.copyFile(context);
        }
        return true;
      }
    });

    this.addSettingTab(new CanvasImageClipboardSettingTab(this));
    this.registerCopyHotkey();
    this.register(() => this.unregisterCopyHotkey());
  }

  onunload(): void {
    this.restoreCanvasPasteInterceptor?.();
  }

  async setCopyHotkey(hotkey: Hotkey): Promise<void> {
    this.settings.copyHotkey = normalizeStoredHotkey(hotkey);
    await this.saveData(this.settings);
    this.registerCopyHotkey();
  }

  private registerCopyHotkey(): void {
    this.unregisterCopyHotkey();
    const { modifiers, key } = this.settings.copyHotkey;
    this.copyHotkeyHandler = this.app.scope.register(modifiers, key, () => {
      const context = getSelectedCanvasFileContext(this.app);
      if (!context) {
        return;
      }

      void this.copyFile(context);
      return false;
    });
  }

  private unregisterCopyHotkey(): void {
    if (!this.copyHotkeyHandler) {
      return;
    }

    this.app.scope.unregister(this.copyHotkeyHandler);
    this.copyHotkeyHandler = null;
  }

  private async copyFile(context: SelectedCanvasFileContext): Promise<void> {
    this.restoreCanvasPasteInterceptor?.();
    this.restoreCanvasPasteInterceptor = null;
    this.copiedCanvasFile = null;
    const kind = getCanvasFileKind(context.file);
    try {
      const clipboardSignature = kind === "image"
        ? await copyImageFileToClipboard(this.app.vault, context.file)
        : await copyRegularFileToClipboard(this.app.vault, context.file);
      if (clipboardSignature) {
        this.copiedCanvasFile = {
          kind,
          clipboardSignature,
          selectionData: context.selectionData
        };
        this.restoreCanvasPasteInterceptor = installCanvasPasteInterceptor(this.app, (event) => this.handleCanvasPaste(event));
      }
      new Notice(kind === "image" ? "Image copied to clipboard" : "File copied to clipboard", 1600);
    } catch (error) {
      console.error(`[Canvas Image Clipboard] Failed to copy ${kind}.`, error);
      new Notice(kind === "image" ? "Failed to copy image" : "Failed to copy file", 3000);
    }
  }

  private handleCanvasPaste(event: ClipboardEvent): boolean {
    const copied = this.copiedCanvasFile;
    if (!copied) {
      return false;
    }

    const clipboardMatches = copied.kind === "image"
      ? isCurrentClipboardImage(copied.clipboardSignature)
      : isCurrentClipboardFile(copied.clipboardSignature);
    if (!clipboardMatches) {
      this.copiedCanvasFile = null;
      this.restoreCanvasPasteInterceptor?.();
      this.restoreCanvasPasteInterceptor = null;
      return false;
    }

    try {
      if (!pasteCanvasSelectionData(this.app, copied.selectionData)) {
        return false;
      }

      event.preventDefault();
      event.stopImmediatePropagation();
      return true;
    } catch (error) {
      console.error("[Canvas Image Clipboard] Failed to paste the Canvas file reference.", error);
      return false;
    }
  }
}

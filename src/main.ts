import { Notice, Plugin, type Hotkey, type KeymapEventHandler } from "obsidian";
import {
  getSelectedCanvasImageContext,
  installCanvasPasteInterceptor,
  pasteCanvasSelectionData,
  type SelectedCanvasImageContext
} from "./canvas";
import { copyImageFileToClipboard, isCurrentClipboardImage } from "./clipboard";
import { DEFAULT_COPY_HOTKEY, cloneHotkey, normalizeStoredHotkey } from "./hotkey";
import { CanvasImageClipboardSettingTab } from "./settings";

interface CopiedCanvasImage {
  clipboardImageSignature: string;
  selectionData: string;
}

interface CanvasImageClipboardSettings {
  copyHotkey: Hotkey;
}

export default class CanvasImageClipboardPlugin extends Plugin {
  settings: CanvasImageClipboardSettings = {
    copyHotkey: cloneHotkey(DEFAULT_COPY_HOTKEY)
  };

  private copiedCanvasImage: CopiedCanvasImage | null = null;
  private copyHotkeyHandler: KeymapEventHandler | null = null;
  private restoreCanvasPasteInterceptor: (() => void) | null = null;

  async onload(): Promise<void> {
    const storedSettings = (await this.loadData()) as Partial<CanvasImageClipboardSettings> | null;
    this.settings.copyHotkey = normalizeStoredHotkey(storedSettings?.copyHotkey);

    this.addCommand({
      id: "copy-selected-canvas-image-to-clipboard",
      name: "Copy selected Canvas image to clipboard",
      checkCallback: (checking) => {
        const context = getSelectedCanvasImageContext(this.app);
        if (!context) {
          return false;
        }

        if (!checking) {
          void this.copyImage(context);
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
      const context = getSelectedCanvasImageContext(this.app);
      if (!context) {
        return;
      }

      void this.copyImage(context);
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

  private async copyImage(context: SelectedCanvasImageContext): Promise<void> {
    this.restoreCanvasPasteInterceptor?.();
    this.restoreCanvasPasteInterceptor = null;
    this.copiedCanvasImage = null;
    try {
      const clipboardImageSignature = await copyImageFileToClipboard(this.app.vault, context.file);
      if (clipboardImageSignature) {
        this.copiedCanvasImage = {
          clipboardImageSignature,
          selectionData: context.selectionData
        };
        this.restoreCanvasPasteInterceptor = installCanvasPasteInterceptor(
          this.app,
          (event) => this.handleCanvasPaste(event)
        );
      }
      new Notice("Image copied to clipboard", 1600);
    } catch (error) {
      console.error("[Canvas Image Clipboard] Failed to copy image.", error);
      new Notice("Failed to copy image", 3000);
    }
  }

  private handleCanvasPaste(event: ClipboardEvent): boolean {
    const copied = this.copiedCanvasImage;
    if (!copied) {
      return false;
    }

    if (!isCurrentClipboardImage(copied.clipboardImageSignature)) {
      this.copiedCanvasImage = null;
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
      console.error("[Canvas Image Clipboard] Failed to paste the Canvas image reference.", error);
      return false;
    }
  }
}

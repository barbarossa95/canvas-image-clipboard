import { Platform, PluginSettingTab, Setting } from "obsidian";
import {
  DEFAULT_COPY_HOTKEY,
  cloneHotkey,
  formatHotkey,
  hotkeyFromKeyboardEvent
} from "./hotkey";
import type CanvasImageClipboardPlugin from "./main";

export class CanvasImageClipboardSettingTab extends PluginSettingTab {
  constructor(private readonly owner: CanvasImageClipboardPlugin) {
    super(owner.app, owner);
  }

  display(): void {
    this.containerEl.empty();

    const defaultShortcut = formatHotkey(DEFAULT_COPY_HOTKEY, Platform.isMacOS);
    this.containerEl.createEl("p", {
      text: `Canvas Image Clipboard works in the background with your usual copy shortcut. By default, select an image or file in Canvas and press ${defaultShortcut}. Images paste as actual image data in external apps, while regular files paste as actual files in Finder and other apps that accept file attachments. Pasting inside Canvas keeps Obsidian's normal node-copy behavior. If the default shortcut conflicts with another command or does not work as expected, set a different shortcut below.`
    });

    const shortcutSetting = new Setting(this.containerEl)
      .setName("Copy Canvas file shortcut")
      .setDesc("Click the field, then press the key combination you want to use. Changes take effect immediately.");

    shortcutSetting.addText((text) => {
      text
        .setValue(formatHotkey(this.owner.settings.copyHotkey, Platform.isMacOS))
        .setPlaceholder("Press a shortcut");
      text.inputEl.readOnly = true;
      text.inputEl.setAttr("aria-label", "Copy Canvas file shortcut");

      text.inputEl.addEventListener("keydown", (event) => {
        event.preventDefault();
        event.stopPropagation();

        if (event.key === "Escape") {
          text.inputEl.blur();
          return;
        }

        const hotkey = hotkeyFromKeyboardEvent(event, Platform.isMacOS);
        if (!hotkey) {
          return;
        }

        void this.owner.setCopyHotkey(hotkey).then(() => {
          text.setValue(formatHotkey(hotkey, Platform.isMacOS));
          shortcutSetting.setErrorMessage(null);
        });
      });
    });

    shortcutSetting.addExtraButton((button) => {
      button
        .setIcon("reset")
        .setTooltip("Restore default shortcut")
        .onClick(() => {
          void this.owner.setCopyHotkey(cloneHotkey(DEFAULT_COPY_HOTKEY)).then(() => this.display());
        });
    });
  }
}

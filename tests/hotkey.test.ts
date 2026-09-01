import { describe, expect, it } from "vitest";
import {
  DEFAULT_COPY_HOTKEY,
  formatHotkey,
  hotkeyFromKeyboardEvent,
  normalizeStoredHotkey
} from "../src/hotkey";

function keyboardEvent(overrides: Partial<{
  altKey: boolean;
  ctrlKey: boolean;
  key: string;
  metaKey: boolean;
  shiftKey: boolean;
}> = {}) {
  return {
    altKey: false,
    ctrlKey: false,
    key: "c",
    metaKey: false,
    shiftKey: false,
    ...overrides
  };
}

describe("hotkey settings", () => {
  it("defaults to Mod+C when stored data is missing or invalid", () => {
    expect(normalizeStoredHotkey(undefined)).toEqual(DEFAULT_COPY_HOTKEY);
    expect(normalizeStoredHotkey({ modifiers: [], key: "C" })).toEqual(DEFAULT_COPY_HOTKEY);
  });

  it("captures Cmd+Shift+C on macOS", () => {
    expect(hotkeyFromKeyboardEvent(keyboardEvent({ metaKey: true, shiftKey: true }), true)).toEqual({
      modifiers: ["Mod", "Shift"],
      key: "C"
    });
  });

  it("captures Ctrl+Shift+C as Mod+Shift+C outside macOS", () => {
    expect(hotkeyFromKeyboardEvent(keyboardEvent({ ctrlKey: true, shiftKey: true }), false)).toEqual({
      modifiers: ["Mod", "Shift"],
      key: "C"
    });
  });

  it("rejects modifier-only and unmodified shortcuts", () => {
    expect(hotkeyFromKeyboardEvent(keyboardEvent({ key: "Meta", metaKey: true }), true)).toBeNull();
    expect(hotkeyFromKeyboardEvent(keyboardEvent(), true)).toBeNull();
  });

  it("formats shortcuts for the current platform", () => {
    expect(formatHotkey({ modifiers: ["Mod", "Shift"], key: "C" }, true)).toBe("Cmd + Shift + C");
    expect(formatHotkey({ modifiers: ["Mod", "Shift"], key: "C" }, false)).toBe("Ctrl + Shift + C");
  });
});

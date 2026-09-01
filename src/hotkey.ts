import type { Hotkey, Modifier } from "obsidian";

export const DEFAULT_COPY_HOTKEY: Hotkey = {
  modifiers: ["Mod"],
  key: "C"
};

interface KeyboardShortcutEvent {
  altKey: boolean;
  ctrlKey: boolean;
  key: string;
  metaKey: boolean;
  shiftKey: boolean;
}

const MODIFIER_KEYS = new Set(["Alt", "AltGraph", "Control", "Meta", "Shift"]);
const VALID_MODIFIERS = new Set<Modifier>(["Mod", "Ctrl", "Meta", "Shift", "Alt"]);

export function normalizeStoredHotkey(value: unknown): Hotkey {
  if (!isHotkey(value)) {
    return cloneHotkey(DEFAULT_COPY_HOTKEY);
  }

  return {
    modifiers: [...value.modifiers],
    key: normalizeKey(value.key)
  };
}

export function hotkeyFromKeyboardEvent(event: KeyboardShortcutEvent, isMacOS: boolean): Hotkey | null {
  if (!event.key || MODIFIER_KEYS.has(event.key) || event.key === "Dead") {
    return null;
  }

  const modifiers: Modifier[] = [];
  if (isMacOS ? event.metaKey : event.ctrlKey) {
    modifiers.push("Mod");
  }
  if (isMacOS ? event.ctrlKey : event.metaKey) {
    modifiers.push(isMacOS ? "Ctrl" : "Meta");
  }
  if (event.altKey) {
    modifiers.push("Alt");
  }
  if (event.shiftKey) {
    modifiers.push("Shift");
  }

  // An unmodified printable key would interfere with normal text entry.
  if (modifiers.length === 0) {
    return null;
  }

  return {
    modifiers,
    key: normalizeKey(event.key)
  };
}

export function formatHotkey(hotkey: Hotkey, isMacOS: boolean): string {
  const modifierLabels: Record<Modifier, string> = {
    Mod: isMacOS ? "Cmd" : "Ctrl",
    Ctrl: "Ctrl",
    Meta: isMacOS ? "Cmd" : "Meta",
    Shift: "Shift",
    Alt: isMacOS ? "Option" : "Alt"
  };
  const keyLabel = hotkey.key === " " ? "Space" : hotkey.key;
  return [...hotkey.modifiers.map((modifier) => modifierLabels[modifier]), keyLabel].join(" + ");
}

export function cloneHotkey(hotkey: Hotkey): Hotkey {
  return {
    modifiers: [...hotkey.modifiers],
    key: hotkey.key
  };
}

function isHotkey(value: unknown): value is Hotkey {
  if (!value || typeof value !== "object") {
    return false;
  }

  const candidate = value as Partial<Hotkey>;
  return Boolean(
    typeof candidate.key === "string" &&
    candidate.key.length > 0 &&
    Array.isArray(candidate.modifiers) &&
    candidate.modifiers.length > 0 &&
    candidate.modifiers.every((modifier) => VALID_MODIFIERS.has(modifier))
  );
}

function normalizeKey(key: string): string {
  return key.length === 1 ? key.toUpperCase() : key;
}

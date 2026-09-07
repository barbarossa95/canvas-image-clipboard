import { describe, expect, it } from "vitest";

import {
  getClipboardSignature,
  getImageMimeType,
  getVaultFileUrl
} from "../src/clipboard";

class MockTFile {
  constructor(public readonly path: string, public readonly extension: string) {}
}

function vault(basePath = "/Users/test/Vault") {
  return {
    adapter: { getBasePath: () => basePath }
  };
}

describe("getImageMimeType", () => {
  it.each([
    ["png", "image/png"],
    ["jpg", "image/jpeg"],
    ["jpeg", "image/jpeg"],
    ["webp", "image/webp"],
    ["WEBP", "image/webp"]
  ])("maps %s to %s", (extension, mimeType) => {
    expect(getImageMimeType(extension)).toBe(mimeType);
  });

  it("rejects unsupported extensions", () => {
    expect(getImageMimeType("gif")).toBeNull();
  });
});

describe("regular file clipboard", () => {
  it("creates a properly encoded file URL", () => {
    const file = new MockTFile("Notes/My Notes/测试 #1%.md", "md");
    expect(getVaultFileUrl(vault() as never, file as never)).toBe(
      "file:///Users/test/Vault/Notes/My%20Notes/%E6%B5%8B%E8%AF%95%20%231%25.md"
    );
  });

  it("produces different identities for different files and text", () => {
    const fileA = Buffer.from("file:///Users/test/a.md\0", "utf8");
    const fileB = Buffer.from("file:///Users/test/b.md\0", "utf8");
    const text = Buffer.from("plain text", "utf8");
    const signature = getClipboardSignature(fileA);
    expect(getClipboardSignature(fileA)).toBe(signature);
    expect(getClipboardSignature(fileB)).not.toBe(signature);
    expect(getClipboardSignature(text)).not.toBe(signature);
  });
});

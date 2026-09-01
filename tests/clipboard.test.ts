import { describe, expect, it } from "vitest";
import { getImageMimeType } from "../src/clipboard";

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

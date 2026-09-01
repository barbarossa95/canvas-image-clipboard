import type { TFile, Vault } from "obsidian";

interface NativeImageLike {
  isEmpty(): boolean;
  toPNG(): Buffer;
}

interface ElectronClipboardApi {
  clipboard: {
    writeImage(image: NativeImageLike): void;
    readImage(): NativeImageLike;
  };
  nativeImage: {
    createFromBuffer(buffer: Buffer): NativeImageLike;
  };
}

const MIME_TYPES: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp"
};

export function getImageMimeType(extension: string): string | null {
  return MIME_TYPES[extension.toLowerCase()] ?? null;
}

async function convertToPng(binary: ArrayBuffer, mimeType: string): Promise<ArrayBuffer> {
  const source = new Blob([binary], { type: mimeType });
  const bitmap = await createImageBitmap(source);

  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Could not create a 2D canvas context");
    }

    context.drawImage(bitmap, 0, 0);
    const png = await canvas.convertToBlob({ type: "image/png" });
    return png.arrayBuffer();
  } finally {
    bitmap.close();
  }
}

function getBinarySignature(binary: ArrayBuffer | Buffer): string {
  const buffer = binary instanceof ArrayBuffer ? Buffer.from(binary) : binary;
  let hash = 0x811c9dc5;
  for (const byte of buffer) {
    hash = Math.imul(hash ^ byte, 0x01000193);
  }
  return `${buffer.length}:${hash >>> 0}`;
}

function getElectronClipboard(): ElectronClipboardApi {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Desktop community plugins access Electron through CommonJS require.
  return require("electron") as ElectronClipboardApi;
}

function writeWithElectron(binary: ArrayBuffer): string {
  const electron = getElectronClipboard();
  const image = electron.nativeImage.createFromBuffer(Buffer.from(binary));
  if (image.isEmpty()) {
    throw new Error("Electron could not decode the selected image");
  }

  electron.clipboard.writeImage(image);
  const clipboardImage = electron.clipboard.readImage();
  if (clipboardImage.isEmpty()) {
    throw new Error("Electron could not read back the copied image");
  }

  return getBinarySignature(clipboardImage.toPNG());
}

async function writeWithWebClipboard(pngBinary: ArrayBuffer): Promise<void> {
  if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
    throw new Error("No image clipboard API is available");
  }

  const blob = new Blob([pngBinary], { type: "image/png" });
  await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
}

export function isCurrentClipboardImage(signature: string): boolean {
  try {
    const image = getElectronClipboard().clipboard.readImage();
    return !image.isEmpty() && getBinarySignature(image.toPNG()) === signature;
  } catch {
    return false;
  }
}

export async function copyImageFileToClipboard(vault: Vault, file: TFile): Promise<string | null> {
  const mimeType = getImageMimeType(file.extension);
  if (!mimeType) {
    throw new Error(`Unsupported image extension: ${file.extension}`);
  }

  const sourceBinary = await vault.readBinary(file);
  const clipboardBinary = mimeType === "image/webp"
    ? await convertToPng(sourceBinary, mimeType)
    : sourceBinary;

  try {
    return writeWithElectron(clipboardBinary);
  } catch (electronError) {
    console.warn("[Canvas Image Clipboard] Electron clipboard failed; using web clipboard fallback.", electronError);
    const pngBinary = mimeType === "image/png" || mimeType === "image/webp"
      ? clipboardBinary
      : await convertToPng(sourceBinary, mimeType);
    await writeWithWebClipboard(pngBinary);
    return null;
  }
}

import type { TFile, Vault } from "obsidian";

interface NativeImageLike {
  isEmpty(): boolean;
  toPNG(): Buffer;
}

interface ElectronClipboardApi {
  clipboard: {
    writeImage(image: NativeImageLike): void;
    readImage(): NativeImageLike;
    write?: (items: unknown[]) => Promise<void>;
    writeBuffer(format: string, buffer: Buffer): void;
    readBuffer?: (format: string) => Buffer;
  };
  nativeImage: {
    createFromBuffer(buffer: Buffer): NativeImageLike;
  };
  ClipboardItem?: new (data: Record<string, Blob | string>) => unknown;
}

interface NodePathApi {
  resolve(...paths: string[]): string;
}

interface NodeUrlApi {
  pathToFileURL(path: string): { href: string };
}

const MIME_TYPES: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp"
};

const MACOS_FILE_LIST_FORMAT = 'electron application/osclipboard;format="NSFilenamesPboardType"';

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

function getNodePath(): NodePathApi {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Desktop community plugins use Node's path API through CommonJS.
  return require("node:path") as NodePathApi;
}

function getNodeUrl(): NodeUrlApi {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Desktop community plugins use Node's URL API through CommonJS.
  return require("node:url") as NodeUrlApi;
}

export function getVaultFileUrl(vault: Vault, file: TFile): string {
  return getNodeUrl().pathToFileURL(getVaultFilePath(vault, file)).href;
}

function getVaultFilePath(vault: Vault, file: TFile): string {
  const adapter = vault.adapter as { getBasePath?: () => string };
  const basePath = adapter.getBasePath?.();
  if (!basePath) {
    throw new Error("The Vault adapter does not expose a local base path");
  }

  return getNodePath().resolve(basePath, file.path);
}

function getClipboardBufferSignature(buffer: Buffer): string {
  return getBinarySignature(buffer);
}

export function getClipboardSignature(buffer: Buffer): string {
  return getClipboardBufferSignature(buffer);
}

function getCurrentFileClipboardBuffer(electron: ElectronClipboardApi): Buffer | null {
  if (!electron.clipboard.readBuffer) {
    return null;
  }

  const nativeFileList = electron.clipboard.readBuffer("NSFilenamesPboardType");
  if (nativeFileList.length > 0) {
    return nativeFileList;
  }

  const nativeFileUrl = electron.clipboard.readBuffer("public.file-url");
  if (nativeFileUrl.length > 0) {
    return nativeFileUrl;
  }

  const uriList = electron.clipboard.readBuffer("text/uri-list");
  return uriList.length > 0 ? uriList : null;
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function createMacOSFileListPayload(absolutePath: string): Buffer {
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><array><string>${escapeXml(absolutePath)}</string></array></plist>`;
  return Buffer.from(plist, "utf8");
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

export function isCurrentClipboardFile(signature: string): boolean {
  try {
    const buffer = getCurrentFileClipboardBuffer(getElectronClipboard());
    return buffer !== null && getClipboardBufferSignature(buffer) === signature;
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

export async function copyRegularFileToClipboard(vault: Vault, file: TFile): Promise<string> {
  const fileUrl = getVaultFileUrl(vault, file);
  const electron = getElectronClipboard();

  if (electron.clipboard.write && electron.ClipboardItem) {
    await electron.clipboard.write([
      new electron.ClipboardItem({
        "text/uri-list": `${fileUrl}\r\n`,
        [MACOS_FILE_LIST_FORMAT]: createMacOSFileListPayload(getVaultFilePath(vault, file)).toString("utf8")
      })
    ]);
    // Obsidian 1.13.7 的 Electron 还需要公共 UTI 才能让 Finder 建立文件副本。
    electron.clipboard.writeBuffer("public.file-url", Buffer.from(`${fileUrl}\0`, "utf8"));
  } else {
    // 旧版 Electron 在 macOS 上要求 NSFilenamesPboardType 的 plist，
    // 连续写入 text/uri-list 会覆盖原生文件粘贴板表示。
    electron.clipboard.writeBuffer(
      "NSFilenamesPboardType",
      createMacOSFileListPayload(getVaultFilePath(vault, file))
    );
  }

  const clipboardBuffer = getCurrentFileClipboardBuffer(electron);
  if (!clipboardBuffer) {
    throw new Error("Electron could not read back the copied file");
  }

  return getClipboardBufferSignature(clipboardBuffer);
}

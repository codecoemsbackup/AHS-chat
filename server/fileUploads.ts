import path from "node:path";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { uploads } from "@shared/schema";
import { db } from "./db";
import {
  readArchivedUpload,
  removeArchivedUpload,
} from "./channelMessageArchive";

export const UPLOAD_ROOT = path.resolve(process.cwd(), "uploads");
export const MAX_AVATAR_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;

const MIME_EXTENSIONS: Record<string, string> = {
  "image/gif": "gif",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
  "application/zip": "zip",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "text/plain": "txt",
};

const AVATAR_MIME_TYPES = new Set(["image/gif", "image/jpeg", "image/png", "image/webp"]);
const INLINE_ATTACHMENT_MIME_TYPES = new Set([
  "image/gif",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export interface SavedUpload {
  url: string;
  mimeType: string;
  size: number;
  originalName: string;
}

function decodeDataUrl(dataUrl: unknown) {
  if (typeof dataUrl !== "string") {
    throw new Error("Choose a file to upload");
  }

  const match = dataUrl.match(/^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    throw new Error("The selected file could not be read");
  }

  const mimeType = match[1].toLowerCase();
  if (!/^[a-z0-9!#$&^_.+-]{1,64}\/[a-z0-9!#$&^_.+-]{1,64}$/.test(mimeType)) {
    throw new Error("The selected file has an invalid type");
  }

  const buffer = Buffer.from(match[2].replace(/\s/g, ""), "base64");
  return { buffer, mimeType };
}

function getFileExtension(originalName: unknown, mimeType: string) {
  const knownExtension = MIME_EXTENSIONS[mimeType];
  if (knownExtension) return knownExtension;
  const providedExtension =
    typeof originalName === "string" ? path.extname(path.basename(originalName)).slice(1) : "";
  return /^[a-z0-9]{1,16}$/i.test(providedExtension) ? providedExtension.toLowerCase() : "bin";
}

function decodeUpload(dataUrl: unknown, originalName: unknown) {
  const { buffer, mimeType } = decodeDataUrl(dataUrl);
  return { buffer, mimeType, extension: getFileExtension(originalName, mimeType) };
}

function isInlineAttachment(mimeType: string) {
  return INLINE_ATTACHMENT_MIME_TYPES.has(mimeType);
}

export { isInlineAttachment };

export async function saveUpload(
  dataUrl: unknown,
  originalName: unknown,
  options: { kind: "avatar" | "attachment"; maxBytes: number },
): Promise<SavedUpload> {
  const { buffer, mimeType, extension } = decodeUpload(dataUrl, originalName);
  if (options.kind === "avatar" && !AVATAR_MIME_TYPES.has(mimeType)) {
    throw new Error("Profile pictures must be PNG, JPG, GIF, or WEBP images");
  }
  if (buffer.length === 0 || buffer.length > options.maxBytes) {
    const maxMegabytes = Math.round(options.maxBytes / (1024 * 1024));
    throw new Error(`Files must be smaller than ${maxMegabytes} MB`);
  }

  const safeOriginalName =
    typeof originalName === "string" && originalName.trim()
      ? path.basename(originalName).replace(/[^\w.\- ]/g, "_").slice(0, 120)
      : `upload.${extension}`;
  const directory = options.kind === "avatar" ? "avatars" : "files";
  const fileName = `${randomUUID()}.${extension}`;
  const key = `${directory}/${fileName}`;
  await db.insert(uploads).values({
    key,
    mimeType,
    originalName: safeOriginalName,
    size: buffer.length,
    data: buffer,
  });

  return {
    url: `/uploads/${key}`,
    mimeType,
    size: buffer.length,
    originalName: safeOriginalName,
  };
}

export async function getUpload(key: string) {
  const [upload] = await db.select().from(uploads).where(eq(uploads.key, key)).limit(1);
  return upload || readArchivedUpload(key);
}

export async function removeUpload(url: string | null | undefined) {
  if (!url?.startsWith("/uploads/")) return;
  const key = url.slice("/uploads/".length);
  if (!/^(avatars|files)\/[\w-]+\.[a-z0-9]+$/i.test(key)) return;
  await db.delete(uploads).where(eq(uploads.key, key));
  await removeArchivedUpload(key);
}

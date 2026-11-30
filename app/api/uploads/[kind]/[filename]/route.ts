import { readFile } from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import {
  resolveStoredBlogImagePath,
  resolveStoredPageImagePath,
} from "@/lib/asset-upload-storage";
import { resolveStoredDesignReferencePath } from "@/lib/design-reference-storage";
import { resolveStoredLogoPath } from "@/lib/logo-upload-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_KINDS = new Set([
  "logos",
  "design-references",
  "page-images",
  "blog-images",
]);

function safeFilename(raw: string): string | null {
  const base = path.basename(raw);
  if (!base || base !== raw || base.includes("..")) return null;
  if (!/^[a-zA-Z0-9._-]+$/.test(base)) return null;
  return base;
}

function mimeForFilename(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  switch (ext) {
    case ".png":
      return "image/png";
    case ".webp":
      return "image/webp";
    case ".svg":
      return "image/svg+xml";
    case ".gif":
      return "image/gif";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    default:
      return "application/octet-stream";
  }
}

function resolveAbsolute(kind: string, filename: string): string {
  const publicPath = `/uploads/${kind}/${filename}`;
  switch (kind) {
    case "logos":
      return resolveStoredLogoPath(publicPath);
    case "design-references":
      return resolveStoredDesignReferencePath(publicPath);
    case "page-images":
      return resolveStoredPageImagePath(publicPath);
    case "blog-images":
      return resolveStoredBlogImagePath(publicPath);
    default:
      throw new Error(`Unsupported upload kind: ${kind}`);
  }
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ kind: string; filename: string }> }
) {
  const { kind, filename: rawFilename } = await context.params;
  if (!ALLOWED_KINDS.has(kind)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const filename = safeFilename(rawFilename);
  if (!filename) {
    return NextResponse.json({ error: "Invalid filename" }, { status: 400 });
  }

  try {
    const buffer = await readFile(resolveAbsolute(kind, filename));
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": mimeForFilename(filename),
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }
}

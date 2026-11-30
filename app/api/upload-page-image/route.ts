import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  getPageImageUploadDir,
  pageImagePublicPath,
} from "@/lib/asset-upload-storage";
import {
  allPageImagePaths,
  emptyPageImageLibrary,
  parsePageImageLibrary,
  serializePageImageLibrary,
} from "@/lib/page-image-library-store";
import { ensureSiteConfigJsonIntegrity } from "@/lib/repair-site-config";
import { SINGLE_CONFIG_ID } from "@/lib/site-config";

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_FILES = 48;

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const replace = formData.get("replace") === "true";
    const files = formData.getAll("images").filter((f): f is File => f instanceof File);

    if (files.length === 0) {
      return NextResponse.json({ error: "No image files provided." }, { status: 400 });
    }

    const uploadDir = getPageImageUploadDir();
    await mkdir(uploadDir, { recursive: true });

    await ensureSiteConfigJsonIntegrity(SINGLE_CONFIG_ID);
    const existing = await prisma.siteConfig.findUnique({
      where: { id: SINGLE_CONFIG_ID },
    });
    const lib = replace
      ? emptyPageImageLibrary()
      : parsePageImageLibrary(existing?.pageImageUploadPaths);

    const added: string[] = [];
    for (const file of files) {
      if (allPageImagePaths(lib).length + added.length >= MAX_FILES) break;
      if (file.size > MAX_BYTES) {
        return NextResponse.json(
          { error: `Image ${file.name} exceeds 8MB.` },
          { status: 400 }
        );
      }
      const safeBase = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const filename = `${Date.now()}-${safeBase}`;
      await writeFile(path.join(uploadDir, filename), Buffer.from(await file.arrayBuffer()));
      added.push(pageImagePublicPath(filename));
    }

    const next = {
      flat: [...lib.flat, ...added],
      byPage: lib.byPage,
    };
    await prisma.siteConfig.update({
      where: { id: SINGLE_CONFIG_ID },
      data: { pageImageUploadPaths: serializePageImageLibrary(next) },
    });

    return NextResponse.json({
      ok: true,
      paths: allPageImagePaths(next),
      byPage: next.byPage,
      added: added.length,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Upload failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE() {
  try {
    await prisma.siteConfig.update({
      where: { id: SINGLE_CONFIG_ID },
      data: {
        pageImageUploadPaths: serializePageImageLibrary(emptyPageImageLibrary()),
      },
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Clear failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

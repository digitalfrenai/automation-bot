import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { prisma } from "@/lib/prisma";
import {
  blogImagePublicPath,
  getBlogImageUploadDir,
  getPageImageUploadDir,
  pageImagePublicPath,
} from "@/lib/asset-upload-storage";
import {
  downloadDriveFile,
  listDriveFolderImages,
  listDriveFolderImagesRecursive,
} from "@/lib/google-drive-folder";
import {
  allPageImagePaths,
  emptyPageImageLibrary,
  matchFolderToPageTitle,
  parsePageImageLibrary,
  serializePageImageLibrary,
  type PageImageLibrary,
} from "@/lib/page-image-library-store";
import { ensureSiteConfigJsonIntegrity } from "@/lib/repair-site-config";
import { parseStringArray, SINGLE_CONFIG_ID } from "@/lib/site-config";

export type DriveImportTarget = "page" | "blog";

function extForMime(mimeType: string): string {
  if (mimeType === "image/png") return ".png";
  if (mimeType === "image/webp") return ".webp";
  if (mimeType === "image/gif") return ".gif";
  return ".jpg";
}

export async function importImagesFromDriveFolder(options: {
  folderUrl: string;
  target: DriveImportTarget;
  replace?: boolean;
}): Promise<{
  paths: string[];
  downloaded: number;
  byPage?: Record<string, string[]>;
  library?: ReturnType<typeof serializePageImageLibrary>;
}> {
  await ensureSiteConfigJsonIntegrity(SINGLE_CONFIG_ID);

  if (options.target === "blog") {
    return importBlogImages(options.folderUrl, options.replace === true);
  }
  return importPageImages(options.folderUrl, options.replace === true);
}

async function importBlogImages(
  folderUrl: string,
  replace: boolean
): Promise<{ paths: string[]; downloaded: number }> {
  const max = 3;
  const files = await listDriveFolderImages(folderUrl, max);
  const uploadDir = getBlogImageUploadDir();
  await mkdir(uploadDir, { recursive: true });

  const existing = await prisma.siteConfig.findUnique({
    where: { id: SINGLE_CONFIG_ID },
  });
  const current = replace
    ? []
    : parseStringArray(existing?.blogRunImagePaths);

  const added: string[] = [];
  for (const file of files) {
    if (current.length + added.length >= max) break;
    const { buffer, mimeType } = await downloadDriveFile(file.id);
    const filename = `${Date.now()}-drive-${file.id.slice(0, 8)}${extForMime(mimeType)}`;
    await writeFile(path.join(uploadDir, filename), buffer);
    added.push(blogImagePublicPath(filename));
  }

  const merged = [...current, ...added].slice(0, max);
  await prisma.siteConfig.update({
    where: { id: SINGLE_CONFIG_ID },
    data: {
      blogRunImagePaths: merged,
      blogImagesDriveFolderUrl: folderUrl.trim(),
    },
  });

  return { paths: merged, downloaded: added.length };
}

async function importPageImages(
  folderUrl: string,
  replace: boolean
): Promise<{
  paths: string[];
  downloaded: number;
  byPage: Record<string, string[]>;
  library: ReturnType<typeof serializePageImageLibrary>;
}> {
  const max = 48;
  const existing = await prisma.siteConfig.findUnique({
    where: { id: SINGLE_CONFIG_ID },
  });
  const pagesToBuild = parseStringArray(existing?.pagesToBuild);
  const currentLib = replace
    ? emptyPageImageLibrary()
    : parsePageImageLibrary(existing?.pageImageUploadPaths);

  const files = await listDriveFolderImagesRecursive(folderUrl, max);
  const uploadDir = getPageImageUploadDir();
  await mkdir(uploadDir, { recursive: true });

  const next: PageImageLibrary = {
    flat: [...currentLib.flat],
    byPage: { ...currentLib.byPage },
  };

  let downloaded = 0;
  for (const file of files) {
    if (allPageImagePaths(next).length >= max) break;
    const { buffer, mimeType } = await downloadDriveFile(file.id);
    const filename = `${Date.now()}-drive-${file.id.slice(0, 8)}${extForMime(mimeType)}`;
    await writeFile(path.join(uploadDir, filename), buffer);
    const publicPath = pageImagePublicPath(filename);
    downloaded += 1;

    const folderLabel = file.folderLabel?.trim() ?? "";
    const pageTitle = folderLabel
      ? matchFolderToPageTitle(folderLabel, pagesToBuild)
      : null;

    if (pageTitle) {
      next.byPage[pageTitle] = [...(next.byPage[pageTitle] ?? []), publicPath];
    } else if (folderLabel && pagesToBuild.length === 0) {
      // No pages configured yet — keep under folder label as provisional key
      next.byPage[folderLabel] = [
        ...(next.byPage[folderLabel] ?? []),
        publicPath,
      ];
    } else {
      next.flat.push(publicPath);
    }
  }

  await prisma.siteConfig.update({
    where: { id: SINGLE_CONFIG_ID },
    data: {
      pageImageUploadPaths: serializePageImageLibrary(next),
      pageImagesDriveFolderUrl: folderUrl.trim(),
    },
  });

  return {
    paths: allPageImagePaths(next),
    downloaded,
    byPage: next.byPage,
    library: serializePageImageLibrary(next),
  };
}

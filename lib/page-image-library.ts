import { readFile } from "fs/promises";
import path from "path";
import type { LoadedSiteConfig } from "@/lib/config-loader";
import { importImagesFromDriveFolder } from "@/lib/drive-image-import";
import type { LogSink } from "@/lib/pipeline-logger";
import { createPipelineLogger } from "@/lib/pipeline-logger";
import type { PageImageSlot, UploadedPageImage } from "@/lib/page-image-enrichment";
import {
  allPageImagePaths,
  pageImageLibraryCount,
  parsePageImageLibrary,
  pathsForPage,
  serializePageImageLibrary,
} from "@/lib/page-image-library-store";
import { resolveStoredPageImagePath } from "@/lib/asset-upload-storage";
import { uploadWordPressMedia } from "@/lib/wordpress-media";
import { fitImageToSlot } from "@/lib/page-image-resize";
import { titleToSlug } from "@/lib/wordpress-client";

function mimeForPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  return "image/jpeg";
}

function readLibrary(config: LoadedSiteConfig) {
  const row = config as LoadedSiteConfig & { pageImageUploadPaths?: unknown };
  return parsePageImageLibrary(row.pageImageUploadPaths);
}

function pageImagesDriveUrl(config: LoadedSiteConfig): string {
  const row = config as LoadedSiteConfig & {
    pageImagesDriveFolderUrl?: string | null;
  };
  return row.pageImagesDriveFolderUrl?.trim() ?? "";
}

export function hasPageImageLibrary(config: LoadedSiteConfig): boolean {
  return pageImageLibraryCount(readLibrary(config)) > 0;
}

/**
 * If uploads are empty but a Drive folder URL is saved, import images once
 * (recursive + per-page folder matching).
 */
export async function ensurePageImageLibraryFromDrive(
  config: LoadedSiteConfig,
  onLog?: LogSink
): Promise<LoadedSiteConfig> {
  if (hasPageImageLibrary(config)) return config;
  const folderUrl = pageImagesDriveUrl(config);
  if (!folderUrl) return config;

  const log = createPipelineLogger(onLog ?? (() => undefined));
  try {
    log.info(
      "Page images: importing from Google Drive folder (including subfolders)…",
      { phase: "phase2" }
    );
    const result = await importImagesFromDriveFolder({
      folderUrl,
      target: "page",
      replace: true,
    });
    const byPageCount = Object.keys(result.byPage ?? {}).length;
    log.info(
      `Page images: imported ${result.downloaded} file(s) from Drive (${result.paths.length} ready${byPageCount ? `, ${byPageCount} page folder(s) matched` : ""}).`,
      { phase: "phase2" }
    );
    return {
      ...config,
      pageImageUploadPaths:
        result.library ??
        serializePageImageLibrary({
          flat: [],
          byPage: result.byPage ?? {},
        }),
      pageImagesDriveFolderUrl: folderUrl,
    } as LoadedSiteConfig;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Drive import failed";
    log.warn(`Page images: Drive import skipped — ${message}`, {
      phase: "phase2",
    });
    return config;
  }
}

export async function fillSlotsFromUploadedLibrary(
  config: LoadedSiteConfig,
  pageTitle: string,
  slots: PageImageSlot[],
  onLog?: LogSink,
  logPhase: "phase2" | "phase4" = "phase2"
): Promise<UploadedPageImage[]> {
  const lib = readLibrary(config);
  const paths = pathsForPage(lib, pageTitle);
  if (paths.length === 0 || slots.length === 0) {
    return [];
  }

  const log = createPipelineLogger(onLog ?? (() => undefined));
  const slugBase = titleToSlug(pageTitle) || "page";
  const uploaded: UploadedPageImage[] = [];
  const source =
    paths === lib.flat || (lib.flat.length > 0 && paths.every((p) => lib.flat.includes(p)))
      ? "shared pool"
      : `folder matched to "${pageTitle}"`;

  // Use each library file once (no recycle). Remaining slots are filled by Grok.
  const limit = Math.min(slots.length, paths.length);
  for (let i = 0; i < limit; i++) {
    const slot = slots[i]!;
    const publicPath = paths[i]!;
    try {
      const absolute = resolveStoredPageImagePath(publicPath);
      const buffer = await readFile(absolute);
      const mimeType = mimeForPath(absolute);
      const fitted = await fitImageToSlot(
        buffer,
        mimeType,
        slot.targetWidth,
        slot.targetHeight,
        slot.role
      );
      const media = await uploadWordPressMedia(config, fitted.buffer, {
        filenameBase: `${slugBase}-${slot.id}-lib`,
        mimeType: fitted.mimeType,
        title: slot.alt,
        altText: slot.alt,
      });
      uploaded.push({ ...slot, media });
    } catch (err) {
      const message = err instanceof Error ? err.message : "library upload failed";
      log.warn(`Page image library slot "${slot.id}" skipped: ${message}`, {
        phase: logPhase,
        pageTitle,
      });
    }
  }

  if (uploaded.length > 0) {
    const remaining = Math.max(0, slots.length - uploaded.length);
    log.info(
      remaining > 0
        ? `Page images: used ${uploaded.length} library file(s) for "${pageTitle}" (${source}); ${remaining} slot(s) left for Grok.`
        : `Page images: used ${uploaded.length} library file(s) for "${pageTitle}" (${source}; all slots covered).`,
      { phase: logPhase, pageTitle }
    );
  }

  return uploaded;
}

export function flattenPageImagePaths(config: LoadedSiteConfig): string[] {
  return allPageImagePaths(readLibrary(config));
}

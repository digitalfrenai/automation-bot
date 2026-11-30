/**
 * Import images from a public Google Drive folder (no OAuth).
 * Set GOOGLE_DRIVE_API_KEY for reliable listing; otherwise uses HTML fallback.
 */

const IMAGE_MIME_HINTS = /\.(jpe?g|png|gif|webp)(\?|$)/i;

export function extractGoogleDriveFolderId(url: string): string | null {
  const trimmed = url.trim();
  const m =
    trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/) ||
    trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  return m?.[1] ?? null;
}

export type DriveFile = {
  id: string;
  name: string;
  mimeType?: string;
  /** Parent folder label path, e.g. "1. Homepage" or "" for root */
  folderLabel?: string;
};

async function listViaApi(
  folderId: string,
  apiKey: string,
  maxFiles: number
): Promise<DriveFile[]> {
  const q = encodeURIComponent(`'${folderId}' in parents and trashed=false`);
  const fields = encodeURIComponent("files(id,name,mimeType)");
  const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=${fields}&pageSize=${Math.min(maxFiles, 100)}&key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(45_000) });
  if (!res.ok) {
    throw new Error(`Google Drive API list failed (${res.status}).`);
  }
  const data = (await res.json()) as { files?: DriveFile[] };
  return data.files ?? [];
}

async function listViaHtml(folderId: string, maxFiles: number): Promise<{
  files: DriveFile[];
  subfolders: Array<{ id: string; name: string }>;
  folderTitle: string;
}> {
  const url = `https://drive.google.com/drive/folders/${folderId}`;
  const res = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (compatible; WordPressAutomationBot/1.0; +https://github.com/)",
    },
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) {
    throw new Error(`Could not open Drive folder (${res.status}).`);
  }
  const html = await res.text();
  const titleRaw =
    html.match(/<title>([^<]+)<\/title>/i)?.[1]?.trim() ?? "";
  const folderTitle = titleRaw
    .replace(/\s*-\s*Google Drive\s*$/i, "")
    .replace(/\s*–\s*Google Drive\s*$/i, "")
    .trim();

  const fileIds = new Set<string>();
  const fileRe = /\/file\/d\/([a-zA-Z0-9_-]{20,})/g;
  let m: RegExpExecArray | null;
  while ((m = fileRe.exec(html)) && fileIds.size < maxFiles) {
    fileIds.add(m[1]!);
  }

  const subfolderIds = new Set<string>();
  const folderRe = /\/folders\/([a-zA-Z0-9_-]{20,})/g;
  while ((m = folderRe.exec(html)) && subfolderIds.size < 40) {
    if (m[1] !== folderId) subfolderIds.add(m[1]!);
  }

  return {
    files: [...fileIds].slice(0, maxFiles).map((id, i) => ({
      id,
      name: `drive-image-${i + 1}.jpg`,
      mimeType: "image/jpeg",
    })),
    subfolders: [...subfolderIds].map((id) => ({ id, name: id })),
    folderTitle,
  };
}

function isImageFile(f: DriveFile): boolean {
  return (
    (Boolean(f.mimeType) && f.mimeType!.startsWith("image/")) ||
    IMAGE_MIME_HINTS.test(f.name)
  );
}

function isFolder(f: DriveFile): boolean {
  return f.mimeType === "application/vnd.google-apps.folder";
}

/**
 * List image files directly inside a folder (non-recursive).
 */
export async function listDriveFolderImages(
  folderUrl: string,
  maxFiles: number
): Promise<DriveFile[]> {
  const folderId = extractGoogleDriveFolderId(folderUrl);
  if (!folderId) {
    throw new Error("Invalid Google Drive folder URL.");
  }
  const apiKey = process.env.GOOGLE_DRIVE_API_KEY?.trim();
  if (apiKey) {
    try {
      const listed = await listViaApi(folderId, apiKey, maxFiles);
      const images = listed.filter(isImageFile).slice(0, maxFiles);
      if (images.length > 0) return images;
    } catch {
      /* fall through */
    }
  }
  const htmlListed = await listViaHtml(folderId, maxFiles);
  if (htmlListed.files.length === 0) {
    throw new Error(
      "No images found in Drive folder. Ensure the folder is public, or set GOOGLE_DRIVE_API_KEY."
    );
  }
  return htmlListed.files.map((f) => ({
    ...f,
    folderLabel: htmlListed.folderTitle || undefined,
  }));
}

/**
 * Recursively list images. Nested folder names become folderLabel
 * (e.g. "1. Homepage") for page matching.
 */
export async function listDriveFolderImagesRecursive(
  folderUrl: string,
  maxFiles: number
): Promise<DriveFile[]> {
  const rootId = extractGoogleDriveFolderId(folderUrl);
  if (!rootId) {
    throw new Error("Invalid Google Drive folder URL.");
  }

  const apiKey = process.env.GOOGLE_DRIVE_API_KEY?.trim();
  const out: DriveFile[] = [];
  const visited = new Set<string>();

  async function walk(folderId: string, folderLabel: string, depth: number) {
    if (out.length >= maxFiles || visited.has(folderId) || depth > 4) return;
    visited.add(folderId);

    if (apiKey) {
      try {
        const entries = await listViaApi(folderId, apiKey, 100);
        for (const entry of entries) {
          if (out.length >= maxFiles) break;
          if (isFolder(entry)) {
            await walk(
              entry.id,
              entry.name?.trim() || folderLabel,
              depth + 1
            );
          } else if (isImageFile(entry)) {
            out.push({
              ...entry,
              folderLabel: folderLabel || undefined,
            });
          }
        }
        return;
      } catch {
        /* fall through to HTML */
      }
    }

    const htmlListed = await listViaHtml(folderId, maxFiles);
    const label =
      depth === 0
        ? folderLabel
        : htmlListed.folderTitle || folderLabel;
    for (const file of htmlListed.files) {
      if (out.length >= maxFiles) break;
      out.push({
        ...file,
        folderLabel: label || undefined,
      });
    }

    for (const sub of htmlListed.subfolders) {
      if (out.length >= maxFiles) break;
      // Child walk reads its own <title> as folderLabel (e.g. "1. Homepage")
      await walk(sub.id, "", depth + 1);
    }
  }

  await walk(rootId, "", 0);

  if (out.length === 0) {
    throw new Error(
      "No images found in Drive folder (including subfolders). Share the folder as “Anyone with the link can view”, or set GOOGLE_DRIVE_API_KEY."
    );
  }

  return out.slice(0, maxFiles);
}

export async function downloadDriveFile(fileId: string): Promise<{
  buffer: Buffer;
  mimeType: string;
}> {
  const url = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
  const res = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(120_000),
    headers: {
      "User-Agent":
        "Mozilla/5.0 (compatible; WordPressAutomationBot/1.0)",
    },
  });
  if (!res.ok) {
    throw new Error(`Drive download failed for ${fileId} (${res.status}).`);
  }
  const contentType =
    res.headers.get("content-type")?.split(";")[0]?.trim() || "image/jpeg";
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length < 512) {
    throw new Error(`Drive file ${fileId} looks empty or blocked.`);
  }
  return { buffer, mimeType: contentType };
}

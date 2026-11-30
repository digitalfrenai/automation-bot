/**
 * Import images from a public Google Drive folder (no OAuth).
 * Set GOOGLE_DRIVE_API_KEY for reliable listing; otherwise uses HTML / embedded view fallback.
 */

const IMAGE_MIME_HINTS = /\.(jpe?g|png|gif|webp)(\?|$)/i;
const FOLDER_MIME = "application/vnd.google-apps.folder";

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

function extractTitle(html: string): string {
  const titleRaw = html.match(/<title>([^<]+)<\/title>/i)?.[1]?.trim() ?? "";
  return titleRaw
    .replace(/\s*-\s*Google Drive\s*$/i, "")
    .replace(/\s*–\s*Google Drive\s*$/i, "")
    .trim();
}

function collectIds(html: string, kind: "file" | "folder", excludeId?: string): string[] {
  const ids = new Set<string>();
  const patterns =
    kind === "file"
      ? [
          /\/file\/d\/([a-zA-Z0-9_-]{25,})/g,
          /\[null,"([a-zA-Z0-9_-]{25,})",\["application\/(?:jpeg|jpg|png|gif|webp)/gi,
          /"([a-zA-Z0-9_-]{25,})"[^"]{0,40}"image\//gi,
        ]
      : [
          /\/folders\/([a-zA-Z0-9_-]{25,})/g,
          /\/drive\/u\/\d+\/folders\/([a-zA-Z0-9_-]{25,})/g,
          /\["application\/vnd\.google-apps\.folder"[^\]]{0,80}"([a-zA-Z0-9_-]{25,})"/g,
          /,(?:null,)?"([a-zA-Z0-9_-]{25,})",\["application\/vnd\.google-apps\.folder"/g,
        ];

  for (const re of patterns) {
    let m: RegExpExecArray | null;
    const local = new RegExp(re.source, re.flags);
    while ((m = local.exec(html)) && ids.size < 80) {
      const id = m[1];
      if (id && id !== excludeId) ids.add(id);
    }
  }
  return [...ids];
}

/** Prefer embedded folder view — simpler HTML with file/folder links when public. */
async function fetchFolderHtml(folderId: string): Promise<string> {
  const headers = {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    Accept: "text/html,application/xhtml+xml",
  };

  const embeddedUrl = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}#list`;
  try {
    const embeddedRes = await fetch(embeddedUrl, {
      headers,
      signal: AbortSignal.timeout(45_000),
      redirect: "follow",
    });
    if (embeddedRes.ok) {
      const html = await embeddedRes.text();
      if (
        html.includes("/file/d/") ||
        html.includes("/folders/") ||
        html.length > 2000
      ) {
        return html;
      }
    }
  } catch {
    /* fall through */
  }

  const url = `https://drive.google.com/drive/folders/${folderId}`;
  const res = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(45_000),
    redirect: "follow",
  });
  if (!res.ok) {
    throw new Error(`Could not open Drive folder (${res.status}).`);
  }
  return res.text();
}

/**
 * Parse name next to a folder id from embedded/view HTML (best-effort).
 */
function guessNameNearId(html: string, id: string, fallback: string): string {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(`>${escaped}<[^>]*>\\s*([^<]{1,120})<`, "i"),
    new RegExp(`aria-label="([^"]{1,120})"[^>]{0,400}${escaped}`, "i"),
    new RegExp(`${escaped}[^"]{0,120}"([^"]{1,120})"`, "i"),
    new RegExp(`\\["([^"]{1,120})",null,null,[^\\]]{0,40}${escaped}`, "i"),
  ];
  for (const re of patterns) {
    const m = html.match(re);
    const name = (m?.[1] || "").trim();
    if (name && name.length > 1 && name !== id && !/^https?:/i.test(name)) {
      return name.replace(/\s+/g, " ").slice(0, 120);
    }
  }
  return fallback;
}

async function listViaHtml(folderId: string, maxFiles: number): Promise<{
  files: DriveFile[];
  subfolders: Array<{ id: string; name: string }>;
  folderTitle: string;
}> {
  const html = await fetchFolderHtml(folderId);
  const folderTitle = extractTitle(html);

  const fileIds = collectIds(html, "file").slice(0, maxFiles);
  const subfolderIds = collectIds(html, "folder", folderId).slice(0, 40);

  // Embedded view often has: <a href=".../file/d/ID/...">filename.jpg</a>
  const namedFiles = new Map<string, string>();
  const namedFileRe =
    /href="[^"]*\/file\/d\/([a-zA-Z0-9_-]{25,})[^"]*"[^>]*>([^<]{1,200})</gi;
  let fm: RegExpExecArray | null;
  while ((fm = namedFileRe.exec(html))) {
    const id = fm[1]!;
    const name = fm[2]!.trim();
    if (name) namedFiles.set(id, name);
  }

  const files: DriveFile[] = fileIds.map((id, i) => {
    const name = namedFiles.get(id) || `drive-image-${i + 1}.jpg`;
    const mimeType = IMAGE_MIME_HINTS.test(name)
      ? name.toLowerCase().endsWith(".png")
        ? "image/png"
        : name.toLowerCase().endsWith(".webp")
          ? "image/webp"
          : name.toLowerCase().endsWith(".gif")
            ? "image/gif"
            : "image/jpeg"
      : "image/jpeg";
    return { id, name, mimeType };
  });

  const subfolders = subfolderIds.map((id) => ({
    id,
    name: guessNameNearId(html, id, id),
  }));

  return { files, subfolders, folderTitle };
}

function isImageFile(f: DriveFile): boolean {
  return (
    (Boolean(f.mimeType) && f.mimeType!.startsWith("image/")) ||
    IMAGE_MIME_HINTS.test(f.name)
  );
}

function isFolder(f: DriveFile): boolean {
  return f.mimeType === FOLDER_MIME;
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
      "No images found in Drive folder. Ensure the folder is public (“Anyone with the link”), or set GOOGLE_DRIVE_API_KEY on Railway."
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
    if (out.length >= maxFiles || visited.has(folderId) || depth > 5) return;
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
      depth === 0 ? folderLabel : htmlListed.folderTitle || folderLabel;

    for (const file of htmlListed.files) {
      if (out.length >= maxFiles) break;
      if (!isImageFile(file) && !IMAGE_MIME_HINTS.test(file.name)) {
        // Still accept ids discovered as files from Drive HTML
      }
      out.push({
        ...file,
        folderLabel: label || undefined,
      });
    }

    for (const sub of htmlListed.subfolders) {
      if (out.length >= maxFiles) break;
      const childLabel =
        sub.name && sub.name !== sub.id ? sub.name : "";
      await walk(sub.id, childLabel, depth + 1);
    }
  }

  await walk(rootId, "", 0);

  if (out.length === 0) {
    throw new Error(
      "No images found in Drive folder (including subfolders). Share as “Anyone with the link can view”, open the parent Website Images folder link (not Shared with me only), or set GOOGLE_DRIVE_API_KEY on Railway."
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
    throw new Error(
      `Drive file ${fileId} looks empty or blocked (often private sharing). Set link sharing to Anyone with the link.`
    );
  }
  // Drive sometimes returns an HTML interstitial instead of the file
  const head = buffer.subarray(0, 64).toString("utf8").toLowerCase();
  if (head.includes("<!doctype html") || head.includes("<html")) {
    throw new Error(
      `Drive blocked download for ${fileId} (got HTML login/interstitial). Share the file/folder as Anyone with the link can view.`
    );
  }
  return { buffer, mimeType: contentType };
}

import { loadSharp, type SharpFactory } from "@/lib/load-sharp";

const DEFAULT_HERO = { width: 1600, height: 900 };
const DEFAULT_SECTION = { width: 1200, height: 800 };

export function pageImageWebpQuality(): number {
  const n = Number(process.env.PAGE_IMAGE_WEBP_QUALITY ?? "82");
  if (!Number.isFinite(n) || n < 40 || n > 95) return 82;
  return Math.floor(n);
}

export function pageImageMaxEdge(): number {
  const n = Number(process.env.PAGE_IMAGE_MAX_EDGE ?? "1920");
  if (!Number.isFinite(n) || n < 640) return 1920;
  return Math.min(2560, Math.floor(n));
}

/** Parse placehold.co/WxH or similar dimension hints from an img src. */
export function parseSlotDimensions(
  src: string
): { width: number; height: number } | null {
  const m =
    src.match(/placehold\.co\/(\d+)x(\d+)/i) ||
    src.match(/dummyimage\.com\/(\d+)x(\d+)/i) ||
    src.match(/via\.placeholder\.com\/(\d+)x(\d+)/i) ||
    src.match(/\/(\d{2,4})x(\d{2,4})\b/);
  if (!m) return null;
  const width = Number(m[1]);
  const height = Number(m[2]);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 16 || height < 16) {
    return null;
  }
  return { width: Math.floor(width), height: Math.floor(height) };
}

export function defaultSlotDimensions(
  role: "hero" | "section" | "banner"
): { width: number; height: number } {
  if (role === "banner") return { width: 1920, height: 640 };
  if (role === "hero") return { ...DEFAULT_HERO };
  return { ...DEFAULT_SECTION };
}

function clampSlotSize(
  width: number,
  height: number
): { width: number; height: number } {
  const maxEdge = pageImageMaxEdge();
  const longest = Math.max(width, height);
  if (longest <= maxEdge) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * Crop/resize an image to the template slot box (cover) and compress as WebP.
 * Falls back to the original buffer when sharp is unavailable.
 */
export async function fitImageToSlot(
  buffer: Buffer,
  mimeType: string,
  width?: number,
  height?: number,
  role: "hero" | "section" | "banner" = "section"
): Promise<{ buffer: Buffer; mimeType: string }> {
  const mime = mimeType.toLowerCase();
  if (mime.includes("svg") || mime.includes("gif")) {
    return { buffer, mimeType };
  }

  const defaults = defaultSlotDimensions(role);
  const target = clampSlotSize(
    width && width > 0 ? width : defaults.width,
    height && height > 0 ? height : defaults.height
  );

  let sharp: SharpFactory;
  try {
    sharp = await loadSharp();
  } catch {
    return { buffer, mimeType };
  }

  try {
    const out = await sharp(buffer)
      .rotate()
      .resize(target.width, target.height, {
        fit: "cover",
        position: "attention",
      })
      .webp({ quality: pageImageWebpQuality() })
      .toBuffer();
    return { buffer: out, mimeType: "image/webp" };
  } catch {
    return { buffer, mimeType };
  }
}

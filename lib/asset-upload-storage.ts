import fs from "fs";
import path from "path";

function resolveUploadDir(envKey: string, publicSegment: string): string {
  const configured = process.env[envKey]?.trim();
  if (configured) return path.resolve(configured);
  return path.join(process.cwd(), "public", "uploads", publicSegment);
}

function resolveWithPublicFallback(
  primaryDir: string,
  publicSegment: string,
  filename: string
): string {
  const primary = path.join(primaryDir, filename);
  if (fs.existsSync(primary)) return primary;
  const legacy = path.join(
    process.cwd(),
    "public",
    "uploads",
    publicSegment,
    filename
  );
  if (fs.existsSync(legacy)) return legacy;
  return primary;
}

export function getBlogImageUploadDir() {
  return resolveUploadDir("UPLOAD_BLOG_IMAGES_DIR", "blog-images");
}

export function blogImagePublicPath(filename: string) {
  return `/uploads/blog-images/${filename}`;
}

export function resolveStoredBlogImagePath(publicPath: string): string {
  const name = path.basename(publicPath);
  return resolveWithPublicFallback(getBlogImageUploadDir(), "blog-images", name);
}

export function getPageImageUploadDir() {
  return resolveUploadDir("UPLOAD_PAGE_IMAGES_DIR", "page-images");
}

export function pageImagePublicPath(filename: string) {
  return `/uploads/page-images/${filename}`;
}

export function resolveStoredPageImagePath(publicPath: string): string {
  const name = path.basename(publicPath);
  return resolveWithPublicFallback(getPageImageUploadDir(), "page-images", name);
}

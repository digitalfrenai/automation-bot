/** Stored DB paths like /uploads/logos/foo.png — served via API when not in public/. */
export function uploadPreviewUrl(storedPath: string): string {
  const p = storedPath.trim();
  if (!p) return p;
  if (/^https?:\/\//i.test(p)) return p;

  const match = p.match(
    /^\/uploads\/(logos|design-references|page-images|blog-images)\/([^/]+)$/i
  );
  if (match?.[1] && match[2]) {
    return `/api/uploads/${match[1]}/${encodeURIComponent(match[2])}`;
  }

  return p;
}

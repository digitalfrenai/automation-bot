/**
 * Page image library storage shape (stored in SiteConfig.pageImageUploadPaths Json).
 * Legacy: string[]
 * Current: { flat: string[], byPage: Record<string, string[]> }
 */

export type PageImageLibrary = {
  flat: string[];
  byPage: Record<string, string[]>;
};

const ALIASES: Record<string, string[]> = {
  home: ["home", "homepage", "index", "main"],
  about: ["about", "aboutus", "about-us", "aboutme"],
  services: ["services", "service", "ourservices"],
  contact: ["contact", "contactus", "contact-us"],
  faq: ["faq", "faqs", "frequentlyaskedquestions"],
  blog: ["blog", "blogs", "news", "articles"],
};

export function emptyPageImageLibrary(): PageImageLibrary {
  return { flat: [], byPage: {} };
}

export function parsePageImageLibrary(value: unknown): PageImageLibrary {
  if (!value) return emptyPageImageLibrary();

  if (Array.isArray(value)) {
    return {
      flat: value.filter((p): p is string => typeof p === "string" && p.trim() !== ""),
      byPage: {},
    };
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return emptyPageImageLibrary();
    try {
      return parsePageImageLibrary(JSON.parse(trimmed));
    } catch {
      return emptyPageImageLibrary();
    }
  }

  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if (Array.isArray(obj.flat) || (obj.byPage && typeof obj.byPage === "object")) {
      const flat = Array.isArray(obj.flat)
        ? obj.flat.filter((p): p is string => typeof p === "string" && p.trim() !== "")
        : [];
      const byPage: Record<string, string[]> = {};
      const rawByPage =
        obj.byPage && typeof obj.byPage === "object" && !Array.isArray(obj.byPage)
          ? (obj.byPage as Record<string, unknown>)
          : {};
      for (const [key, paths] of Object.entries(rawByPage)) {
        if (!Array.isArray(paths)) continue;
        const cleaned = paths.filter(
          (p): p is string => typeof p === "string" && p.trim() !== ""
        );
        if (cleaned.length > 0) byPage[key.trim()] = cleaned;
      }
      return { flat, byPage };
    }

    // Treat plain { "Home": ["/uploads/..."] } as byPage map
    const byPage: Record<string, string[]> = {};
    for (const [key, paths] of Object.entries(obj)) {
      if (key === "flat" || key === "byPage") continue;
      if (!Array.isArray(paths)) continue;
      const cleaned = paths.filter(
        (p): p is string => typeof p === "string" && p.trim() !== ""
      );
      if (cleaned.length > 0) byPage[key.trim()] = cleaned;
    }
    if (Object.keys(byPage).length > 0) {
      return { flat: [], byPage };
    }
  }

  return emptyPageImageLibrary();
}

export function serializePageImageLibrary(lib: PageImageLibrary): {
  flat: string[];
  byPage: Record<string, string[]>;
} {
  return {
    flat: [...lib.flat],
    byPage: { ...lib.byPage },
  };
}

export function allPageImagePaths(lib: PageImageLibrary): string[] {
  const out: string[] = [...lib.flat];
  for (const paths of Object.values(lib.byPage)) {
    for (const p of paths) {
      if (!out.includes(p)) out.push(p);
    }
  }
  return out;
}

export function pageImageLibraryCount(lib: PageImageLibrary): number {
  return allPageImagePaths(lib).length;
}

function normalizeKey(input: string): string {
  return input
    .toLowerCase()
    .replace(/^\d+(?:\.\d+)*\.?\s*/g, "") // "1. " / "3.1. "
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "")
    .trim();
}

/**
 * Match a Drive folder name (e.g. "1. Homepage") to a configured page title.
 */
export function matchFolderToPageTitle(
  folderName: string,
  pagesToBuild: string[]
): string | null {
  const needle = normalizeKey(folderName);
  if (!needle) return null;

  for (const page of pagesToBuild) {
    const pageNorm = normalizeKey(page);
    if (!pageNorm) continue;
    if (pageNorm === needle || pageNorm.includes(needle) || needle.includes(pageNorm)) {
      return page;
    }
  }

  for (const page of pagesToBuild) {
    const pageNorm = normalizeKey(page);
    const aliases = ALIASES[pageNorm] ?? [];
    // Also check aliases keyed by common names when page is "Home"
    for (const [aliasKey, list] of Object.entries(ALIASES)) {
      if (pageNorm === aliasKey || list.includes(pageNorm)) {
        if (list.includes(needle) || needle === aliasKey) return page;
      }
    }
    if (aliases.includes(needle)) return page;
  }

  // Homepage ↔ Home
  if (needle === "homepage") {
    const home = pagesToBuild.find((p) => normalizeKey(p) === "home");
    if (home) return home;
  }
  if (needle === "home") {
    const homepage = pagesToBuild.find((p) => normalizeKey(p) === "homepage");
    if (homepage) return homepage;
  }

  return null;
}

/** Paths to use for a given page: byPage match first, else flat pool. */
export function pathsForPage(
  lib: PageImageLibrary,
  pageTitle: string
): string[] {
  const direct = lib.byPage[pageTitle];
  if (direct && direct.length > 0) return direct;

  const matchedKey = matchFolderToPageTitle(pageTitle, Object.keys(lib.byPage));
  if (matchedKey && lib.byPage[matchedKey]?.length) {
    return lib.byPage[matchedKey]!;
  }

  // Fuzzy: compare normalized keys
  const want = normalizeKey(pageTitle);
  for (const [key, paths] of Object.entries(lib.byPage)) {
    if (normalizeKey(key) === want && paths.length > 0) return paths;
  }

  return lib.flat;
}

import type { LoadedSiteConfig } from "@/lib/config-loader";
import { prisma } from "@/lib/prisma";
import {
  HEADER_LOGO_CSS_MARKER,
  headerLogoCssBlock,
  normalizeLogoForSiteHeader,
} from "@/lib/logo-normalize";
import { readStoredLogoFile } from "@/lib/logo-upload-storage";
import type { PreparedContent } from "@/lib/content-pipeline";
import type { LogSink } from "@/lib/pipeline-logger";
import { createPipelineLogger } from "@/lib/pipeline-logger";
import { uploadWordPressMedia } from "@/lib/wordpress-media";
import { ensureCustomLogoThemeMod } from "@/lib/wordpress-bot-bridge";
import { formatWordPressApiError } from "@/lib/wordpress-nav-rest";
import { normalizeWpUrl, wpRequest } from "@/lib/wordpress-client";

export type ResolvedSiteLogo = {
  mediaId: number;
  sourceUrl: string;
  alt: string;
};

const syncCache = new Map<string, ResolvedSiteLogo>();

function absoluteLogoUrl(wpUrl: string, sourceUrl: string): string {
  const src = sourceUrl.trim();
  if (/^https?:\/\//i.test(src)) {
    return src;
  }
  const base = normalizeWpUrl(wpUrl);
  return src.startsWith("/") ? `${base}${src}` : `${base}/${src}`;
}

function logoCacheKey(config: LoadedSiteConfig): string {
  return `${config.id}|${config.businessLogoFilePath ?? ""}|${config.businessLogoUrl ?? ""}`;
}

export function siteLogoConfigured(config: LoadedSiteConfig): boolean {
  return Boolean(
    config.businessLogoUrl?.trim() || config.businessLogoFilePath?.trim()
  );
}

export function clearSiteLogoSyncCache(configId?: string): void {
  if (configId) {
    for (const key of syncCache.keys()) {
      if (key.startsWith(`${configId}|`)) syncCache.delete(key);
    }
    return;
  }
  syncCache.clear();
}

async function prepareLogoBytes(
  buffer: Buffer,
  mimeType: string,
  onLog?: LogSink
): Promise<{ buffer: Buffer; mimeType: string }> {
  const log = createPipelineLogger(onLog ?? (() => undefined));
  const normalized = await normalizeLogoForSiteHeader(buffer, mimeType);
  if (normalized.buffer.length !== buffer.length || normalized.mimeType !== mimeType) {
    log.info(
      `Logo resized for header (max ${process.env.LOGO_MAX_WIDTH ?? "280"}×${process.env.LOGO_MAX_HEIGHT ?? "72"}px).`,
      { phase: "phase1" }
    );
  }
  return normalized;
}

async function uploadLogoToWordPress(
  config: LoadedSiteConfig,
  alt: string,
  onLog?: LogSink
): Promise<ResolvedSiteLogo> {
  const slugBase =
    config.businessName.trim().replace(/\s+/g, "-").toLowerCase() || "logo";

  if (config.businessLogoFilePath?.trim()) {
    const file = await readStoredLogoFile(config.businessLogoFilePath.trim());
    const prepared = await prepareLogoBytes(file.buffer, file.mimeType, onLog);
    const media = await uploadWordPressMedia(config, prepared.buffer, {
      filenameBase: `${slugBase}-logo`,
      mimeType: prepared.mimeType,
      title: `${config.businessName} logo`,
      altText: alt,
    });
    return { mediaId: media.id, sourceUrl: media.source_url, alt };
  }

  const url = config.businessLogoUrl?.trim();
  if (!url) {
    throw new Error("No logo URL or file configured.");
  }

  const fetched = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  if (!fetched.ok) {
    throw new Error(`Could not fetch logo URL (${fetched.status}).`);
  }
  const rawMime =
    fetched.headers.get("content-type")?.split(";")[0]?.trim() || "image/png";
  const rawBuffer = Buffer.from(await fetched.arrayBuffer());
  const prepared = await prepareLogoBytes(rawBuffer, rawMime, onLog);

  const media = await uploadWordPressMedia(config, prepared.buffer, {
    filenameBase: `${slugBase}-logo`,
    mimeType: prepared.mimeType,
    title: `${config.businessName} logo`,
    altText: alt,
  });
  return { mediaId: media.id, sourceUrl: media.source_url, alt };
}

async function applyHeaderLogoCss(
  config: LoadedSiteConfig,
  logoUrl: string | undefined,
  onLog?: LogSink
): Promise<void> {
  const log = createPipelineLogger(onLog ?? (() => undefined));
  const block = headerLogoCssBlock(logoUrl);

  try {
    const settings = await wpRequest<{ custom_css?: string }>(
      config,
      "/wp-json/wp/v2/settings"
    );
    let css = settings.custom_css ?? "";
    if (css.includes(HEADER_LOGO_CSS_MARKER)) {
      css = css.replace(
        /\/\* wp-bot-header-logo \*\/[\s\S]*?(?=\/\* wp-bot-|\s*$)/,
        block
      );
    } else {
      css = css.trim() ? `${css.trim()}\n\n${block}` : block;
    }
    await wpRequest(config, "/wp-json/wp/v2/settings", {
      method: "POST",
      body: JSON.stringify({ custom_css: css }),
    });
    log.info("Applied header logo size CSS (Customizer Additional CSS).", {
      phase: "phase1",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "custom_css failed";
    log.warn(
      `Could not apply header logo CSS (theme may still size logo via Customizer): ${message}`,
      { phase: "phase1" }
    );
  }
}

async function assignWordPressSiteLogo(
  config: LoadedSiteConfig,
  mediaId: number,
  onLog?: LogSink
): Promise<void> {
  const log = createPipelineLogger(onLog ?? (() => undefined));

  try {
    await wpRequest(config, "/wp-json/wp/v2/settings", {
      method: "POST",
      body: JSON.stringify({ site_logo: mediaId, site_icon: mediaId }),
    });
  } catch (err) {
    log.warn(
      `Could not set site_logo / site_icon via REST: ${formatWordPressApiError(err)}`,
      { phase: "phase1" }
    );
    return;
  }

  try {
    const settings = await wpRequest<{ site_logo?: number; site_icon?: number }>(
      config,
      "/wp-json/wp/v2/settings"
    );
    if (settings.site_logo === mediaId) {
      log.info(
        `WordPress site logo + favicon (site_icon) set via REST (media #${mediaId}).`,
        { phase: "phase1" }
      );
      return;
    }
    log.warn(
      `site_logo POST succeeded but GET returned ${settings.site_logo ?? "empty"} (expected ${mediaId}). Check user can manage_options.`,
      { phase: "phase1" }
    );
  } catch (err) {
    log.info(`WordPress site logo / favicon updated (media #${mediaId}).`, {
      phase: "phase1",
    });
    log.warn(
      `Could not verify site_logo after update: ${formatWordPressApiError(err)}`,
      { phase: "phase1" }
    );
  }
}

async function mediaAttachmentExists(
  config: LoadedSiteConfig,
  mediaId: number
): Promise<boolean> {
  if (mediaId <= 0) return false;
  try {
    await wpRequest(config, `/wp-json/wp/v2/media/${mediaId}`);
    return true;
  } catch {
    return false;
  }
}

export async function ensureSiteLogoOnWordPress(
  config: LoadedSiteConfig,
  onLog?: LogSink
): Promise<ResolvedSiteLogo | null> {
  if (!siteLogoConfigured(config)) {
    const log = createPipelineLogger(onLog ?? (() => undefined));
    log.warn(
      "No business logo configured — Braine will keep its default logo.svg until you upload one in the dashboard.",
      { phase: "phase1" }
    );
    return null;
  }

  const cacheKey = logoCacheKey(config);
  if (process.env.LOGO_FORCE_RESYNC === "true") {
    clearSiteLogoSyncCache(config.id);
  }

  const log = createPipelineLogger(onLog ?? (() => undefined));
  const alt = `${config.businessName} logo`;
  const cached = syncCache.get(cacheKey);

  // Re-apply theme mods even on cache hit — Braine can revert to logo.svg after demo cleanup.
  if (cached && (await mediaAttachmentExists(config, cached.mediaId))) {
    log.info(
      `Re-applying cached logo media #${cached.mediaId} to WordPress / Braine header…`,
      { phase: "phase1" }
    );
    await assignWordPressSiteLogo(config, cached.mediaId, onLog);
    const logoCssUrl = absoluteLogoUrl(config.wpUrl, cached.sourceUrl);
    const themeLogo = await ensureCustomLogoThemeMod(
      config,
      cached.mediaId,
      onLog,
      logoCssUrl
    );
    await applyHeaderLogoCss(config, logoCssUrl, onLog);
    if (themeLogo.braine && themeLogo.ok) {
      log.info(
        `Logo media #${cached.mediaId} is now Braine's header, mobile, and footer logo.`,
        { phase: "phase1" }
      );
    } else if (themeLogo.braine) {
      log.warn(
        `Cached logo media #${cached.mediaId} exists, but Braine still needs the REST bridge to set light_color_logo. Re-upload wordpress-bot-rest-bridge.php into mu-plugins, then run Phase 1 again.`,
        { phase: "phase1" }
      );
      syncCache.delete(cacheKey);
    }
    return cached;
  }

  if (cached) {
    log.warn(
      `Cached logo media #${cached.mediaId} is missing on WordPress — uploading again.`,
      { phase: "phase1" }
    );
    syncCache.delete(cacheKey);
  }

  log.info("Syncing business logo to WordPress (site logo + header CSS)…", {
    phase: "phase1",
  });

  const resolved = await uploadLogoToWordPress(config, alt, onLog);
  await assignWordPressSiteLogo(config, resolved.mediaId, onLog);
  const logoCssUrl = absoluteLogoUrl(config.wpUrl, resolved.sourceUrl);
  const themeLogo = await ensureCustomLogoThemeMod(
    config,
    resolved.mediaId,
    onLog,
    logoCssUrl
  );
  await applyHeaderLogoCss(config, logoCssUrl, onLog);

  if (themeLogo.braine && themeLogo.ok) {
    log.info(
      `Logo media #${resolved.mediaId} is now Braine's header, mobile, and footer logo.`,
      { phase: "phase1" }
    );
  } else if (themeLogo.braine) {
    log.warn(
      `Logo media #${resolved.mediaId} was uploaded, but Braine's header is still its own logo.svg. Re-upload wordpress-bot-rest-bridge.php into mu-plugins, then run Phase 1 again.`,
      { phase: "phase1" }
    );
  } else {
    log.info(`Logo media #${resolved.mediaId} uploaded.`, { phase: "phase1" });
  }

  try {
    await prisma.siteConfig.update({
      where: { id: config.id },
      data: { wpLogoMediaId: resolved.mediaId } as Record<string, unknown>,
    });
  } catch {
    /* optional cache */
  }

  if (!themeLogo.braine || themeLogo.ok) {
    syncCache.set(cacheKey, resolved);
  }
  return resolved;
}

const LOGO_IMG_HINT =
  /(?:\bclass=(["'])[^"']*\b(?:custom-logo|site-logo|logo-img|brand-logo|navbar-brand|wp-custom-logo|logo-image)[^"']*\1)|(?:\bclass=(["'])[^"']*\blogo\b[^"']*\2)|(?:\bid=(["'])logo\3)|(?:\balt=(["'])[^"']*logo[^"']*\4)/i;

const THEME_DEMO_LOGO_PATH = /\/wp-content\/themes\/[^"']*(?:logo|brand|mark)[^"']*\.(?:png|jpe?g|svg|webp)/i;

function replaceLogoImgTag(
  attrs: string,
  sourceUrl: string,
  alt: string
): string {
  const safeAlt = alt.replace(/"/g, "&quot;");
  let next = attrs;
  const srcMatch = next.match(/\bsrc=(["'])(.*?)\1/i);
  if (srcMatch) {
    next = next.replace(srcMatch[0], `src="${sourceUrl}"`);
  } else {
    next = `${next} src="${sourceUrl}"`;
  }
  if (/\balt=(["']).*?\1/i.test(next)) {
    next = next.replace(/\balt=(["']).*?\1/i, `alt="${safeAlt}"`);
  } else {
    next = `${next} alt="${safeAlt}"`;
  }
  return next;
}

export function applyBusinessLogoToHtml(
  html: string,
  logo: ResolvedSiteLogo
): string {
  if (!html.trim()) return html;

  return html.replace(/<img\b([^>]*?)>/gi, (full, attrs: string) => {
    const srcMatch = attrs.match(/\bsrc=(["'])(.*?)\1/i);
    const src = srcMatch?.[2] ?? "";
    const isLogoSlot =
      LOGO_IMG_HINT.test(attrs) ||
      THEME_DEMO_LOGO_PATH.test(src) ||
      (/\blogo\b/i.test(src) && /\/wp-content\/themes\//i.test(src));
    if (!isLogoSlot) return full;
    const maxH = process.env.LOGO_MAX_HEIGHT ?? "72";
    const withSize = replaceLogoImgTag(attrs, logo.sourceUrl, logo.alt);
    if (/\bstyle=(["'])/i.test(withSize)) {
      return `<img${withSize}>`;
    }
    return `<img${withSize} style="max-height:${maxH}px;width:auto;height:auto;object-fit:contain">`;
  });
}

export function applyBusinessLogoToPreparedContent(
  prepared: PreparedContent,
  logo: ResolvedSiteLogo
): PreparedContent {
  const html = applyBusinessLogoToHtml(prepared.storage.html, logo);
  if (html === prepared.storage.html) {
    return prepared;
  }

  return {
    format: prepared.format,
    storage: { ...prepared.storage, html },
    auditHtml: applyBusinessLogoToHtml(prepared.auditHtml, logo),
  };
}

export function logoPromptLine(logo: ResolvedSiteLogo | null): string {
  if (!logo) return "";
  return `The WordPress theme header already shows the business logo. Do NOT add logo images, branding marks, or img tags pointing to ${logo.sourceUrl} anywhere in the page body.`;
}

function imgTagLooksLikeLogo(attrs: string, src: string, logo?: ResolvedSiteLogo): boolean {
  if (LOGO_IMG_HINT.test(attrs) || THEME_DEMO_LOGO_PATH.test(src)) return true;
  if (/\blogo\b/i.test(src) && /\/wp-content\//i.test(src)) return true;
  if (logo?.sourceUrl?.trim()) {
    const normalized = logo.sourceUrl.split("?")[0]?.trim();
    if (normalized && src.split("?")[0]?.trim() === normalized) return true;
    if (logo.mediaId > 0 && new RegExp(`wp-image-${logo.mediaId}\\b`).test(attrs)) {
      return true;
    }
  }
  return false;
}

/** Remove duplicate logos from editor content — Braine/header already renders the mark. */
export function stripLogosFromPageContentHtml(
  html: string,
  logo?: ResolvedSiteLogo
): string {
  if (!html.trim()) return html;

  let out = html.replace(/<figure\b[^>]*>([\s\S]*?)<\/figure>/gi, (full, inner: string) => {
    const imgMatch = inner.match(/<img\b([^>]*?)>/i);
    if (!imgMatch) return full;
    const attrs = imgMatch[1] ?? "";
    const srcMatch = attrs.match(/\bsrc=(["'])(.*?)\1/i);
    const src = srcMatch?.[2] ?? "";
    if (imgTagLooksLikeLogo(attrs, src, logo)) return "";
    return full;
  });

  out = out.replace(/<img\b([^>]*?)>/gi, (full, attrs: string) => {
    const srcMatch = attrs.match(/\bsrc=(["'])(.*?)\1/i);
    const src = srcMatch?.[2] ?? "";
    if (imgTagLooksLikeLogo(attrs, src, logo)) return "";
    return full;
  });

  return out.replace(/\n{3,}/g, "\n\n");
}

export function stripLogosFromPreparedContent(
  prepared: PreparedContent,
  logo?: ResolvedSiteLogo
): PreparedContent {
  const html = stripLogosFromPageContentHtml(prepared.storage.html, logo);
  const auditHtml = stripLogosFromPageContentHtml(prepared.auditHtml, logo);
  if (html === prepared.storage.html && auditHtml === prepared.auditHtml) {
    return prepared;
  }
  return {
    format: prepared.format,
    storage: { ...prepared.storage, html },
    auditHtml,
  };
}

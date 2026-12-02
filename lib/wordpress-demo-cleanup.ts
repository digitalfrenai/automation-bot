import type { LoadedSiteConfig } from "@/lib/config-loader";
import type { LogSink } from "@/lib/pipeline-logger";
import { createPipelineLogger } from "@/lib/pipeline-logger";
import {
  deployWordPressBotRestBridge,
  deployWordPressBotRestBridgeLocally,
  ensureBotBridgeInstalled,
} from "@/lib/wordpress-bot-bridge";
import { hasRemoteShellCredentials } from "@/lib/wordpress-ssh";
import { WordPressApiError, wpRequest } from "@/lib/wordpress-client";

const CLEAR_BUILDER_ROUTE = "/wp-json/wordpress-bot/v1/clear-page-builder";
const CLEANUP_DEMO_ROUTE = "/wp-json/wordpress-bot/v1/cleanup-theme-demo";

export type ClearPageBuilderResult = {
  post_id?: number;
  cleared?: { ok?: boolean; meta_removed?: number; template_reset?: boolean };
  bridge_version?: number;
};

export type CleanupThemeDemoResult = {
  ok?: boolean;
  builder_cleared?: number;
  trashed_pages?: number;
  reset_404_ids?: number[];
  demo_content_cleared?: number;
  braine_404_cleared?: number;
  templates_trashed?: number;
  keep_page_ids?: number[];
  bridge_version?: number;
};

/** Pages that should not appear in primary nav and get a short 404 body instead of a landing page. */
export function isErrorOrUtilityPage(title: string, slug?: string): boolean {
  const hay = `${title} ${slug ?? ""}`.trim().toLowerCase();
  if (!hay) return false;
  return (
    /\b404\b/.test(hay) ||
    hay.includes("error page") ||
    hay.includes("not found") ||
    hay.includes("coming soon")
  );
}

export function simple404PageHtml(homeUrl?: string): string {
  const href = (homeUrl?.trim() || "/").replace(/"/g, "&quot;");
  return `<section class="wp-bot-404"><h1>Page not found</h1><p>Sorry, we could not find that page.</p><p><a href="${href}">Back to home</a></p></section>`;
}

async function cleanupRouteAvailable(config: LoadedSiteConfig): Promise<boolean> {
  // Probe clear-page-builder with an invalid id — must not mutate content.
  try {
    await wpRequest(config, CLEAR_BUILDER_ROUTE, {
      method: "POST",
      body: JSON.stringify({ post_id: 0 }),
    });
    return true;
  } catch (err) {
    if (err instanceof WordPressApiError) {
      if (err.status === 404) return false;
      // Missing/invalid post_id → 401/403/400 means the route is registered.
      if (err.status === 400 || err.status === 401 || err.status === 403) return true;
    }
    return false;
  }
}

async function ensureCleanupBridge(
  config: LoadedSiteConfig,
  onLog?: LogSink
): Promise<boolean> {
  // Always refresh the mu-plugin so new demo-hide CSS / cleanup lands on the site.
  if (hasRemoteShellCredentials(config)) {
    await deployWordPressBotRestBridge(config, onLog);
  } else {
    await deployWordPressBotRestBridgeLocally(config, onLog);
  }

  if (await cleanupRouteAvailable(config)) return true;

  await ensureBotBridgeInstalled(config, onLog);
  return cleanupRouteAvailable(config);
}

/** Drop Elementor/Divi takeover on one page so editor HTML is visible. */
export async function clearWordPressPageBuilder(
  config: LoadedSiteConfig,
  pageId: number,
  onLog?: LogSink
): Promise<boolean> {
  const log = createPipelineLogger(onLog ?? (() => undefined));
  if (pageId <= 0) return false;

  const tryClear = async (): Promise<boolean> => {
    try {
      const result = await wpRequest<ClearPageBuilderResult>(
        config,
        CLEAR_BUILDER_ROUTE,
        {
          method: "POST",
          body: JSON.stringify({ post_id: pageId }),
        }
      );
      const removed = result.cleared?.meta_removed ?? 0;
      if (removed > 0 || result.cleared?.template_reset) {
        log.info(
          `Cleared page-builder meta on page #${pageId} (${removed} key(s)).`,
          { phase: "phase2", pageId }
        );
      }
      return Boolean(result.cleared?.ok ?? true);
    } catch (err) {
      if (err instanceof WordPressApiError && err.status === 404) {
        return false;
      }
      throw err;
    }
  };

  try {
    if (await tryClear()) return true;
  } catch {
    /* try reinstall bridge */
  }

  if (!(await ensureCleanupBridge(config, onLog))) {
    log.warn(
      `Could not clear Elementor/Divi builder on page #${pageId} (bridge missing). Demo layout may still override HTML.`,
      { phase: "phase2", pageId }
    );
    return false;
  }

  try {
    return await tryClear();
  } catch (err) {
    const message = err instanceof Error ? err.message : "clear failed";
    log.warn(`Clear page builder failed for #${pageId}: ${message}`, {
      phase: "phase2",
      pageId,
    });
    return false;
  }
}

/**
 * Phase 1: trash leftover theme demo pages, reset 404, clear builder on scaffold pages.
 */
export async function cleanupThemeDemoLeftovers(
  config: LoadedSiteConfig,
  keepPageIds: number[],
  onLog?: LogSink
): Promise<CleanupThemeDemoResult | null> {
  const log = createPipelineLogger(onLog ?? (() => undefined));
  const keep = [...new Set(keepPageIds.filter((id) => id > 0))];

  if (!(await ensureCleanupBridge(config, onLog))) {
    log.warn(
      "Theme demo cleanup skipped — WordPress Bot REST bridge is not installed (add SFTP or run on Local WP). Elementor demo pages/404 may remain.",
      { phase: "phase1" }
    );
    return null;
  }

  try {
    const result = await wpRequest<CleanupThemeDemoResult>(
      config,
      CLEANUP_DEMO_ROUTE,
      {
        method: "POST",
        body: JSON.stringify({ keep_page_ids: keep }),
      }
    );

    const parts: string[] = [];
    if ((result.builder_cleared ?? 0) > 0) {
      parts.push(`cleared builder on ${result.builder_cleared} scaffold page(s)`);
    }
    if ((result.trashed_pages ?? 0) > 0) {
      parts.push(`trashed ${result.trashed_pages} demo page(s)`);
    }
    if ((result.reset_404_ids?.length ?? 0) > 0) {
      parts.push(`reset 404 page(s) ${result.reset_404_ids!.join(", ")}`);
    }
    if ((result.demo_content_cleared ?? 0) > 0) {
      parts.push(
        `wiped Braine demo body on ${result.demo_content_cleared} scaffold page(s)`
      );
    }
    if ((result.templates_trashed ?? 0) > 0) {
      parts.push(`trashed ${result.templates_trashed} Elementor error/footer template(s)`);
    }
    if ((result.braine_404_cleared ?? 0) > 0) {
      parts.push(`cleared ${result.braine_404_cleared} Braine 404 setting(s)`);
    }

    log.info(
      parts.length > 0
        ? `Theme demo cleanup: ${parts.join("; ")}.`
        : "Theme demo cleanup finished — no leftover demo pages found.",
      { phase: "phase1" }
    );

    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : "cleanup failed";
    log.warn(`Theme demo cleanup failed: ${message}`, { phase: "phase1" });
    return null;
  }
}

import type { LoadedSiteConfig } from "@/lib/config-loader";
import type { LogSink } from "@/lib/pipeline-logger";
import { createPipelineLogger } from "@/lib/pipeline-logger";
import type { ThemeStyleProfile } from "@/lib/theme-style-profile";
import { wpRequest } from "@/lib/wordpress-client";

export const TYPOGRAPHY_CSS_MARKER = "/* wp-bot-typography */";

const GOOGLE_FONT_MAP: Record<string, string> = {
  inter: "Inter:wght@400;500;600;700",
  poppins: "Poppins:wght@400;500;600;700",
  roboto: "Roboto:wght@400;500;700",
  "open sans": "Open+Sans:wght@400;600;700",
  montserrat: "Montserrat:wght@400;500;600;700",
  lato: "Lato:wght@400;700",
  nunito: "Nunito:wght@400;600;700",
  raleway: "Raleway:wght@400;600;700",
  "playfair display": "Playfair+Display:wght@500;700",
  merriweather: "Merriweather:wght@400;700",
};

function cleanFontName(raw: string): string {
  return raw
    .replace(/["']/g, "")
    .split(",")[0]
    ?.trim()
    .replace(/\s+/g, " ") ?? "";
}

function googleImportForFonts(fonts: string[]): string {
  const families: string[] = [];
  for (const font of fonts) {
    const name = cleanFontName(font).toLowerCase();
    if (
      !name ||
      name.includes("system") ||
      name === "serif" ||
      name === "sans-serif" ||
      name === "monospace"
    ) {
      continue;
    }
    const mapped = GOOGLE_FONT_MAP[name];
    if (mapped && !families.includes(mapped)) families.push(mapped);
  }
  if (families.length === 0) return "";
  const q = families.map((f) => `family=${f}`).join("&");
  return `@import url("https://fonts.googleapis.com/css2?${q}&display=swap");`;
}

export function designTypographyCssBlock(profile: ThemeStyleProfile): string {
  const fonts = profile.fonts.map(cleanFontName).filter(Boolean);
  const heading =
    fonts[0] ||
    "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
  const body =
    fonts[1] ||
    fonts[0] ||
    "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
  const importLine = googleImportForFonts(fonts);

  return `${TYPOGRAPHY_CSS_MARKER}
${importLine}
.entry-content,
.elementor-widget-container,
.wp-bot-typo {
  font-family: ${body} !important;
}
.entry-content h1,
.entry-content h2,
.entry-content h3,
.entry-content h4,
.entry-content .wp-block-heading,
.elementor-heading-title {
  font-family: ${heading} !important;
  letter-spacing: -0.01em;
}
.entry-content p,
.entry-content li {
  font-family: ${body} !important;
  line-height: 1.65;
}
.entry-content .wp-block-button__link,
.entry-content a.button,
.entry-content .btn {
  font-family: ${heading} !important;
}`;
}

/** Inject typography Additional CSS from theme profile (closer to screenshot fonts). */
export async function applyDesignTypographyCss(
  config: LoadedSiteConfig,
  profile: ThemeStyleProfile,
  onLog?: LogSink
): Promise<void> {
  const log = createPipelineLogger(onLog ?? (() => undefined));
  if (profile.fonts.length === 0) {
    log.info("No theme fonts detected — skipping typography CSS inject.", {
      phase: "phase1",
    });
    return;
  }

  const block = designTypographyCssBlock(profile);
  try {
    const settings = await wpRequest<{ custom_css?: string }>(
      config,
      "/wp-json/wp/v2/settings"
    );
    let css = settings.custom_css ?? "";
    if (css.includes(TYPOGRAPHY_CSS_MARKER)) {
      css = css.replace(
        /\/\* wp-bot-typography \*\/[\s\S]*?(?=\/\* wp-bot-|\s*$)/,
        block
      );
    } else {
      css = css.trim() ? `${css.trim()}\n\n${block}` : block;
    }
    await wpRequest(config, "/wp-json/wp/v2/settings", {
      method: "POST",
      body: JSON.stringify({ custom_css: css }),
    });
    log.info(
      `Applied design typography CSS (${profile.fonts.slice(0, 3).join(", ")}).`,
      { phase: "phase1" }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "custom_css failed";
    log.warn(`Could not apply typography CSS: ${message}`, { phase: "phase1" });
  }
}

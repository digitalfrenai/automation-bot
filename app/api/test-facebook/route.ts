import { NextResponse } from "next/server";
import { loadSiteConfig } from "@/lib/config-loader";
import { validateFacebookPageToken } from "@/lib/social-publishers";
import { SINGLE_CONFIG_ID } from "@/lib/site-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const config = await loadSiteConfig(SINGLE_CONFIG_ID);
    const result = await validateFacebookPageToken(
      config.socialFacebookPageId,
      config.socialFacebookPageToken
    );
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
    }
    return NextResponse.json({
      ok: true,
      pageId: result.pageId,
      pageName: result.pageName,
      message: `Connected to Facebook Page “${result.pageName}” (${result.pageId}). Token is a Page access token for this ID — safe to use Publish now in Manage (Phase 8).`,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Facebook connection test failed.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
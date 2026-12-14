import { NextRequest, NextResponse } from "next/server";
import { clearFailedJobsHistory } from "@/lib/clear-failed-jobs";
import { SINGLE_CONFIG_ID } from "@/lib/site-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    let configId = SINGLE_CONFIG_ID;
    try {
      const body = (await request.json()) as { configId?: string };
      if (body.configId?.trim()) configId = body.configId.trim();
    } catch {
      /* defaults */
    }

    const result = await clearFailedJobsHistory(configId);
    return NextResponse.json({
      ok: true,
      message: `Cleared ${result.socialDeleted} failed social post(s) and ${result.tasksDeleted} failed task(s). Drafts and scheduled posts were kept.`,
      ...result,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to clear history.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  DEFAULT_PAGES,
  SINGLE_CONFIG_ID,
  normalizeMaintenanceSettings,
  parseStringArray,
  pageImageLibraryFromInput,
  siteConfigToClient,
  type SiteConfigInput,
} from "@/lib/site-config";
import { ensureSiteConfigJsonIntegrity } from "@/lib/repair-site-config";
import { getStoragePersistenceInfo } from "@/lib/storage-persistence";

function buildConfigData(body: SiteConfigInput) {
  const pagesToBuild = parseStringArray(body.pagesToBuild);
  const maintenance = normalizeMaintenanceSettings(body);
  return {
    xaiApiKey: body.xaiApiKey.trim(),
    wpUrl: body.wpUrl.trim(),
    wpUsername: body.wpUsername.trim(),
    wpAppPassword: body.wpAppPassword.trim(),
    sftpHost: body.sftpHost?.trim() || null,
    sftpPort: body.sftpPort?.trim() || null,
    sftpUsername: body.sftpUsername?.trim() || null,
    sftpPassword: body.sftpPassword?.trim() || null,
    businessName: body.businessName.trim(),
    businessLogoUrl: body.businessLogoUrl?.trim() || null,
    businessLogoFilePath: body.businessLogoFilePath?.trim() || null,
    designReferencePaths: parseStringArray(body.designReferencePaths),
    niche: body.niche.trim(),
    targetAudience: body.targetAudience.trim(),
    toneOfVoice: body.toneOfVoice.trim(),
    coreServices: parseStringArray(body.coreServices),
    targetKeywords: parseStringArray(body.targetKeywords),
    pagesToBuild: pagesToBuild.length > 0 ? pagesToBuild : [...DEFAULT_PAGES],
    activeThemeZipPath: body.activeThemeZipPath?.trim() || null,
    blogReferencePostUrl: body.blogReferencePostUrl?.trim() || null,
    blogRunContentTopic: body.blogRunContentTopic?.trim() || null,
    blogRunKeywords: parseStringArray(body.blogRunKeywords),
    blogRunImagePaths: parseStringArray(body.blogRunImagePaths).slice(0, 3),
    blogImagesDriveFolderUrl: body.blogImagesDriveFolderUrl?.trim() || null,
    pageImageUploadPaths: pageImageLibraryFromInput(body),
    pageImagesDriveFolderUrl: body.pageImagesDriveFolderUrl?.trim() || null,
    ...maintenance,
    ...(body.status ? { status: body.status } : {}),
  };
}

export async function GET() {
  try {
    await ensureSiteConfigJsonIntegrity(SINGLE_CONFIG_ID);
    const config = await prisma.siteConfig.findUnique({
      where: { id: SINGLE_CONFIG_ID },
    });

    const storage = getStoragePersistenceInfo();

    if (!config) {
      return NextResponse.json({ config: null, storage });
    }

    return NextResponse.json({ config: siteConfigToClient(config), storage });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load config.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

const REQUIRED_CONFIG_FIELDS: Array<{
  key: keyof SiteConfigInput;
  label: string;
}> = [
  { key: "xaiApiKey", label: "xAI API Key" },
  { key: "wpUrl", label: "WordPress Site URL" },
  { key: "wpUsername", label: "WP Username" },
  { key: "wpAppPassword", label: "WP Application Password" },
  { key: "businessName", label: "Company / Business Name (Business Brief)" },
  { key: "niche", label: "Niche / Industry (Business Brief)" },
  { key: "targetAudience", label: "Target Audience (Business Brief)" },
  { key: "toneOfVoice", label: "Tone of Voice (Business Brief)" },
];

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as SiteConfigInput;

    const missing = REQUIRED_CONFIG_FIELDS.filter((field) => {
      const value = body[field.key];
      return typeof value !== "string" || !value.trim();
    }).map((field) => field.label);

    if (missing.length > 0) {
      return NextResponse.json(
        {
          error: `Missing required fields: ${missing.join(", ")}. Fill Credentials and Business Brief, then save again.`,
        },
        { status: 400 }
      );
    }

    const data = buildConfigData(body);

    const config = await prisma.siteConfig.upsert({
      where: { id: SINGLE_CONFIG_ID },
      create: { id: SINGLE_CONFIG_ID, ...data },
      update: data,
    });

    return NextResponse.json({
      config: siteConfigToClient(config),
      storage: getStoragePersistenceInfo(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to save config.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

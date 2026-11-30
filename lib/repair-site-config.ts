import { prisma } from "@/lib/prisma";
import { SINGLE_CONFIG_ID } from "@/lib/site-config";

const DEFAULT_PLATFORMS = ["x", "linkedin", "facebook", "instagram"];

type JsonArrayColumn =
  | "designReferencePaths"
  | "coreServices"
  | "targetKeywords"
  | "pagesToBuild"
  | "blogRunKeywords"
  | "blogRunImagePaths"
  | "socialPlatforms";

const ARRAY_COLUMNS: JsonArrayColumn[] = [
  "designReferencePaths",
  "coreServices",
  "targetKeywords",
  "pagesToBuild",
  "blogRunKeywords",
  "blogRunImagePaths",
  "socialPlatforms",
];

function isMysql(): boolean {
  return /^mysqls?:\/\//i.test(process.env.DATABASE_URL ?? "");
}

/** Quote identifier for raw SQL (MySQL needs backticks; SQLite accepts plain names). */
function quoteIdent(column: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(column)) {
    throw new Error(`Invalid column name: ${column}`);
  }
  return isMysql() ? `\`${column}\`` : column;
}

/**
 * Read a JSON/text column as a raw string without Prisma Json deserialization.
 * Empty string "" is exactly what triggers "EOF while parsing a value at line 1 column 0".
 */
async function readColumnText(
  column: string,
  configId: string
): Promise<string | null | undefined> {
  const ident = quoteIdent(column);
  const castExpr = isMysql()
    ? `CAST(${ident} AS CHAR)`
    : `CAST(${ident} AS TEXT)`;
  const rows = await prisma.$queryRawUnsafe<
    Array<{ col_text: string | null }>
  >(
    `SELECT ${castExpr} AS col_text FROM SiteConfig WHERE id = ?`,
    configId
  );
  if (!rows[0]) return undefined;
  return rows[0].col_text;
}

async function writeColumnText(
  column: string,
  configId: string,
  jsonText: string
): Promise<void> {
  const ident = quoteIdent(column);
  await prisma.$executeRawUnsafe(
    `UPDATE SiteConfig SET ${ident} = ? WHERE id = ?`,
    jsonText,
    configId
  );
}

function isValidJsonArray(trimmed: string): boolean {
  try {
    return Array.isArray(JSON.parse(trimmed));
  } catch {
    return false;
  }
}

function isValidJsonObject(trimmed: string): boolean {
  try {
    const parsed = JSON.parse(trimmed);
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

async function repairJsonArrayColumn(
  configId: string,
  column: JsonArrayColumn,
  defaultJson: string
): Promise<void> {
  const raw = await readColumnText(column, configId);
  if (raw === null || raw === undefined) return;

  const trimmed = String(raw).trim();
  if (trimmed === "" || !isValidJsonArray(trimmed)) {
    await writeColumnText(column, configId, defaultJson);
  }
}

async function repairSocialPlatforms(configId: string): Promise<void> {
  const raw = await readColumnText("socialPlatforms", configId);
  if (raw === null || raw === undefined) return;

  const trimmed = String(raw).trim();
  let fixed = DEFAULT_PLATFORMS;
  let needsFix = false;

  if (trimmed === "") {
    needsFix = true;
  } else {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        fixed = parsed.filter((p): p is string => typeof p === "string");
        if (fixed.length === 0) {
          fixed = DEFAULT_PLATFORMS;
          needsFix = true;
        }
      } else {
        needsFix = true;
      }
    } catch {
      needsFix = true;
      try {
        const wrapped = JSON.parse(`[${trimmed}]`);
        if (Array.isArray(wrapped)) {
          fixed = wrapped.filter((p): p is string => typeof p === "string");
        }
      } catch {
        fixed = DEFAULT_PLATFORMS;
      }
      if (fixed.length === 0) fixed = DEFAULT_PLATFORMS;
    }
  }

  if (needsFix) {
    await writeColumnText("socialPlatforms", configId, JSON.stringify(fixed));
  }
}

/** scaffoldPageIds is a JSON object map, or null. Empty string breaks findUnique. */
async function repairScaffoldPageIds(configId: string): Promise<void> {
  const raw = await readColumnText("scaffoldPageIds", configId);
  if (raw === null || raw === undefined) return;

  const trimmed = String(raw).trim();
  if (trimmed === "" || trimmed.toLowerCase() === "null") {
    await prisma.$executeRawUnsafe(
      `UPDATE SiteConfig SET ${quoteIdent("scaffoldPageIds")} = NULL WHERE id = ?`,
      configId
    );
    return;
  }

  if (!isValidJsonObject(trimmed)) {
    await writeColumnText("scaffoldPageIds", configId, "{}");
  }
}

function isValidPageImageLibraryJson(trimmed: string): boolean {
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (Array.isArray(parsed)) return true;
    if (parsed && typeof parsed === "object") {
      const obj = parsed as Record<string, unknown>;
      if ("flat" in obj || "byPage" in obj) return true;
      // plain map of page → paths[]
      return Object.values(obj).every(
        (v) =>
          Array.isArray(v) && v.every((p) => typeof p === "string" || p == null)
      );
    }
    return false;
  } catch {
    return false;
  }
}

async function repairPageImageUploadPaths(configId: string): Promise<void> {
  const raw = await readColumnText("pageImageUploadPaths", configId);
  if (raw === null || raw === undefined) return;
  const trimmed = String(raw).trim();
  if (trimmed === "" || !isValidPageImageLibraryJson(trimmed)) {
    await writeColumnText(
      "pageImageUploadPaths",
      configId,
      JSON.stringify({ flat: [], byPage: {} })
    );
  }
}

/**
 * Repair corrupted SiteConfig JSON columns (empty strings or invalid JSON).
 * Must use raw SQL — Prisma findUnique cannot read a row with bad Json values.
 */
export async function ensureSiteConfigJsonIntegrity(
  configId: string = SINGLE_CONFIG_ID
): Promise<void> {
  for (const column of ARRAY_COLUMNS) {
    if (column === "socialPlatforms") continue;
    try {
      await repairJsonArrayColumn(configId, column, "[]");
    } catch (err) {
      console.error(`[ensureSiteConfigJsonIntegrity] ${column}`, err);
    }
  }

  try {
    await repairSocialPlatforms(configId);
  } catch (err) {
    console.error("[ensureSiteConfigJsonIntegrity] socialPlatforms", err);
  }

  try {
    await repairScaffoldPageIds(configId);
  } catch (err) {
    console.error("[ensureSiteConfigJsonIntegrity] scaffoldPageIds", err);
  }

  try {
    await repairPageImageUploadPaths(configId);
  } catch (err) {
    console.error("[ensureSiteConfigJsonIntegrity] pageImageUploadPaths", err);
  }
}

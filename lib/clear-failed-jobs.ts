import { prisma } from "@/lib/prisma";
import { SINGLE_CONFIG_ID } from "@/lib/site-config";

/** Remove failed social rows and failed automation tasks; keeps drafts, scheduled, published. */
export async function clearFailedJobsHistory(configId = SINGLE_CONFIG_ID) {
  const [social, tasks] = await Promise.all([
    prisma.socialPostRecord.deleteMany({
      where: { siteConfigId: configId, status: "failed" },
    }),
    prisma.automationTask.deleteMany({
      where: { siteConfigId: configId, status: "failed" },
    }),
  ]);
  return { socialDeleted: social.count, tasksDeleted: tasks.count };
}
/**
 * Regenerate the public files of every photo from its original, and of every
 * finished video from its poster frame.
 *
 * Usage: npx tsx --env-file=.env scripts/reprocess-all.ts
 *
 * Run after changing the image pipeline. Safe to run again. Photos stay online
 * while they are redone. If a job fails, the item shows as "Error" in the admin,
 * or it stays "Ready" and its id is in the dead-letter queue. HEIC photos always
 * fail, because Sharp cannot decode them.
 * With S3 + CloudFront, the CDN keeps serving the old files, so invalidate it
 * once the queue is empty:
 *   aws cloudfront create-invalidation --distribution-id <id> --paths "/*"
 */
import { getPhotoRepository } from "@/infrastructure/database/dynamodb/repositories";
import { enqueueImageProcessing } from "@/infrastructure/jobs";
import { findPosterKey } from "@/infrastructure/jobs/videoCompleteHandler";
import { findOriginalFile } from "@/infrastructure/storage";

async function main() {
  const photoRepository = getPhotoRepository();
  let queued = 0;
  let failed = 0;
  let cursor: string | undefined;

  do {
    const page = await photoRepository.findPaginated({ limit: 100, cursor });

    for (const photo of page.data) {
      const isVideo = photo.mediaType === "video";
      if (isVideo && photo.status !== "ready") {
        console.warn(`${photo.id}: skipped, use "Reprocess All" in the admin`);
        continue;
      }

      try {
        const sourceKey = isVideo
          ? await findPosterKey(photo.id)
          : await findOriginalFile(photo.id);
        if (!sourceKey) throw new Error("source file is missing");
        await enqueueImageProcessing(photo.id, sourceKey);
        queued++;
      } catch (error) {
        failed++;
        console.error(`${photo.id} (${photo.originalFilename}):`, error);
      }
    }

    cursor = page.nextCursor ?? undefined;
  } while (cursor);

  console.log(`Queued ${queued} item(s), ${failed} failed.`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error("Reprocess failed:", error);
  process.exit(1);
});

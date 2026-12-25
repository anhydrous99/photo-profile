/**
 * Regenerate the public files of every processed photo from its original.
 *
 * Usage: npx tsx --env-file=.env scripts/reprocess-all.ts
 *
 * Run after changing the image pipeline. Safe to run again. Photos stay online
 * while they are redone. With S3 + CloudFront, invalidate the CDN once the
 * queue is empty, because processed files are cached for a year:
 *   aws cloudfront create-invalidation --distribution-id <id> --paths "/*"
 */
import { getPhotoRepository } from "@/infrastructure/database/dynamodb/repositories";
import { enqueueImageProcessing } from "@/infrastructure/jobs";
import { findOriginalFile } from "@/infrastructure/storage";

async function main() {
  const photoRepository = getPhotoRepository();
  let queued = 0;
  let failed = 0;
  let cursor: string | undefined;

  do {
    const page = await photoRepository.findPaginated({
      limit: 100,
      cursor,
      status: "ready",
    });

    for (const photo of page.data) {
      // Video posters come from MediaConvert frames, not from the original
      if (photo.mediaType === "video") continue;

      try {
        const originalKey = await findOriginalFile(photo.id);
        if (!originalKey) throw new Error("original file is missing");
        await enqueueImageProcessing(photo.id, originalKey);
        queued++;
      } catch (error) {
        failed++;
        console.error(`${photo.id} (${photo.originalFilename}):`, error);
      }
    }

    cursor = page.nextCursor ?? undefined;
  } while (cursor);

  console.log(`Queued ${queued} photo(s), ${failed} failed.`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error("Reprocess failed:", error);
  process.exit(1);
});

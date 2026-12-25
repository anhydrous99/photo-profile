import { env } from "@/infrastructure/config/env";
import { logger } from "@/infrastructure/logging/logger";
import { serializeError } from "@/lib/serializeError";
import { enqueueSQS } from "./sqsEnqueue";
import type { ImageJobData, ImageJobResult } from "./types";

export type { ImageJobData, ImageJobResult };

// shortcut: this in-memory queue is lost on restart, use "Reprocess All" for stuck photos
let localQueue: Promise<unknown> = Promise.resolve();

export async function enqueueImageProcessing(
  photoId: string,
  originalKey: string,
): Promise<void> {
  if (env.STORAGE_BACKEND === "s3") {
    await enqueueSQS(photoId, originalKey);
    return;
  }

  // Lambda cannot read this server's disk, so process here, one photo at a time
  localQueue = localQueue.then(async () => {
    try {
      // Loaded on demand so S3 deployments never load Sharp in API routes
      const { processPhoto } = await import("./processPhoto");
      await processPhoto({ photoId, originalKey });
    } catch (error) {
      logger.error("Local image processing failed", {
        component: "local-image-processor",
        photoId,
        error: serializeError(error),
      });
    }
  });
}

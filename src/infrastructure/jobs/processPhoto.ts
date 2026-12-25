import { getPhotoRepository } from "@/infrastructure/database/dynamodb/repositories";
import { logger } from "@/infrastructure/logging/logger";
import { processImageJob } from "@/infrastructure/services/imageProcessingJob";
import { serializeError } from "@/lib/serializeError";
import type { ImageJobData, ImageJobResult } from "./types";

/**
 * Process a photo and save the outcome ("ready" or "error") on its record.
 * Rethrows processing errors so the caller can retry.
 */
export async function processPhoto(job: ImageJobData): Promise<ImageJobResult> {
  const photoRepository = getPhotoRepository();

  try {
    const result = await processImageJob(job);

    const photo = await photoRepository.findById(job.photoId);
    if (photo) {
      photo.status = "ready";
      photo.blurDataUrl = result.blurDataUrl;
      photo.exifData = result.exifData;
      photo.width = result.width;
      photo.height = result.height;
      photo.updatedAt = new Date();
      await photoRepository.save(photo);
    }

    return result;
  } catch (error) {
    try {
      const photo = await photoRepository.findById(job.photoId);
      if (photo) {
        photo.status = "error";
        photo.updatedAt = new Date();
        await photoRepository.save(photo);
      }
    } catch (statusUpdateError) {
      logger.warn("Failed to mark photo as error", {
        component: "image-processing",
        photoId: job.photoId,
        error: serializeError(statusUpdateError),
      });
    }
    throw error;
  }
}

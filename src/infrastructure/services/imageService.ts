import sharp from "sharp";
import fs from "fs/promises";
import path from "path";
import {
  THUMBNAIL_SIZES,
  WEBP_QUALITY,
  AVIF_QUALITY,
  WEBP_EFFORT,
  AVIF_EFFORT,
} from "@/lib/constants";
import { readPublicExif } from "./exifService";

/**
 * Generate derivative images in multiple sizes and formats
 *
 * Always writes every size in both formats, so any derivative URL works.
 * Handles:
 * - EXIF orientation auto-correction via rotate()
 * - sRGB color profile preservation via withIccProfile()
 * - Camera details and copyright via withExif(); GPS and other tags are dropped
 * - No upscaling (sizes above the original keep the original width)
 *
 * Output files:
 * - {width}w.webp - WebP format for broad browser support
 * - {width}w.avif - AVIF format for best compression
 *
 * @param inputPath - Path to the original image
 * @param outputDir - Directory to write derivative files
 * @returns Array of generated file paths
 */
export async function generateDerivatives(
  inputPath: string,
  outputDir: string,
): Promise<string[]> {
  // Ensure output directory exists
  await fs.mkdir(outputDir, { recursive: true });

  const publicExif = await readPublicExif(inputPath);
  const generatedPaths: string[] = [];

  for (const width of THUMBNAIL_SIZES) {
    // Create Sharp pipeline with:
    // - rotate(): auto-orient from EXIF (CRITICAL - prevents rotated thumbnails)
    // - resize(): fit inside target width, maintain aspect ratio
    // - withIccProfile(): keep sRGB ICC profile (CRITICAL - prevents color shift).
    // - withExif(): write only the allowed tags. Not withMetadata(), which copies
    //   all EXIF, with GPS, into public files.
    const pipeline = sharp(inputPath)
      .rotate()
      .resize(width, null, {
        fit: "inside",
        withoutEnlargement: true,
        kernel: "lanczos3",
      })
      .withIccProfile("srgb")
      .withExif(publicExif);

    // Generate WebP output
    const webpPath = path.join(outputDir, `${width}w.webp`);
    await pipeline
      .clone()
      .webp({
        quality: WEBP_QUALITY,
        effort: WEBP_EFFORT,
      })
      .toFile(webpPath);
    generatedPaths.push(webpPath);

    // Generate AVIF output
    const avifPath = path.join(outputDir, `${width}w.avif`);
    await pipeline
      .clone()
      .avif({
        quality: AVIF_QUALITY,
        effort: AVIF_EFFORT,
        // sharp 0.35 defaults to "iq", which makes files much larger at this quality
        tune: "ssim",
      })
      .toFile(avifPath);
    generatedPaths.push(avifPath);
  }

  return generatedPaths;
}

/**
 * Generate a tiny blur placeholder (LQIP) for an image
 *
 * Creates a ~10px wide WebP thumbnail encoded as a base64 data URL.
 * The result is typically 100-200 bytes, suitable for inlining in HTML
 * as a placeholder while the full image loads.
 *
 * @param inputPath - Path to the source image (original or derivative)
 * @returns Base64 data URL string (data:image/webp;base64,...)
 */
export async function generateBlurPlaceholder(
  inputPath: string,
): Promise<string> {
  const buffer = await sharp(inputPath)
    .rotate()
    .resize(10, null, { fit: "inside" })
    .webp({ quality: 20 })
    .toBuffer();
  return `data:image/webp;base64,${buffer.toString("base64")}`;
}

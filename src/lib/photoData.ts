import type { ExifData, PhotoData } from "@/domain/entities/Photo";

/** Keep only the photo fields that public client components need. */
export function toPhotoData(photo: PhotoData): PhotoData {
  return {
    id: photo.id,
    title: photo.title,
    description: photo.description,
    originalFilename: photo.originalFilename,
    blurDataUrl: photo.blurDataUrl,
    exifData: photo.exifData,
    width: photo.width,
    height: photo.height,
    mediaType: photo.mediaType,
    durationMs: photo.durationMs,
  };
}

/** One-line camera summary for page metadata, or "" without EXIF data. */
export function summarizeExif(exif: ExifData | null): string {
  if (!exif) return "";
  return [
    exif.cameraModel,
    exif.focalLength && `${exif.focalLength}mm`,
    exif.aperture && `f/${exif.aperture}`,
    exif.shutterSpeed,
    exif.iso && `ISO ${exif.iso}`,
  ]
    .filter(Boolean)
    .join(" | ");
}

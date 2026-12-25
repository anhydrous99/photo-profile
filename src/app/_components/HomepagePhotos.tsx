import { connection } from "next/server";
import {
  getCachedPublishedPhotoPool,
  sampleWeighted,
} from "@/lib/cachedPhotoPool";
import { toPhotoData } from "@/lib/photoData";
import { HomepageClient } from "@/presentation/components/HomepageClient";

export async function HomepagePhotos() {
  await connection();

  const pool = await getCachedPublishedPhotoPool();
  const photos = sampleWeighted(pool, 10);

  if (photos.length === 0) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <p className="text-text-secondary">No photos available yet.</p>
      </div>
    );
  }

  return <HomepageClient photos={photos.map(toPhotoData)} />;
}

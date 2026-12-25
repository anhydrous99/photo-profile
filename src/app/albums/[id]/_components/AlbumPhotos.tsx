import { connection } from "next/server";
import { AlbumGalleryClient } from "@/presentation/components/AlbumGalleryClient";
import { toPhotoData } from "@/lib/photoData";
import { getPhotoRepository } from "@/infrastructure/database/dynamodb/repositories";

interface AlbumPhotosProps {
  album: {
    id: string;
    title: string;
    description: string | null;
  };
}

export async function AlbumPhotos({ album }: AlbumPhotosProps) {
  await connection();

  const photoRepo = getPhotoRepository();
  const allPhotos = await photoRepo.findByAlbumId(album.id);

  // Filter to only show ready photos
  const photos = allPhotos.filter((photo) => photo.status === "ready");

  return <AlbumGalleryClient album={album} photos={photos.map(toPhotoData)} />;
}

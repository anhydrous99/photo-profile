import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { AlbumGalleryClient } from "@/presentation/components/AlbumGalleryClient";
import {
  getAlbumRepository,
  getPhotoRepository,
} from "@/infrastructure/database/dynamodb/repositories";
import { getImageUrl } from "@/infrastructure/storage";
import { summarizeExif, toPhotoData } from "@/lib/photoData";

export const revalidate = 300;

interface PageProps {
  params: Promise<{ id: string; slug: string }>;
}

const photoRepo = getPhotoRepository();

const getAlbum = cache(async (id: string) => {
  const albumRepo = getAlbumRepository();
  return albumRepo.findById(id);
});

const getAlbumPhotos = cache(async (albumId: string) => {
  const allPhotos = await photoRepo.findByAlbumId(albumId);
  return allPhotos.filter((p) => p.status === "ready");
});

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { id, slug } = await params;
  const album = await getAlbum(id);

  if (!album || !album.isPublished) {
    return { title: "Photo Not Found" };
  }

  const photo = (await getAlbumPhotos(id)).find((p) => p.id.startsWith(slug));

  if (!photo) {
    return { title: "Photo Not Found" };
  }

  const exif = summarizeExif(photo.exifData);
  const description = exif
    ? `${photo.description || album.title} — ${exif}`
    : photo.description || `A photo from ${album.title}`;

  const ogImageUrl = getImageUrl(photo.id, "1200w.webp");

  return {
    title: photo.title || album.title,
    description,
    openGraph: {
      title: photo.title || album.title,
      description,
      type: "website",
      images: [{ url: ogImageUrl, width: 1200, type: "image/webp" }],
    },
    twitter: {
      card: "summary_large_image",
      title: photo.title || album.title,
      description,
      images: [ogImageUrl],
    },
  };
}

export default async function AlbumPhotoPage({ params }: PageProps) {
  await connection();
  const { id, slug } = await params;

  const album = await getAlbum(id);

  // 404 if album doesn't exist or isn't published
  if (!album || !album.isPublished) {
    notFound();
  }

  const photos = await getAlbumPhotos(id);

  // Verify the slug matches a photo in this album
  const matchingPhoto = photos.find((p) => p.id.startsWith(slug));
  if (!matchingPhoto) {
    notFound();
  }

  // Render same layout as album page, with lightbox pre-opened on this photo
  return (
    <AlbumGalleryClient
      album={{
        id: album.id,
        title: album.title,
        description: album.description,
      }}
      photos={photos.map(toPhotoData)}
      initialPhotoSlug={slug}
    />
  );
}

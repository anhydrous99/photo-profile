import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getImageUrl } from "@/infrastructure/storage";
import {
  getCachedPublishedPhotoPool,
  sampleUniform,
} from "@/lib/cachedPhotoPool";
import { summarizeExif, toPhotoData } from "@/lib/photoData";
import { getSlug } from "@/lib/getSlug";
import { Header } from "@/presentation/components/Header";
import { HomepageClient } from "@/presentation/components/HomepageClient";
import { SocialFooter } from "@/presentation/components/SocialFooter";

export const revalidate = 300;

interface PageProps {
  params: Promise<{ slug: string }>;
}

/** Only photos in a published album have a public page. */
async function findPublishedPhoto(slug: string) {
  const pool = await getCachedPublishedPhotoPool();
  return pool.find((p) => getSlug(p.id) === slug);
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const photo = await findPublishedPhoto(slug);

  if (!photo) {
    return { title: "Photo Not Found" };
  }

  const exif = summarizeExif(photo.exifData);
  const description =
    [photo.description, exif].filter(Boolean).join(" — ") || "A photo";

  const ogImageUrl = getImageUrl(photo.id, "1200w.webp");

  return {
    title: photo.title || "Photo",
    description,
    openGraph: {
      title: photo.title || "Photo",
      description,
      type: "website",
      images: [{ url: ogImageUrl, width: 1200, type: "image/webp" }],
    },
    twitter: {
      card: "summary_large_image",
      title: photo.title || "Photo",
      description,
      images: [ogImageUrl],
    },
  };
}

export default async function PhotoDeepLinkPage({ params }: PageProps) {
  const { slug } = await params;

  const photo = await findPublishedPhoto(slug);

  if (!photo) {
    notFound();
  }

  const photos = sampleUniform(await getCachedPublishedPhotoPool(), 8);

  // The lightbox can only open a photo that is in the set
  if (!photos.some((p) => p.id === photo.id)) {
    photos[photos.length - 1] = photo;
  }

  return (
    <>
      <Header />
      <main className="mx-auto max-w-6xl px-4 py-8">
        <HomepageClient
          photos={photos.map(toPhotoData)}
          initialPhotoSlug={slug}
        />
      </main>
      <SocialFooter />
    </>
  );
}

import { describe, it, expect, vi } from "vitest";
import type { PhotoPoolEntry } from "@/lib/cachedPhotoPool";

const published: PhotoPoolEntry = {
  id: "aaaaaaaa-0000-4000-8000-000000000001",
  title: "Sunset",
  description: null,
  originalFilename: "sunset.jpg",
  blurDataUrl: null,
  exifData: null,
  width: 100,
  height: 100,
  mediaType: "image",
  durationMs: null,
  weight: 1,
};

vi.mock("@/lib/cachedPhotoPool", () => ({
  getCachedPublishedPhotoPool: async () => [published],
  sampleUniform: () => [{ ...published, id: "cccccccc-other" }],
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("404");
  },
}));

import PhotoDeepLinkPage, { generateMetadata } from "../page";

const props = (slug: string) => ({ params: Promise.resolve({ slug }) });

describe("/photo/[slug]", () => {
  it("describes a published photo", async () => {
    const metadata = await generateMetadata(props("aaaaaaaa"));
    expect(metadata.title).toBe("Sunset");
  });

  it("always includes the linked photo in the gallery", async () => {
    const page = await PhotoDeepLinkPage(props("aaaaaaaa"));
    expect(JSON.stringify(page)).toContain(published.id);
  });

  // A shorter prefix must not match either, or slugs could be guessed
  it.each(["bbbbbbbb", "a"])("hides unpublished photo %s", async (slug) => {
    const metadata = await generateMetadata(props(slug));
    expect(metadata.title).toBe("Photo Not Found");
    await expect(PhotoDeepLinkPage(props(slug))).rejects.toThrow("404");
  });
});

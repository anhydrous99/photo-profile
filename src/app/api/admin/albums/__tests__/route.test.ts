/** Album routes against the real repositories and local DynamoDB. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { Photo } from "@/domain/entities";

const mockDeletePhotoFiles = vi.hoisted(() => vi.fn());

vi.mock("@/lib/requireAuth", () => ({
  requireAuth: async () => ({ isAuth: true }),
}));
vi.mock("@/infrastructure/storage", () => ({
  deletePhotoFiles: mockDeletePhotoFiles,
}));

import {
  createTables,
  deleteTables,
} from "@/infrastructure/database/dynamodb/tables";
import {
  getAlbumRepository,
  getPhotoRepository,
} from "@/infrastructure/database/dynamodb/repositories";
import { GET, POST } from "../route";
import { DELETE, PATCH } from "../[id]/route";
import { POST as addToAlbum } from "../../photos/[id]/albums/route";

const albums = getAlbumRepository();
const photos = getPhotoRepository();

const request = (method: string, body: unknown) =>
  new NextRequest("http://localhost/api", {
    method,
    body: JSON.stringify(body),
  });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function createAlbumWithPhotos(photoIds: string[]): Promise<string> {
  const response = await POST(
    request("POST", { title: "Trip", description: null, tags: null }),
  );
  expect(response.status).toBe(201);
  const { id: albumId } = await response.json();

  for (const id of photoIds) {
    const photo: Photo = {
      id,
      title: null,
      description: null,
      originalFilename: "test.jpg",
      blurDataUrl: null,
      exifData: null,
      width: 100,
      height: 100,
      status: "ready",
      mediaType: "image",
      durationMs: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    await photos.save(photo);
    const added = await addToAlbum(request("POST", { albumId }), params(id));
    expect(added.status).toBe(201);
  }
  return albumId;
}

describe("album routes", () => {
  beforeAll(async () => {
    await deleteTables();
    await createTables();
  }, 30000);
  afterAll(async () => {
    await deleteTables();
  }, 30000);

  it("keeps photo order and count through create, add and publish", async () => {
    // Highest id first, so stored order differs from the order of adding
    const ids = [
      "cccccccc-0000-4000-8000-000000000001",
      "bbbbbbbb-0000-4000-8000-000000000001",
      "aaaaaaaa-0000-4000-8000-000000000001",
      "dddddddd-0000-4000-8000-000000000001",
    ];
    const albumId = await createAlbumWithPhotos(ids);

    const published = await PATCH(
      request("PATCH", { isPublished: true }),
      params(albumId),
    );
    expect(published.status).toBe(200);

    const list = await (await GET()).json();
    expect(list).toMatchObject([
      { id: albumId, isPublished: true, photoCount: 4, coverPhotoId: ids[0] },
    ]);
    expect((await photos.findByAlbumId(albumId)).map((p) => p.id)).toEqual(ids);
  });

  it("refuses to add a photo to an album that does not exist", async () => {
    const photoId = "eeeeeeee-0000-4000-8000-000000000001";
    await createAlbumWithPhotos([photoId]);
    const missing = "ffffffff-0000-4000-8000-000000000001";

    const response = await addToAlbum(
      request("POST", { albumId: missing }),
      params(photoId),
    );

    expect(response.status).toBe(404);
    expect(await albums.findById(missing)).toBeNull();
    expect(await photos.getAlbumIds(photoId)).not.toContain(missing);
  });

  it("keeps the album and photo when file deletion fails, so it can be retried", async () => {
    const photoId = "99999999-0000-4000-8000-000000000001";
    const albumId = await createAlbumWithPhotos([photoId]);
    const deleteAll = () =>
      DELETE(request("DELETE", { deletePhotos: true }), params(albumId));

    mockDeletePhotoFiles.mockRejectedValueOnce(new Error("S3 is down"));
    expect((await deleteAll()).status).toBe(500);
    expect(await photos.findById(photoId)).not.toBeNull();
    expect(await albums.findById(albumId)).not.toBeNull();

    expect((await deleteAll()).status).toBe(204);
    expect(await photos.findById(photoId)).toBeNull();
    expect(await albums.findById(albumId)).toBeNull();
  });
});

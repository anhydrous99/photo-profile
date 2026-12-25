import { describe, it, expect } from "vitest";
import { revalidateTag } from "next/cache";
import { PHOTO_POOL_CACHE_TAG } from "../constants";
import { revalidateAlbumPaths } from "../revalidateAlbumPaths";

describe("revalidateAlbumPaths", () => {
  it("drops the published photo pool at once, so unpublished photos go away", () => {
    revalidateAlbumPaths();
    expect(revalidateTag).toHaveBeenCalledWith(PHOTO_POOL_CACHE_TAG, {
      expire: 0,
    });
  });
});

import type { Photo } from "../entities/Photo";

// Cursor-based pagination for DynamoDB compatibility
export interface PaginatedResult<T> {
  data: T[];
  nextCursor: string | null;
}

// Cursor-based pagination for DynamoDB compatibility
export interface PaginationOptions {
  limit: number;
  cursor?: string;
  status?: Photo["status"];
  albumFilter?: "all" | "none";
}

export interface PhotoRepository {
  findById(id: string): Promise<Photo | null>;
  findPaginated(options: PaginationOptions): Promise<PaginatedResult<Photo>>;
  findByAlbumId(albumId: string): Promise<Photo[]>;
  save(photo: Photo): Promise<void>;
  delete(id: string): Promise<void>;

  // Album membership methods
  getAlbumIds(photoId: string): Promise<string[]>;
  addToAlbum(photoId: string, albumId: string): Promise<void>;
  removeFromAlbum(photoId: string, albumId: string): Promise<void>;
  updatePhotoSortOrders(albumId: string, photoIds: string[]): Promise<void>;

  // Stale detection
  findStaleProcessing(thresholdMs: number): Promise<Photo[]>;
}

import {
  GetCommand,
  PutCommand,
  DeleteCommand,
  QueryCommand,
  ScanCommand,
  UpdateCommand,
  BatchGetCommand,
  BatchWriteCommand,
} from "@aws-sdk/lib-dynamodb";
import type { QueryCommandInput } from "@aws-sdk/lib-dynamodb";
import { docClient } from "../client";
import { updateIfExists } from "../updateIfExists";
import { TABLE_NAMES } from "../tables";
import type {
  PhotoRepository,
  PaginatedResult,
  PaginationOptions,
} from "@/domain/repositories/PhotoRepository";
import type { Photo, ExifData } from "@/domain/entities/Photo";
import { PhotoRandomService } from "./PhotoRandomService";
import type { PhotoPoolEntry } from "./PhotoRandomService";
import { logger } from "@/infrastructure/logging/logger";
import { serializeError } from "@/lib/serializeError";

export { calculateAlbumWeight } from "./PhotoRandomService";
export type { PhotoPoolEntry } from "./PhotoRandomService";

export class DynamoDBPhotoRepository implements PhotoRepository {
  private randomService: PhotoRandomService;

  constructor() {
    this.randomService = new PhotoRandomService(this.batchGetPhotos.bind(this));
  }

  async findById(id: string): Promise<Photo | null> {
    const result = await docClient.send(
      new GetCommand({
        TableName: TABLE_NAMES.PHOTOS,
        Key: { id },
      }),
    );
    return result.Item ? this.toDomain(result.Item) : null;
  }

  async findPaginated(
    options: PaginationOptions,
  ): Promise<PaginatedResult<Photo>> {
    const { limit, cursor, status, albumFilter } = options;

    if (albumFilter === "none") {
      return this.findPaginatedWithAlbumFilter(options);
    }

    if (status) {
      return this.findPaginatedByStatus(limit, cursor, status);
    }

    return this.findPaginatedAll(limit, cursor);
  }

  private async findPaginatedAll(
    limit: number,
    cursor?: string,
  ): Promise<PaginatedResult<Photo>> {
    const items = await this.queryPhotos(limit + 1, cursor, {
      IndexName: "createdAt-index",
      KeyConditionExpression: "#type = :type",
      ExpressionAttributeNames: { "#type": "_type" },
      ExpressionAttributeValues: { ":type": "PHOTO" },
    });

    return this.buildPaginatedResult(items, limit, (lastItem) => ({
      id: lastItem.id,
      _type: "PHOTO",
      createdAt: lastItem.createdAt,
    }));
  }

  private async findPaginatedByStatus(
    limit: number,
    cursor: string | undefined,
    status: Photo["status"],
  ): Promise<PaginatedResult<Photo>> {
    const items = await this.queryPhotos(limit + 1, cursor, {
      IndexName: "status-createdAt-index",
      KeyConditionExpression: "#status = :status",
      ExpressionAttributeNames: { "#status": "status" },
      ExpressionAttributeValues: { ":status": status },
    });

    return this.buildPaginatedResult(items, limit, (lastItem) => ({
      id: lastItem.id,
      status: lastItem.status,
      createdAt: lastItem.createdAt,
    }));
  }

  /** One query returns at most 1 MB, so keep asking until `count` or the end. */
  private async queryPhotos(
    count: number,
    cursor: string | undefined,
    index: Omit<QueryCommandInput, "TableName">,
  ): Promise<Record<string, unknown>[]> {
    const items: Record<string, unknown>[] = [];
    let lastKey = this.decodeCursor(cursor);

    do {
      const result = await docClient.send(
        new QueryCommand({
          ...index,
          TableName: TABLE_NAMES.PHOTOS,
          ScanIndexForward: false,
          Limit: count - items.length,
          ExclusiveStartKey: lastKey,
        }),
      );
      items.push(...(result.Items ?? []));
      lastKey = result.LastEvaluatedKey;
    } while (lastKey && items.length < count);

    return items;
  }

  private async findPaginatedWithAlbumFilter(
    options: PaginationOptions,
  ): Promise<PaginatedResult<Photo>> {
    const { limit, cursor, status } = options;

    const assignedPhotoIds = await this.getAllAssignedPhotoIds();

    let lastKey = this.decodeCursor(cursor);

    const collected: Record<string, unknown>[] = [];
    let exhausted = false;

    while (collected.length < limit + 1 && !exhausted) {
      const batchLimit = (limit + 1) * 3;

      const result = status
        ? await docClient.send(
            new QueryCommand({
              TableName: TABLE_NAMES.PHOTOS,
              IndexName: "status-createdAt-index",
              KeyConditionExpression: "#status = :status",
              ExpressionAttributeNames: { "#status": "status" },
              ExpressionAttributeValues: { ":status": status },
              ScanIndexForward: false,
              Limit: batchLimit,
              ExclusiveStartKey: lastKey,
            }),
          )
        : await docClient.send(
            new QueryCommand({
              TableName: TABLE_NAMES.PHOTOS,
              IndexName: "createdAt-index",
              KeyConditionExpression: "#type = :type",
              ExpressionAttributeNames: { "#type": "_type" },
              ExpressionAttributeValues: { ":type": "PHOTO" },
              ScanIndexForward: false,
              Limit: batchLimit,
              ExclusiveStartKey: lastKey,
            }),
          );

      const items = result.Items ?? [];
      for (const item of items) {
        if (!assignedPhotoIds.has(item.id as string)) {
          collected.push(item);
          if (collected.length > limit) break;
        }
      }

      lastKey = result.LastEvaluatedKey;
      if (!lastKey || items.length === 0) {
        exhausted = true;
      }
    }

    const hasMore = collected.length > limit;
    const pageItems = hasMore ? collected.slice(0, limit) : collected;

    let nextCursor: string | null = null;
    if (hasMore && pageItems.length > 0) {
      const lastItem = pageItems[pageItems.length - 1];
      const lastEvaluatedKey: Record<string, unknown> = {
        id: lastItem.id,
        createdAt: lastItem.createdAt,
      };
      if (status) {
        lastEvaluatedKey.status = lastItem.status;
      } else {
        lastEvaluatedKey._type = "PHOTO";
      }
      nextCursor = this.encodeCursor(lastEvaluatedKey);
    }

    return {
      data: pageItems.map((item) => this.toDomain(item)),
      nextCursor,
    };
  }

  private async getAllAssignedPhotoIds(): Promise<Set<string>> {
    const photoIds = new Set<string>();
    let lastKey: Record<string, unknown> | undefined;

    do {
      const result = await docClient.send(
        new ScanCommand({
          TableName: TABLE_NAMES.ALBUM_PHOTOS,
          ProjectionExpression: "photoId",
          ExclusiveStartKey: lastKey,
        }),
      );

      for (const item of result.Items ?? []) {
        photoIds.add(item.photoId as string);
      }

      lastKey = result.LastEvaluatedKey;
    } while (lastKey);

    return photoIds;
  }

  async findByAlbumId(albumId: string): Promise<Photo[]> {
    const result = await docClient.send(
      new QueryCommand({
        TableName: TABLE_NAMES.ALBUM_PHOTOS,
        KeyConditionExpression: "albumId = :albumId",
        ExpressionAttributeValues: { ":albumId": albumId },
      }),
    );

    const albumPhotoItems = result.Items ?? [];
    if (albumPhotoItems.length === 0) return [];

    const sorted = albumPhotoItems.sort(
      (a, b) => (a.sortOrder as number) - (b.sortOrder as number),
    );

    const photoIds = sorted.map((item) => item.photoId as string);
    const photos = await this.batchGetPhotos(photoIds);

    const photoMap = new Map<string, Photo>();
    for (const photo of photos) {
      photoMap.set(photo.id, photo);
    }

    return photoIds
      .map((id) => photoMap.get(id))
      .filter((p): p is Photo => p !== undefined);
  }

  async save(photo: Photo): Promise<void> {
    await docClient.send(
      new PutCommand({
        TableName: TABLE_NAMES.PHOTOS,
        Item: this.toDatabase(photo),
      }),
    );
  }

  async delete(id: string): Promise<void> {
    const albumIds = await this.getAlbumIds(id);

    await docClient.send(
      new DeleteCommand({
        TableName: TABLE_NAMES.PHOTOS,
        Key: { id },
      }),
    );

    if (albumIds.length > 0) {
      const deleteRequests = albumIds.map((albumId) => ({
        DeleteRequest: {
          Key: { albumId, photoId: id },
        },
      }));

      for (let i = 0; i < deleteRequests.length; i += 25) {
        const batch = deleteRequests.slice(i, i + 25);
        await docClient.send(
          new BatchWriteCommand({
            RequestItems: {
              [TABLE_NAMES.ALBUM_PHOTOS]: batch,
            },
          }),
        );
      }

      for (const albumId of albumIds) {
        await this.clearCoverPhotoIdIfMatch(albumId, id);
      }
    }
  }

  async getAlbumIds(photoId: string): Promise<string[]> {
    const result = await docClient.send(
      new QueryCommand({
        TableName: TABLE_NAMES.ALBUM_PHOTOS,
        IndexName: "photoId-albumId-index",
        KeyConditionExpression: "photoId = :photoId",
        ExpressionAttributeValues: { ":photoId": photoId },
      }),
    );

    return (result.Items ?? []).map((item) => item.albumId as string);
  }

  async addToAlbum(photoId: string, albumId: string): Promise<void> {
    const existingResult = await docClient.send(
      new GetCommand({
        TableName: TABLE_NAMES.ALBUM_PHOTOS,
        Key: { albumId, photoId },
      }),
    );

    if (existingResult.Item) return;

    const maxSortOrder = await this.getMaxSortOrder(albumId);
    const nextOrder = maxSortOrder + 1;

    await docClient.send(
      new PutCommand({
        TableName: TABLE_NAMES.ALBUM_PHOTOS,
        Item: { albumId, photoId, sortOrder: nextOrder },
      }),
    );

    await this.autoSetCoverPhotoId(albumId, photoId);
  }

  async removeFromAlbum(photoId: string, albumId: string): Promise<void> {
    await docClient.send(
      new DeleteCommand({
        TableName: TABLE_NAMES.ALBUM_PHOTOS,
        Key: { albumId, photoId },
      }),
    );

    await this.clearCoverPhotoIdIfMatch(albumId, photoId);
  }

  async updatePhotoSortOrders(
    albumId: string,
    photoIds: string[],
  ): Promise<void> {
    for (let i = 0; i < photoIds.length; i += 25) {
      await Promise.all(
        photoIds.slice(i, i + 25).map((photoId, batchIndex) =>
          updateIfExists({
            TableName: TABLE_NAMES.ALBUM_PHOTOS,
            Key: { albumId, photoId },
            UpdateExpression: "SET sortOrder = :order",
            ConditionExpression: "attribute_exists(photoId)",
            ExpressionAttributeValues: { ":order": i + batchIndex },
          }),
        ),
      );
    }
  }

  async getPublishedPhotoPool(): Promise<PhotoPoolEntry[]> {
    return this.randomService.getPublishedPhotoPool();
  }

  async findStaleProcessing(thresholdMs: number): Promise<Photo[]> {
    const cutoff = Date.now() - thresholdMs;

    const result = await docClient.send(
      new QueryCommand({
        TableName: TABLE_NAMES.PHOTOS,
        IndexName: "status-createdAt-index",
        KeyConditionExpression: "#status = :status AND createdAt < :cutoff",
        ExpressionAttributeNames: { "#status": "status" },
        ExpressionAttributeValues: {
          ":status": "processing",
          ":cutoff": cutoff,
        },
      }),
    );

    return (result.Items ?? []).map((item) => this.toDomain(item));
  }

  private async batchGetPhotos(photoIds: string[]): Promise<Photo[]> {
    if (photoIds.length === 0) return [];

    const photos: Photo[] = [];

    for (let i = 0; i < photoIds.length; i += 100) {
      const batch = photoIds.slice(i, i + 100);
      const keys = batch.map((id) => ({ id }));

      const result = await docClient.send(
        new BatchGetCommand({
          RequestItems: {
            [TABLE_NAMES.PHOTOS]: { Keys: keys },
          },
        }),
      );

      const items = result.Responses?.[TABLE_NAMES.PHOTOS] ?? [];
      photos.push(...items.map((item) => this.toDomain(item)));
    }

    return photos;
  }

  private async getMaxSortOrder(albumId: string): Promise<number> {
    // The table is sorted by photoId, so the highest sortOrder can be anywhere
    let max = -1;
    let lastKey: Record<string, unknown> | undefined;

    do {
      const result = await docClient.send(
        new QueryCommand({
          TableName: TABLE_NAMES.ALBUM_PHOTOS,
          KeyConditionExpression: "albumId = :albumId",
          ExpressionAttributeValues: { ":albumId": albumId },
          ProjectionExpression: "sortOrder",
          ConsistentRead: true,
          ExclusiveStartKey: lastKey,
        }),
      );

      for (const item of result.Items ?? []) {
        max = Math.max(max, item.sortOrder as number);
      }

      lastKey = result.LastEvaluatedKey;
    } while (lastKey);

    return max;
  }

  private async autoSetCoverPhotoId(
    albumId: string,
    photoId: string,
  ): Promise<void> {
    try {
      await docClient.send(
        new UpdateCommand({
          TableName: TABLE_NAMES.ALBUMS,
          Key: { id: albumId },
          UpdateExpression: "SET coverPhotoId = :photoId",
          ConditionExpression:
            "attribute_exists(id) AND (attribute_not_exists(coverPhotoId) OR attribute_type(coverPhotoId, :nullType))",
          ExpressionAttributeValues: {
            ":photoId": photoId,
            ":nullType": "NULL",
          },
        }),
      );
    } catch (error) {
      if (
        error instanceof Error &&
        error.name === "ConditionalCheckFailedException"
      ) {
        return; // Cover already set, or album deleted — nothing to do
      }
      logger.debug("Auto-set coverPhotoId failed", {
        albumId,
        photoId,
        error: serializeError(error),
      });
    }
  }

  private async clearCoverPhotoIdIfMatch(
    albumId: string,
    photoId: string,
  ): Promise<void> {
    try {
      await docClient.send(
        new UpdateCommand({
          TableName: TABLE_NAMES.ALBUMS,
          Key: { id: albumId },
          UpdateExpression: "SET coverPhotoId = :null",
          ConditionExpression: "coverPhotoId = :photoId",
          ExpressionAttributeValues: {
            ":null": null,
            ":photoId": photoId,
          },
        }),
      );
    } catch (error) {
      if (
        error instanceof Error &&
        error.name === "ConditionalCheckFailedException"
      ) {
        return; // Cover was a different photo — nothing to do
      }
      logger.debug("Clear coverPhotoId failed", {
        albumId,
        photoId,
        error: serializeError(error),
      });
    }
  }

  private decodeCursor(
    cursor: string | undefined,
  ): Record<string, unknown> | undefined {
    if (!cursor) return undefined;
    return JSON.parse(Buffer.from(cursor, "base64").toString("utf-8"));
  }

  private encodeCursor(key: Record<string, unknown>): string {
    return Buffer.from(JSON.stringify(key)).toString("base64");
  }

  private buildPaginatedResult(
    items: Record<string, unknown>[],
    limit: number,
    cursorKeys: (lastItem: Record<string, unknown>) => Record<string, unknown>,
  ): PaginatedResult<Photo> {
    const hasMore = items.length > limit;
    const pageItems = hasMore ? items.slice(0, limit) : items;

    let nextCursor: string | null = null;
    if (hasMore && pageItems.length > 0) {
      const lastItem = pageItems[pageItems.length - 1];
      nextCursor = this.encodeCursor(cursorKeys(lastItem));
    }

    return {
      data: pageItems.map((item) => this.toDomain(item)),
      nextCursor,
    };
  }

  private toDomain(item: Record<string, unknown>): Photo {
    return {
      id: item.id as string,
      title: (item.title as string) ?? null,
      description: (item.description as string) ?? null,
      originalFilename: item.originalFilename as string,
      blurDataUrl: (item.blurDataUrl as string) ?? null,
      exifData: item.exifData ? (item.exifData as ExifData) : null,
      width:
        item.width !== undefined && item.width !== null
          ? (item.width as number)
          : null,
      height:
        item.height !== undefined && item.height !== null
          ? (item.height as number)
          : null,
      status: item.status as Photo["status"],
      // Legacy records predate video support; default them to "image".
      mediaType: item.mediaType === "video" ? "video" : "image",
      durationMs:
        item.durationMs !== undefined && item.durationMs !== null
          ? (item.durationMs as number)
          : null,
      createdAt: new Date(item.createdAt as number),
      updatedAt: new Date(item.updatedAt as number),
    };
  }

  private toDatabase(photo: Photo): Record<string, unknown> {
    return {
      id: photo.id,
      title: photo.title,
      description: photo.description,
      originalFilename: photo.originalFilename,
      blurDataUrl: photo.blurDataUrl,
      exifData: photo.exifData,
      width: photo.width,
      height: photo.height,
      status: photo.status,
      mediaType: photo.mediaType,
      durationMs: photo.durationMs,
      createdAt: photo.createdAt.getTime(),
      updatedAt: photo.updatedAt.getTime(),
      _type: "PHOTO",
      slug: photo.id.slice(0, 8),
    };
  }
}

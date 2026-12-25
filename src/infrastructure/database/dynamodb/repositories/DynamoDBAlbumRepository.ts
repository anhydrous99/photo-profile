import {
  GetCommand,
  PutCommand,
  DeleteCommand,
  QueryCommand,
  ScanCommand,
  BatchWriteCommand,
} from "@aws-sdk/lib-dynamodb";
import { docClient } from "../client";
import { updateIfExists } from "../updateIfExists";
import { TABLE_NAMES } from "../tables";
import type { AlbumRepository } from "@/domain/repositories/AlbumRepository";
import type { Album } from "@/domain/entities/Album";

export class DynamoDBAlbumRepository implements AlbumRepository {
  async findById(id: string): Promise<Album | null> {
    const result = await docClient.send(
      new GetCommand({
        TableName: TABLE_NAMES.ALBUMS,
        Key: { id },
      }),
    );
    return result.Item ? this.toDomain(result.Item) : null;
  }

  async findAll(): Promise<Album[]> {
    const result = await docClient.send(
      new QueryCommand({
        TableName: TABLE_NAMES.ALBUMS,
        IndexName: "sortOrder-index",
        KeyConditionExpression: "#type = :type",
        ExpressionAttributeNames: { "#type": "_type" },
        ExpressionAttributeValues: { ":type": "ALBUM" },
        ScanIndexForward: true,
      }),
    );
    return (result.Items ?? []).map((item) => this.toDomain(item));
  }

  async findPublished(): Promise<Album[]> {
    const result = await docClient.send(
      new QueryCommand({
        TableName: TABLE_NAMES.ALBUMS,
        IndexName: "isPublished-sortOrder-index",
        KeyConditionExpression: "isPublished = :published",
        ExpressionAttributeValues: { ":published": 1 },
        ScanIndexForward: true,
      }),
    );
    return (result.Items ?? []).map((item) => this.toDomain(item));
  }

  async save(album: Album): Promise<void> {
    await docClient.send(
      new PutCommand({
        TableName: TABLE_NAMES.ALBUMS,
        Item: this.toDatabase(album),
      }),
    );
  }

  async getPhotoCounts(): Promise<Map<string, number>> {
    // Counted from the membership rows: a stored counter drifts out of sync
    const counts = new Map<string, number>();
    let lastKey: Record<string, unknown> | undefined;

    do {
      const result = await docClient.send(
        new ScanCommand({
          TableName: TABLE_NAMES.ALBUM_PHOTOS,
          ProjectionExpression: "albumId",
          ExclusiveStartKey: lastKey,
        }),
      );

      for (const item of result.Items ?? []) {
        const albumId = item.albumId as string;
        counts.set(albumId, (counts.get(albumId) ?? 0) + 1);
      }

      lastKey = result.LastEvaluatedKey;
    } while (lastKey);

    return counts;
  }

  async updateSortOrders(albumIds: string[]): Promise<void> {
    for (let i = 0; i < albumIds.length; i += 25) {
      const batch = albumIds.slice(i, i + 25);
      const updatePromises = batch.map((albumId, batchIndex) =>
        updateIfExists({
          TableName: TABLE_NAMES.ALBUMS,
          Key: { id: albumId },
          UpdateExpression: "SET sortOrder = :order",
          ConditionExpression: "attribute_exists(id)",
          ExpressionAttributeValues: { ":order": i + batchIndex },
        }),
      );
      await Promise.all(updatePromises);
    }
  }

  async deleteAlbumOnly(albumId: string): Promise<void> {
    await this.deleteAlbumPhotosEntries(albumId);
    await docClient.send(
      new DeleteCommand({
        TableName: TABLE_NAMES.ALBUMS,
        Key: { id: albumId },
      }),
    );
  }

  private async getAlbumPhotoIds(albumId: string): Promise<string[]> {
    const result = await docClient.send(
      new QueryCommand({
        TableName: TABLE_NAMES.ALBUM_PHOTOS,
        KeyConditionExpression: "albumId = :albumId",
        ExpressionAttributeValues: { ":albumId": albumId },
      }),
    );
    return (result.Items ?? []).map((item) => item.photoId as string);
  }

  private async deleteAlbumPhotosEntries(albumId: string): Promise<void> {
    const photoIds = await this.getAlbumPhotoIds(albumId);
    if (photoIds.length === 0) return;

    const deleteRequests = photoIds.map((photoId) => ({
      DeleteRequest: {
        Key: { albumId, photoId },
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
  }

  private toDomain(item: Record<string, unknown>): Album {
    return {
      id: item.id as string,
      title: item.title as string,
      description: (item.description as string) ?? null,
      tags: (item.tags as string) ?? null,
      coverPhotoId: (item.coverPhotoId as string) ?? null,
      sortOrder: item.sortOrder as number,
      isPublished: item.isPublished === 1 || item.isPublished === true,
      createdAt: new Date(item.createdAt as number),
    };
  }

  private toDatabase(album: Album): Record<string, unknown> {
    return {
      id: album.id,
      title: album.title,
      description: album.description,
      tags: album.tags,
      coverPhotoId: album.coverPhotoId,
      sortOrder: album.sortOrder,
      isPublished: album.isPublished ? 1 : 0,
      createdAt: album.createdAt.getTime(),
      _type: "ALBUM",
    };
  }
}

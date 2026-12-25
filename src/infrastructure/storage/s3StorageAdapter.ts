import {
  PutObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  DeleteObjectsCommand,
} from "@aws-sdk/client-s3";
import { s3Client } from "./s3Client";
import { env } from "@/infrastructure/config/env";
import { logger } from "@/infrastructure/logging/logger";
import type { StorageAdapter } from "./types";

const GET_TIMEOUT_MS = 30_000;

// DeleteObjects accepts at most 1000 keys per request
const DELETE_BATCH_SIZE = 1000;

export class S3StorageAdapter implements StorageAdapter {
  private readonly bucket: string;

  constructor() {
    this.bucket = env.AWS_S3_BUCKET!;
  }

  async saveFile(
    key: string,
    data: Buffer,
    contentType: string,
  ): Promise<void> {
    await s3Client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: data,
        ContentType: contentType,
      }),
    );
    logger.debug("S3 file saved", { key, contentType, size: data.length });
  }

  async getFile(key: string): Promise<Buffer> {
    const abortController = new AbortController();
    const timeout = setTimeout(() => abortController.abort(), GET_TIMEOUT_MS);

    try {
      const response = await s3Client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: key,
        }),
        { abortSignal: abortController.signal },
      );

      if (!response.Body) {
        throw new Error(`Empty response body for key: ${key}`);
      }

      const bytes = await response.Body.transformToByteArray();
      return Buffer.from(bytes);
    } catch (error) {
      if (error instanceof Error && error.name === "NoSuchKey") {
        throw new Error(`File not found: ${key}`);
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  async deleteFiles(prefix: string): Promise<void> {
    const objects = await this.listAllObjects(prefix);

    for (let i = 0; i < objects.length; i += DELETE_BATCH_SIZE) {
      const response = await s3Client.send(
        new DeleteObjectsCommand({
          Bucket: this.bucket,
          Delete: {
            Objects: objects
              .slice(i, i + DELETE_BATCH_SIZE)
              .map((obj) => ({ Key: obj.Key })),
            Quiet: true,
          },
        }),
      );
      // S3 reports per-key failures in a successful response
      if (response.Errors?.length) {
        throw new Error(
          `Failed to delete ${response.Errors.length} file(s) under ${prefix}: ${response.Errors[0].Code}`,
        );
      }
    }
    logger.debug("S3 files deleted", { prefix, count: objects.length });
  }

  async listFiles(prefix: string): Promise<string[]> {
    const objects = await this.listAllObjects(prefix);
    return objects.map((obj) => obj.Key).filter((key): key is string => !!key);
  }

  private async listAllObjects(
    prefix: string,
  ): Promise<Array<{ Key?: string }>> {
    const allObjects: Array<{ Key?: string }> = [];
    let continuationToken: string | undefined;

    do {
      const response = await s3Client.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        }),
      );

      if (response.Contents) {
        allObjects.push(...response.Contents);
      }

      continuationToken = response.NextContinuationToken;
    } while (continuationToken);

    return allObjects;
  }
}

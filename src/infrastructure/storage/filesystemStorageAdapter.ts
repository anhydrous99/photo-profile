import { mkdir, writeFile, readFile, rm, readdir } from "fs/promises";
import { dirname, resolve, sep } from "path";
import { env } from "@/infrastructure/config/env";
import { assertValidUUID } from "@/infrastructure/validation";
import type { StorageAdapter } from "./types";

const PHOTO_PATH_PREFIXES = ["originals/", "processed/"] as const;

function validatePhotoKeyIfApplicable(key: string): void {
  for (const prefix of PHOTO_PATH_PREFIXES) {
    if (key.startsWith(prefix)) {
      const photoId = key.slice(prefix.length).split("/")[0];
      assertValidUUID(photoId, "photoId");
      return;
    }
  }
}

export class FilesystemStorageAdapter implements StorageAdapter {
  private resolvePath(key: string): string {
    const root = resolve(env.STORAGE_PATH);
    const filePath = resolve(root, key);
    if (!filePath.startsWith(root + sep)) {
      throw new Error("Path is outside the storage directory");
    }
    return filePath;
  }

  async saveFile(
    key: string,
    data: Buffer,
    _contentType: string,
  ): Promise<void> {
    validatePhotoKeyIfApplicable(key);
    const filePath = this.resolvePath(key);
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, data);
  }

  async getFile(key: string): Promise<Buffer> {
    validatePhotoKeyIfApplicable(key);
    try {
      return await readFile(this.resolvePath(key));
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        throw new Error(`File not found: ${key}`);
      }
      throw error;
    }
  }

  async deleteFiles(prefix: string): Promise<void> {
    validatePhotoKeyIfApplicable(prefix);
    const dirPath = this.resolvePath(prefix);
    await rm(dirPath, { recursive: true, force: true });
  }

  async listFiles(prefix: string): Promise<string[]> {
    validatePhotoKeyIfApplicable(prefix);
    const dirPath = this.resolvePath(prefix);
    try {
      const entries = await readdir(dirPath);
      return entries.map((entry) => `${prefix}/${entry}`);
    } catch {
      return [];
    }
  }
}

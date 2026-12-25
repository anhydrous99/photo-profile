import { describe, it, expect, vi, beforeEach } from "vitest";

const mockEnqueueSQS = vi.hoisted(() => vi.fn());
const mockProcessPhoto = vi.hoisted(() => vi.fn());
const mockEnv = vi.hoisted(() => ({ STORAGE_BACKEND: "s3" }));

vi.mock("../sqsEnqueue", () => ({ enqueueSQS: mockEnqueueSQS }));
vi.mock("../processPhoto", () => ({ processPhoto: mockProcessPhoto }));
vi.mock("@/infrastructure/config/env", () => ({ env: mockEnv }));
vi.mock("@/infrastructure/logging/logger", () => ({
  logger: { error: vi.fn() },
}));

import { enqueueImageProcessing } from "../enqueue";

describe("enqueueImageProcessing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnv.STORAGE_BACKEND = "s3";
  });

  it("sends the job to SQS when files are in S3", async () => {
    await enqueueImageProcessing("photo-001", "originals/photo-001/image.jpg");

    expect(mockEnqueueSQS).toHaveBeenCalledWith(
      "photo-001",
      "originals/photo-001/image.jpg",
    );
    expect(mockProcessPhoto).not.toHaveBeenCalled();
  });

  it("propagates SQS errors", async () => {
    mockEnqueueSQS.mockRejectedValueOnce(new Error("SQS unavailable"));

    await expect(
      enqueueImageProcessing("photo-001", "originals/photo-001/image.jpg"),
    ).rejects.toThrow("SQS unavailable");
  });

  it("processes local files one at a time, and goes on after a failure", async () => {
    mockEnv.STORAGE_BACKEND = "filesystem";
    let failFirst: (error: Error) => void = () => {};
    mockProcessPhoto
      .mockReturnValueOnce(new Promise((_, reject) => (failFirst = reject)))
      .mockResolvedValueOnce(undefined);

    await enqueueImageProcessing("photo-001", "originals/photo-001/a.jpg");
    await enqueueImageProcessing("photo-002", "originals/photo-002/b.jpg");
    await vi.waitFor(() => expect(mockProcessPhoto).toHaveBeenCalledTimes(1));

    failFirst(new Error("corrupt file"));
    await vi.waitFor(() => expect(mockProcessPhoto).toHaveBeenCalledTimes(2));
    expect(mockProcessPhoto).toHaveBeenLastCalledWith({
      photoId: "photo-002",
      originalKey: "originals/photo-002/b.jpg",
    });
    expect(mockEnqueueSQS).not.toHaveBeenCalled();
  });
});

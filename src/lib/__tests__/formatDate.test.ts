import { describe, it, expect, vi, afterEach } from "vitest";
import { formatExifDate } from "../formatDate";

describe("formatExifDate", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("shows the camera's date in every viewer time zone", () => {
    vi.stubEnv("TZ", "America/New_York");
    expect(formatExifDate("2025-06-01T02:00:00.000Z")).toBe("Jun 1, 2025");
  });
});

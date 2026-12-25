import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import fs from "fs/promises";
import os from "os";
import path from "path";
import exifReader from "exif-reader";
import sharp from "sharp";
import {
  generateDerivatives,
  generateBlurPlaceholder,
} from "@/infrastructure/services/imageService";
import {
  THUMBNAIL_SIZES,
  WEBP_QUALITY,
  AVIF_QUALITY,
  WEBP_EFFORT,
  AVIF_EFFORT,
} from "@/lib/constants";

const fixturesDir = path.join(process.cwd(), "src/__tests__/fixtures");
const imageServicePath = path.join(
  process.cwd(),
  "src/infrastructure/services/imageService.ts",
);

// Temp directory for the runtime-generated 400px test image
let largeTmpDir: string;
let largeFixturePath: string;

// Temp directory for a full-width test image that crosses every derivative threshold
let fullTmpDir: string;
let fullFixturePath: string;

// Per-test output directory for derivative generation
let outputDir: string;

beforeAll(async () => {
  // Create a 400x300 JPEG image for derivative generation tests
  largeTmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "img-test-large-"));
  largeFixturePath = path.join(largeTmpDir, "test-400x300.jpg");
  await sharp({
    create: {
      width: 400,
      height: 300,
      channels: 3,
      background: { r: 128, g: 128, b: 128 },
    },
  })
    .jpeg({ quality: 80 })
    .toFile(largeFixturePath);

  fullTmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "img-test-full-"));
  fullFixturePath = path.join(fullTmpDir, "test-2400x16.jpg");
  await sharp({
    create: {
      width: 2400,
      height: 16,
      channels: 3,
      background: { r: 80, g: 120, b: 160 },
    },
  })
    .jpeg({ quality: 80 })
    .toFile(fullFixturePath);
});

afterAll(async () => {
  await fs.rm(largeTmpDir, { recursive: true, force: true });
  await fs.rm(fullTmpDir, { recursive: true, force: true });
});

beforeEach(async () => {
  outputDir = await fs.mkdtemp(path.join(os.tmpdir(), "img-test-out-"));
});

afterEach(async () => {
  await fs.rm(outputDir, { recursive: true, force: true });
});

describe("THUMBNAIL_SIZES", () => {
  it("exports the expected size array", () => {
    expect([...THUMBNAIL_SIZES]).toEqual([300, 600, 1200, 2400]);
  });
});

describe("generateDerivatives", () => {
  describe("with tiny fixture (8px wide)", () => {
    it("writes every size at the original width, without upscaling", async () => {
      const tinyPath = path.join(fixturesDir, "tiny-landscape.jpg");
      const result = await generateDerivatives(tinyPath, outputDir);
      expect(result).toHaveLength(8);
      for (const file of result) {
        expect((await sharp(file).metadata()).width).toBe(8);
      }
    });
  });

  describe("Sharp pipeline contract", () => {
    it("keeps orientation, color metadata, no-upscale, and codec quality options frozen", async () => {
      const source = await fs.readFile(imageServicePath, "utf8");

      expect(source).toContain(".rotate()");
      expect(source).toContain('.withIccProfile("srgb")');
      expect(source).not.toContain(".withMetadata(");
      expect(source).toContain("withoutEnlargement: true");
      expect(source).toContain('fit: "inside"');
      expect(WEBP_QUALITY).toBe(82);
      expect(AVIF_QUALITY).toBe(80);
      expect(WEBP_EFFORT).toBe(4);
      expect(AVIF_EFFORT).toBe(4);
    });
  });

  describe("with 400px-wide image", () => {
    it("generates valid WebP output at correct width", async () => {
      await generateDerivatives(largeFixturePath, outputDir);
      const webpMeta = await sharp(
        path.join(outputDir, "300w.webp"),
      ).metadata();
      expect(webpMeta.format).toBe("webp");
      expect(webpMeta.width).toBe(300);
    });

    it("generates valid AVIF output at correct width", async () => {
      await generateDerivatives(largeFixturePath, outputDir);
      const avifMeta = await sharp(
        path.join(outputDir, "300w.avif"),
      ).metadata();
      // Sharp reports AVIF as "heif"
      expect(avifMeta.format).toBe("heif");
      expect(avifMeta.width).toBe(300);
    });
  });

  it("keeps camera details and copyright, and drops GPS, serials and software", async () => {
    const input = path.join(outputDir, "gps.jpg");
    await sharp({
      create: { width: 40, height: 30, channels: 3, background: "red" },
    })
      .withExif({
        IFD0: {
          Make: "Canon",
          Model: "R5",
          Artist: "Ann",
          Copyright: "Ann 2024",
          Software: "Editor 1.0",
          Orientation: "6",
        },
        IFD2: {
          LensModel: "RF 50mm",
          FocalLength: "352/10",
          FNumber: "28/10",
          ExposureTime: "1/8000",
          ISOSpeedRatings: "400",
          DateTimeOriginal: "2024:05:01 10:11:12",
          WhiteBalance: "1",
          MeteringMode: "5",
          Flash: "16",
          BodySerialNumber: "SECRET-BODY",
          LensSerialNumber: "SECRET-LENS",
          CameraOwnerName: "SECRET-OWNER",
          UserComment: "SECRET-COMMENT",
        },
        IFD3: { GPSLatitudeRef: "N", GPSLatitude: "48/1 51/1 24/1" },
      })
      .jpeg()
      .toFile(input);
    const source = exifReader((await sharp(input).metadata()).exif!);
    expect(source.GPSInfo?.GPSLatitude).toBeDefined();
    expect(source.Photo?.BodySerialNumber).toBe("SECRET-BODY");

    for (const file of await generateDerivatives(input, outputDir)) {
      const metadata = await sharp(file).metadata();
      expect(metadata.xmp).toBeUndefined();
      expect(metadata.icc).toBeDefined();
      expect(metadata.exif!.includes("SECRET")).toBe(false);

      const exif = exifReader(metadata.exif!);
      expect(exif.GPSInfo).toBeUndefined();
      expect(exif.Image?.Software).toBeUndefined();
      expect(exif.Image).toMatchObject({
        Make: "Canon",
        Model: "R5",
        Artist: "Ann",
        Copyright: "Ann 2024",
        Orientation: 1,
      });
      expect(exif.Photo).toMatchObject({
        LensModel: "RF 50mm",
        FocalLength: 35.2,
        FNumber: 2.8,
        ExposureTime: 1 / 8000,
        ISOSpeedRatings: 400,
        DateTimeOriginal: new Date("2024-05-01T10:11:12Z"),
        WhiteBalance: 1,
        MeteringMode: 5,
        Flash: 16,
      });
    }
  });

  it("does not leak GPS when no allowed tag is present", async () => {
    const input = path.join(outputDir, "gps-only.jpg");
    await sharp({
      create: { width: 40, height: 30, channels: 3, background: "red" },
    })
      .withExif({
        IFD3: { GPSLatitudeRef: "N", GPSLatitude: "48/1 51/1 24/1" },
      })
      .jpeg()
      .toFile(input);

    for (const file of await generateDerivatives(input, outputDir)) {
      const { exif } = await sharp(file).metadata();
      expect(exif && exifReader(exif).GPSInfo).toBeUndefined();
    }
  });

  describe("with 2400px-wide image", () => {
    it("returns all 8 derivative paths in width and format order", async () => {
      const result = await generateDerivatives(fullFixturePath, outputDir);
      const filenames = result.map((resultPath) => path.basename(resultPath));

      expect(filenames).toEqual([
        "300w.webp",
        "300w.avif",
        "600w.webp",
        "600w.avif",
        "1200w.webp",
        "1200w.avif",
        "2400w.webp",
        "2400w.avif",
      ]);
    });

    it("writes valid derivatives at the exact frozen widths without upscaling", async () => {
      await generateDerivatives(fullFixturePath, outputDir);

      for (const width of THUMBNAIL_SIZES) {
        const webpMeta = await sharp(
          path.join(outputDir, `${width}w.webp`),
        ).metadata();
        const avifMeta = await sharp(
          path.join(outputDir, `${width}w.avif`),
        ).metadata();

        expect(webpMeta.format).toBe("webp");
        expect(webpMeta.width).toBe(width);
        expect(avifMeta.format).toBe("heif");
        expect(avifMeta.width).toBe(width);
      }
    });
  });
});

describe("generateBlurPlaceholder", () => {
  it("returns a valid base64 WebP data URL", async () => {
    const tinyPath = path.join(fixturesDir, "tiny-landscape.jpg");
    const result = await generateBlurPlaceholder(tinyPath);
    expect(result).toMatch(/^data:image\/webp;base64,/);
  });

  it("produces a result under 500 bytes", async () => {
    const tinyPath = path.join(fixturesDir, "tiny-landscape.jpg");
    const result = await generateBlurPlaceholder(tinyPath);
    expect(result.length).toBeLessThan(500);
  });

  it("encodes a 10px-wide WebP placeholder with quality 20", async () => {
    const result = await generateBlurPlaceholder(largeFixturePath);
    const base64Payload = result.replace("data:image/webp;base64,", "");
    const metadata = await sharp(
      Buffer.from(base64Payload, "base64"),
    ).metadata();
    const source = await fs.readFile(imageServicePath, "utf8");

    expect(metadata.format).toBe("webp");
    expect(metadata.width).toBe(10);
    expect(source).toContain(".webp({ quality: 20 })");
  });
});

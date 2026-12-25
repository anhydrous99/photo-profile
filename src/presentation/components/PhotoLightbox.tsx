"use client";

import { useState } from "react";
import Lightbox, { isImageSlide } from "yet-another-react-lightbox";
import Captions from "yet-another-react-lightbox/plugins/captions";
import Zoom from "yet-another-react-lightbox/plugins/zoom";
import Fullscreen from "yet-another-react-lightbox/plugins/fullscreen";
import "yet-another-react-lightbox/styles.css";
import "yet-another-react-lightbox/plugins/captions.css";
import type { RenderSlideProps, SlideImage } from "yet-another-react-lightbox";
import type { MediaType, PhotoData } from "@/domain/entities/Photo";
import { ExifPanel } from "./ExifPanel";
import { VideoPlayer } from "./VideoPlayer";
import { getClientImageUrl, getVideoManifestUrl } from "@/lib/imageLoader";
import { THUMBNAIL_SIZES } from "@/lib/constants";

/** Image slide augmented with video metadata for our custom renderer. */
type LightboxSlide = SlideImage & {
  mediaType: MediaType;
  videoSrc: string | null;
  poster: string;
};

interface PhotoLightboxProps {
  photos: PhotoData[];
  index: number;
  onClose: () => void;
  onIndexChange?: (index: number) => void;
}

function buildSrcSet(photoId: string, width: number, height: number) {
  const aspectRatio = height / width;
  return THUMBNAIL_SIZES.filter((w) => w <= width).map((w) => ({
    src: getClientImageUrl(photoId, `${w}w.webp`),
    width: w,
    height: Math.round(w * aspectRatio),
  }));
}

/**
 * Get the largest available derivative width that doesn't exceed the photo's actual width.
 * Falls back to the smallest derivative (300) if photo.width is null or very small.
 */
function getLargestAvailableWidth(photoWidth: number | null): number {
  if (!photoWidth) {
    return THUMBNAIL_SIZES[0];
  }
  const availableWidths = THUMBNAIL_SIZES.filter((w) => w <= photoWidth);
  return availableWidths.length > 0
    ? availableWidths[availableWidths.length - 1]
    : THUMBNAIL_SIZES[0];
}

export function PhotoLightbox({
  photos,
  index,
  onClose,
  onIndexChange,
}: PhotoLightboxProps) {
  const [exifOpen, setExifOpen] = useState(false);
  const [currentZoom, setCurrentZoom] = useState(1);

  // Current photo's EXIF data (updates automatically when index changes)
  const currentExif = photos[index]?.exifData ?? null;

  // Hide EXIF panel when zoomed in
  const effectiveExifVisible = exifOpen && currentZoom <= 1;

  // Custom slide renderer with image download protections
  const renderSlide = (props: RenderSlideProps) => {
    const slide = props.slide as LightboxSlide;

    // Video slides render an HLS player. If no manifest is available (e.g.
    // CloudFront not configured) we fall through to the poster image below.
    if (slide.mediaType === "video" && slide.videoSrc) {
      return (
        <VideoPlayer
          src={slide.videoSrc}
          poster={slide.poster}
          className="yarl__slide_image"
        />
      );
    }

    if (isImageSlide(props.slide)) {
      const slide = props.slide;
      const webpSrcSet = slide.srcSet
        ? slide.srcSet.map((s) => `${s.src} ${s.width}w`).join(", ")
        : undefined;
      const avifSrcSet = slide.srcSet
        ? slide.srcSet
            .map((s) => `${s.src.replace(/\.webp$/, ".avif")} ${s.width}w`)
            .join(", ")
        : undefined;

      return (
        // `contents` lets the img's max-height resolve against the slide, not <picture>
        <picture className="contents">
          {avifSrcSet && <source type="image/avif" srcSet={avifSrcSet} />}
          <img
            src={slide.src}
            alt={slide.alt || ""}
            srcSet={webpSrcSet}
            className="yarl__slide_image"
            onContextMenu={(e) => e.preventDefault()}
            onDragStart={(e) => e.preventDefault()}
            draggable={false}
            style={{
              userSelect: "none",
              WebkitUserSelect: "none",
              WebkitTouchCallout: "none",
            }}
          />
        </picture>
      );
    }
    return undefined;
  };

  // Transform photo data to YARL slide format
  // Use largest available derivative based on photo's actual width
  // Only include srcSet when dimensions are known (graceful fallback for legacy photos)
  const slides: LightboxSlide[] = photos.map((photo) => {
    const largestWidth = getLargestAvailableWidth(photo.width);
    const poster = getClientImageUrl(photo.id, `${largestWidth}w.webp`);
    return {
      src: poster,
      alt: photo.title || photo.originalFilename,
      ...(photo.width && photo.height
        ? {
            width: photo.width,
            height: photo.height,
            srcSet: buildSrcSet(photo.id, photo.width, photo.height),
          }
        : {}),
      title: photo.title || undefined,
      description: photo.description || undefined,
      mediaType: photo.mediaType,
      videoSrc:
        photo.mediaType === "video" ? getVideoManifestUrl(photo.id) : null,
      poster,
    };
  });

  return (
    <>
      <Lightbox
        open={true}
        close={onClose}
        index={index}
        slides={slides}
        render={{ slide: renderSlide }}
        plugins={[Zoom, Fullscreen, Captions]}
        // Solid black background (phase decision)
        styles={{
          container: { backgroundColor: "rgb(0, 0, 0)" },
        }}
        // Image display configuration
        carousel={{
          padding: "5%",
          spacing: "10%",
          imageFit: "contain",
          preload: 2,
        }}
        // Animation timing (includes zoom)
        animation={{
          fade: 200,
          swipe: 300,
          zoom: 300,
        }}
        // Controller behavior - pull-down close for mobile (LBOX-02)
        controller={{
          closeOnPullDown: true,
          closeOnPullUp: false,
          closeOnBackdropClick: false,
        }}
        // Zoom configuration (LBOX-03)
        zoom={{
          maxZoomPixelRatio: 1,
          doubleClickMaxStops: 2,
          scrollToZoom: false,
          pinchZoomV4: true,
        }}
        // Fullscreen configuration (LBOX-04)
        fullscreen={{
          auto: false,
        }}
        // Captions configuration
        captions={{
          descriptionTextAlign: "center",
          descriptionMaxLines: 5,
        }}
        // Toolbar with zoom, fullscreen, EXIF info toggle, and close button
        toolbar={{
          buttons: [
            "zoom",
            "fullscreen",
            <button
              key="exif-info"
              type="button"
              className="yarl__button"
              onClick={() => setExifOpen((prev) => !prev)}
              aria-label="Toggle photo information"
              style={{ filter: exifOpen ? "none" : "brightness(0.8)" }}
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                width={24}
                height={24}
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx={12} cy={12} r={10} />
                <line x1={12} y1={16} x2={12} y2={12} />
                <line x1={12} y1={8} x2={12.01} y2={8} />
              </svg>
            </button>,
            "close",
          ],
        }}
        // Lifecycle callbacks
        on={{
          view: ({ index: newIndex }) => {
            onIndexChange?.(newIndex);
            setCurrentZoom(1); // Reset zoom tracking on slide change
          },
          zoom: ({ zoom }) => setCurrentZoom(zoom),
        }}
      />
      <ExifPanel exifData={currentExif} visible={effectiveExifVisible} />
    </>
  );
}

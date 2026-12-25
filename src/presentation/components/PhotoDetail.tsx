"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Photo, Album } from "@/domain/entities";
import { StatusBadge } from "@/presentation/components/StatusBadge";
import { FadeImage } from "@/presentation/components/FadeImage";
import { VideoPlayer } from "@/presentation/components/VideoPlayer";
import { formatDateFull } from "@/lib/formatDate";
import { formatDuration } from "@/lib/formatDuration";
import { getClientImageUrl, getVideoManifestUrl } from "@/lib/imageLoader";

interface PhotoDetailProps {
  photo: Photo;
  albums: Album[];
  photoAlbumIds: string[];
}

/**
 * Photo detail display with editable description
 *
 * Features:
 * - Photo metadata display (filename, status, dates)
 * - Description textarea with auto-save on blur
 * - Delete button with confirmation
 */
export function PhotoDetail({ photo }: PhotoDetailProps) {
  const router = useRouter();
  const [description, setDescription] = useState(photo.description ?? "");
  const [savedDescription, setSavedDescription] = useState(
    photo.description ?? "",
  );
  const [saveStatus, setSaveStatus] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const [isDeleting, setIsDeleting] = useState(false);

  const handleDescriptionBlur = async () => {
    // Only save if value changed
    if (description === savedDescription) {
      return;
    }

    // Set before the response, so undoing the edit meanwhile is saved too
    setSavedDescription(description);
    setSaveStatus("saving");

    try {
      const response = await fetch(`/api/admin/photos/${photo.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description: description || null }),
      });

      if (!response.ok) {
        throw new Error("Failed to save");
      }

      setSaveStatus("saved");
      // Clear "Saved" indicator after 2 seconds
      setTimeout(() => setSaveStatus("idle"), 2000);
    } catch {
      // Unless a newer save has started meanwhile
      setSavedDescription((current) =>
        current === description ? savedDescription : current,
      );
      setSaveStatus("error");
      // Clear error after 3 seconds
      setTimeout(() => setSaveStatus("idle"), 3000);
    }
  };

  const handleDelete = async () => {
    // Browser confirmation dialog
    const confirmed = confirm(
      `Are you sure you want to delete "${photo.originalFilename}"? This action cannot be undone.`,
    );

    if (!confirmed) {
      return;
    }

    setIsDeleting(true);

    try {
      const response = await fetch(`/api/admin/photos/${photo.id}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        throw new Error("Failed to delete");
      }

      // Redirect to dashboard on success
      router.push("/admin");
    } catch {
      setIsDeleting(false);
      alert("Failed to delete photo. Please try again.");
    }
  };

  const videoManifestUrl =
    photo.mediaType === "video" ? getVideoManifestUrl(photo.id) : null;

  return (
    <div className="space-y-6">
      {/* Photo Preview */}
      <div className="relative flex h-64 items-center justify-center overflow-hidden rounded-lg bg-surface-secondary">
        {photo.status === "ready" ? (
          photo.mediaType === "video" && videoManifestUrl ? (
            <VideoPlayer
              src={videoManifestUrl}
              poster={getClientImageUrl(photo.id, "1200w.webp")}
            />
          ) : (
            <FadeImage
              photoId={photo.id}
              alt={photo.title || photo.originalFilename}
              blurDataUrl={photo.blurDataUrl}
              sizes="(max-width: 1024px) 100vw, 66vw"
              maxWidth={photo.width ?? undefined}
              objectFit="contain"
            />
          )
        ) : (
          <span className="text-text-tertiary">
            {photo.status === "processing" ? "Processing..." : "No preview"}
          </span>
        )}
      </div>

      {/* Photo Info */}
      <div className="space-y-4">
        <div>
          <h2 className="text-xl font-semibold text-text-primary">
            {photo.originalFilename}
          </h2>
          <div className="mt-1 flex items-center gap-3">
            <StatusBadge status={photo.status} />
            <span className="text-sm text-text-secondary">ID: {photo.id}</span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <span className="text-text-secondary">Created:</span>
            <span className="ml-2 text-text-primary">
              {formatDateFull(photo.createdAt)}
            </span>
          </div>
          <div>
            <span className="text-text-secondary">Updated:</span>
            <span className="ml-2 text-text-primary">
              {formatDateFull(photo.updatedAt)}
            </span>
          </div>
          <div>
            <span className="text-text-secondary">Type:</span>
            <span className="ml-2 capitalize text-text-primary">
              {photo.mediaType}
            </span>
          </div>
          {photo.mediaType === "video" && photo.durationMs != null && (
            <div>
              <span className="text-text-secondary">Duration:</span>
              <span className="ml-2 text-text-primary">
                {formatDuration(photo.durationMs)}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Description Field */}
      <div>
        <div className="mb-1 flex items-center justify-between">
          <label
            htmlFor="description"
            className="block text-sm font-medium text-text-primary"
          >
            Description
          </label>
          <SaveIndicator status={saveStatus} />
        </div>
        <textarea
          id="description"
          rows={4}
          className="w-full rounded-lg border border-border px-3 py-2 text-sm focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
          placeholder="Add a description for this photo..."
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          onBlur={handleDescriptionBlur}
        />
      </div>

      {/* Delete Button */}
      <div className="border-t border-border pt-6">
        <button
          onClick={handleDelete}
          disabled={isDeleting}
          className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isDeleting ? "Deleting..." : "Delete Photo"}
        </button>
      </div>
    </div>
  );
}

function SaveIndicator({
  status,
}: {
  status: "idle" | "saving" | "saved" | "error";
}) {
  if (status === "idle") return null;

  const styles = {
    saving: "text-text-secondary",
    saved: "text-status-success-text",
    error: "text-status-error-text",
  };

  const labels = {
    saving: "Saving...",
    saved: "Saved",
    error: "Error saving",
  };

  return (
    <span className={`text-xs font-medium ${styles[status]}`}>
      {labels[status]}
    </span>
  );
}

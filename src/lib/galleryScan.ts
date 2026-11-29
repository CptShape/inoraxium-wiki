import type { GalleryPost, GalleryTag } from "./gallery";
import { imageReviews } from "./galleryTagReview";

export interface GalleryScanRecord {
  imageUrl: string;
  tags: GalleryTag[];
  provider: "ollama" | "codex";
  analyzedAt: number;
}

export function pendingGalleryScans(images: GalleryPost[], processed: ReadonlySet<string>) {
  return images
    .filter(image => !imageReviews.has(image.id) && !processed.has(image.id))
    .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0) || a.id.localeCompare(b.id));
}

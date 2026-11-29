import type { GalleryTag } from "./gallery";
import audit from "./galleryTagReviewData.json";

interface ImageReview {
  id: string;
  add?: string[];
  remove?: string[];
  unavailable?: boolean;
}

export const imageReviews = new Map<string, ImageReview>(
  (audit.images as ImageReview[]).map(row => [row.id, row]),
);

export const suggestedCategories = new Map<string, GalleryTag["category"]>(
  Object.entries(audit.categories) as [string, GalleryTag["category"]][],
);

export interface SuggestionRename {
  name: string;
  previous: string[];
}

export type SuggestionNames = Record<string, SuggestionRename>;

export interface ReviewDecisions {
  dismissed: Record<string, string[]>;
  completed: string[];
  renamedTags: Record<string, string>;
}

export function readReviewDecisions(key: string): ReviewDecisions {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "{}");
    return {
      dismissed: Object.fromEntries(Object.entries(value?.dismissed ?? {}).filter(([, tags]) =>
        Array.isArray(tags) && tags.every(tag => typeof tag === "string"),
      )) as Record<string, string[]>,
      completed: Array.isArray(value?.completed) ? value.completed.filter((id: unknown) => typeof id === "string") : [],
      renamedTags: Object.fromEntries(Object.entries(value?.renamedTags ?? {}).filter(([, name]) =>
        typeof name === "string",
      )) as Record<string, string>,
    };
  } catch {
    return { dismissed: {}, completed: [], renamedTags: {} };
  }
}

export function readSuggestionNames(key: string): SuggestionNames {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) return {};
    return Object.fromEntries(Object.entries(stored).filter(([, value]) =>
      typeof value?.name === "string" && Array.isArray(value.previous) &&
      value.previous.every((name: unknown) => typeof name === "string"),
    ));
  } catch {
    return {};
  }
}

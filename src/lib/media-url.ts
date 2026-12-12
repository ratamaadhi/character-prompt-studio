/**
 * Thumbnail size in px (shorter side). It is part of the thumbnail URL, so changing it gives
 * every thumbnail a new URL and the browser never serves an old size from its cache.
 */
export const THUMBNAIL_SIDE = 480;

/** URL of the small WebP copy of an image upload. The plain upload URL stays the original. */
export function thumbnailUrl(url: string): string {
  return `${url}${url.includes("?") ? "&" : "?"}thumb=${THUMBNAIL_SIDE}`;
}

/** Maximum long side of the cached image preview. */
export const PREVIEW_SIDE = 1280;

export function previewUrl(url: string): string {
  return `${url}${url.includes("?") ? "&" : "?"}preview=${PREVIEW_SIDE}`;
}

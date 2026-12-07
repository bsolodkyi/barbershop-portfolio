export const maxPhotoBytes = 8 * 1024 * 1024;
export const galleryThumbnailWidths = [320, 640] as const;
export type GalleryThumbnailWidth = (typeof galleryThumbnailWidths)[number];

export function webpResponse(
  bytes: Uint8Array,
  { preview = false, maxAge = 0 } = {},
) {
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "image/webp",
      "X-Content-Type-Options": "nosniff",
      ...(preview && { "X-Robots-Tag": "noindex, nofollow" }),
      "Cache-Control": preview
        ? "private, no-store"
        : `public, max-age=${maxAge}, must-revalidate`,
    },
  });
}

export function galleryPhotoUrl(id: number, width?: GalleryThumbnailWidth) {
  return `/api/gallery/${id}${width ? `?w=${width}` : ""}`;
}

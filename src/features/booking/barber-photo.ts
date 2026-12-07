export const barberThumbnailWidths = [128, 256, 384] as const;
export type BarberThumbnailWidth = (typeof barberThumbnailWidths)[number];

export function barberPhotoUrl(
  barberId: number,
  updatedAt: Date,
  preview = false,
  width?: BarberThumbnailWidth,
) {
  const query = new URLSearchParams({ v: updatedAt.getTime().toString() });
  if (preview) query.set("preview", "1");
  if (width) query.set("w", String(width));
  return `/api/barbers/${barberId}/photo?${query}`;
}

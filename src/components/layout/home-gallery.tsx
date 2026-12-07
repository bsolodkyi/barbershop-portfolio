"use client";

import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import type { GalleryPhoto } from "../../features/public-site/gallery";
import { galleryPhotoUrl, galleryThumbnailWidths } from "../../lib/photos";
import { HorizontalRail } from "./horizontal-rail";
import { PublicPhoto } from "./public-photo";

const GalleryDialog = dynamic(
  () => import("./gallery-dialog").then((module) => module.GalleryDialog),
  { ssr: false },
);

export function HomeGallery({ photos }: { photos: GalleryPhoto[] }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [openingIndex, setOpeningIndex] = useState<number>();

  return (
    <>
      <HorizontalRail
        label="Стрічка фотографій"
        previousLabel="Попереднє фото"
        nextLabel="Наступне фото"
      >
        <ul className="gallery-photos" aria-label="Фото cabinet.74">
          {photos.map((photo, index) => {
            const original = galleryPhotoUrl(photo.id);
            const sources: { src: string; width: number }[] =
              galleryThumbnailWidths
                .filter((width) => width < photo.width)
                .map((width) => ({
                  src: galleryPhotoUrl(photo.id, width),
                  width,
                }));
            if (sources.length === 1)
              sources.push({ src: original, width: photo.width });
            return (
              <li key={photo.id}>
                <button
                  type="button"
                  className="gallery-thumbnail"
                  aria-label={
                    photo.description
                      ? `Збільшити фото: ${photo.description}`
                      : `Збільшити фото ${index + 1}`
                  }
                  onClick={(event) => {
                    trigger.current = event.currentTarget;
                    setOpeningIndex(index);
                  }}
                >
                  <PublicPhoto
                    src={sources[0]?.src ?? original}
                    sources={sources.length ? sources : undefined}
                    sizes="(max-width: 440px) calc(80vw - 32px), 320px"
                    width={photo.width}
                    height={photo.height}
                    alt=""
                  />
                </button>
              </li>
            );
          })}
        </ul>
      </HorizontalRail>
      {openingIndex !== undefined && (
        <GalleryDialog
          photos={photos}
          openingIndex={openingIndex}
          onClose={() => {
            setOpeningIndex(undefined);
            trigger.current?.focus({ preventScroll: true });
          }}
        />
      )}
    </>
  );
}

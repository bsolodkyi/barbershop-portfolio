"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import type { GalleryPhoto } from "../../features/public-site/gallery";
import { galleryPhotoUrl } from "../../lib/photos";
import { PublicPhoto } from "./public-photo";

export function GalleryDialog({
  photos,
  openingIndex,
  onClose,
}: {
  photos: GalleryPhoto[];
  openingIndex: number;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const slides = useRef<HTMLDivElement>(null);
  const slidesId = useId();
  const [activeIndex, setActiveIndex] = useState(openingIndex);

  useLayoutEffect(() => {
    const viewer = dialog.current;
    const rail = slides.current;
    if (!viewer || !rail || viewer.open) return;
    viewer.showModal();
    rail.scrollTo({
      left: openingIndex * rail.clientWidth,
      behavior: "instant",
    });
  }, [openingIndex]);

  function move(direction: -1 | 1) {
    const rail = slides.current;
    const nextIndex = activeIndex + direction;
    if (!rail || nextIndex < 0 || nextIndex >= photos.length) return;
    rail.scrollTo({
      left: nextIndex * rail.clientWidth,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }

  return (
    <dialog
      ref={dialog}
      className="gallery-dialog"
      aria-label="Перегляд фото"
      onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        move(event.key === "ArrowLeft" ? -1 : 1);
      }}
      onClose={onClose}
    >
      <div className="gallery-dialog__toolbar site-rail__controls">
        <button
          type="button"
          className="gallery-dialog__close"
          onClick={() => dialog.current?.close()}
          aria-label="Закрити фото"
        >
          ×
        </button>
        {photos.length > 1 && (
          <>
            <button
              type="button"
              aria-label="Попереднє фото"
              aria-controls={slidesId}
              aria-disabled={activeIndex === 0}
              onClick={() => move(-1)}
            >
              ‹
            </button>
            <button
              type="button"
              aria-label="Наступне фото"
              aria-controls={slidesId}
              aria-disabled={activeIndex === photos.length - 1}
              onClick={() => move(1)}
            >
              ›
            </button>
          </>
        )}
      </div>
      <p className="sr-only" role="status">
        Фото {activeIndex + 1} з {photos.length}
      </p>
      <div
        ref={slides}
        id={slidesId}
        className="gallery-dialog__slides"
        onScroll={(event) => {
          const { scrollLeft, clientWidth } = event.currentTarget;
          if (clientWidth === 0) return;
          setActiveIndex(
            Math.max(
              0,
              Math.min(photos.length - 1, Math.round(scrollLeft / clientWidth)),
            ),
          );
        }}
      >
        {photos.map((photo, index) => (
          <div
            key={photo.id}
            className="gallery-dialog__slide"
            aria-hidden={activeIndex !== index}
          >
            <PublicPhoto
              src={galleryPhotoUrl(photo.id)}
              width={photo.width}
              height={photo.height}
              manualRetry
              alt={photo.description || `Фото ${index + 1} галереї cabinet.74`}
            />
          </div>
        ))}
      </div>
    </dialog>
  );
}

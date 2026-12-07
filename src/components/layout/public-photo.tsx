"use client";

import { useEffect, useState } from "react";

export function PublicPhoto({
  src,
  alt,
  width,
  height,
  className,
  sources,
  sizes,
  manualRetry = false,
}: {
  alt: string;
  className?: string;
  sources?: { src: string; width: number }[];
  sizes?: string;
  src: string;
  width: number;
  height: number;
  manualRetry?: boolean;
}) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<"image" | "retrying" | "unavailable">(
    "image",
  );

  useEffect(() => {
    if (state !== "retrying") return;
    const timer = window.setTimeout(() => {
      setAttempt(1);
      setState("image");
    }, 600);
    return () => window.clearTimeout(timer);
  }, [state]);

  if (state !== "image") {
    return (
      <span className={`public-photo-status ${className ?? ""}`}>
        <span>
          {state === "retrying"
            ? "Завантажуємо фото…"
            : "Фото тимчасово недоступне"}
        </span>
        {manualRetry && state === "unavailable" && (
          <button
            type="button"
            className="site-text-link min-h-11"
            onClick={() => {
              setAttempt((current) => current + 1);
              setState("image");
            }}
          >
            Спробувати ще раз
          </button>
        )}
      </span>
    );
  }

  const withRetry = (url: string) =>
    attempt ? `${url}${url.includes("?") ? "&" : "?"}retry=${attempt}` : url;

  return (
    // eslint-disable-next-line @next/next/no-img-element -- The media routes supply the responsive WebP variants.
    <img
      src={withRetry(src)}
      srcSet={sources
        ?.map(({ src, width }) => `${withRetry(src)} ${width}w`)
        .join(", ")}
      sizes={sizes}
      loading="lazy"
      decoding="async"
      alt={alt}
      width={width}
      height={height}
      className={className}
      onError={() => setState(attempt ? "unavailable" : "retrying")}
    />
  );
}

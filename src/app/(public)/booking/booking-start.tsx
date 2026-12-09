"use client";

import { useEffect, useState } from "react";
import type { PublicBookingStart } from "../../../features/booking/booking-start-data";
import { BookingForm } from "./booking-form";

export function BookingStart() {
  const [result, setResult] = useState<PublicBookingStart | null>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const selection = new URLSearchParams(window.location.search);
    const query = new URLSearchParams();
    for (const key of ["serviceId", "barberId"]) {
      const values = selection.getAll(key);
      if (values.length === 1) query.set(key, values[0]);
    }

    async function load() {
      try {
        const response = await fetch(`/api/booking/start?${query}`, {
          credentials: "omit",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Booking setup unavailable");
        const catalog: PublicBookingStart | null = await response.json();
        if (!controller.signal.aborted) setResult(catalog);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }

    void load();
    return () => controller.abort();
  }, []);

  if (result) return <BookingForm {...result} />;
  if (failed) {
    return (
      <div role="alert" className="space-y-3">
        <p>Не вдалося завантажити форму запису.</p>
        <button
          className="site-button"
          onClick={() => window.location.reload()}
        >
          Спробувати ще раз
        </button>
      </div>
    );
  }
  if (result === null) return <p>Наразі онлайн-запис недоступний.</p>;
  return (
    <>
      <p role="status">Завантажуємо форму запису…</p>
      <noscript>Увімкніть JavaScript, щоб записатися онлайн.</noscript>
    </>
  );
}

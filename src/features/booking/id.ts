import { z } from "zod";

export const bookingId = z.preprocess(
  (value) =>
    typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value,
  z.int32().positive(),
);

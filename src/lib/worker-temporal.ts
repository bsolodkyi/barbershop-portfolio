import type { Temporal as TemporalApi } from "@js-temporal/polyfill";

// Release Worker builds resolve the polyfill import here. Wrangler enables the native API.
export const Temporal = (
  globalThis as typeof globalThis & { Temporal: typeof TemporalApi }
).Temporal;

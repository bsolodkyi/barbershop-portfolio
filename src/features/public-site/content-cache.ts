import { cache } from "react";
import { bookingQueryDatabase } from "../booking/database";

const readRevision = cache(async () => {
  const { revision } =
    await bookingQueryDatabase().publicContentRevision.findUniqueOrThrow({
      where: { id: 1 },
      select: { revision: true },
    });
  return revision;
});

export function cachePublicData<T>(read: () => Promise<T>) {
  let cached: { revision: bigint; value: T } | undefined;

  return cache(async () => {
    if (!process.env.DATABASE_URL) return read();

    const revision = await readRevision();
    if (cached?.revision === revision) return cached.value;

    const value = await read();
    // Workers can share completed data across requests, but not their database I/O.
    if (!cached || cached.revision <= revision) cached = { revision, value };
    return value;
  });
}

import { maxPhotoBytes } from "./photos";

class PhotoTooLarge extends Error {}
const maxInputPixels = 50_000_000;

async function readPhoto(request: Request) {
  if (Number(request.headers.get("content-length")) > maxPhotoBytes) {
    throw new PhotoTooLarge();
  }
  const reader = request.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return Buffer.concat(chunks, total);
      total += value.byteLength;
      if (total > maxPhotoBytes) {
        await reader.cancel();
        throw new PhotoTooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

function unsupported() {
  return Response.json(
    { error: "Вибери дійсне фото у форматі JPG, PNG або WebP." },
    { status: 415 },
  );
}

export async function decodePhoto(
  request: Request,
  { width, height }: { width: number; height: number },
) {
  if (request.headers.get("content-type") !== "application/octet-stream") {
    return unsupported();
  }
  try {
    const file = await readPhoto(request);
    const jpeg = file[0] === 0xff && file[1] === 0xd8 && file[2] === 0xff;
    const png = file
      .subarray(0, 8)
      .equals(Buffer.from("89504e470d0a1a0a", "hex"));
    const webp =
      file.toString("ascii", 0, 4) === "RIFF" &&
      file.toString("ascii", 8, 12) === "WEBP";
    if (!jpeg && !png && !webp) return unsupported();

    if (process.env.CABINET_CLOUDFLARE_WORKERS === "1") {
      const { getCloudflareContext } = await import("@opennextjs/cloudflare");
      const { IMAGES } = getCloudflareContext().env;
      if (!IMAGES) {
        return Response.json(
          { error: "Обробка фото тимчасово недоступна." },
          { status: 503 },
        );
      }
      const original = new Blob([new Uint8Array(file)]);
      const source = await IMAGES.info(original.stream());
      if (!(source.width * source.height <= maxInputPixels)) {
        return unsupported();
      }
      const output = await IMAGES.input(original.stream())
        .transform({ width, height, fit: "scale-down", anim: false })
        .output({ format: "image/webp", quality: 83 });
      const result = await output.response().blob();
      const dimensions = await IMAGES.info(result.stream());
      return {
        bytes: new Uint8Array(await result.arrayBuffer()),
        width: dimensions.width,
        height: dimensions.height,
      };
    }

    const { default: sharp } = await import("sharp");
    const image = sharp(file, {
      limitInputPixels: maxInputPixels,
      autoOrient: true,
    });
    const { format, pages } = await image.metadata();
    if (
      !format ||
      !["jpeg", "png", "webp"].includes(format) ||
      (pages ?? 1) > 1
    ) {
      return unsupported();
    }
    const { data, info } = await image
      .resize({ width, height, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 83 })
      .toBuffer({ resolveWithObject: true });
    return {
      bytes: new Uint8Array(data),
      width: info.width,
      height: info.height,
    };
  } catch (error) {
    if (error instanceof PhotoTooLarge) {
      return Response.json(
        { error: "Фото має важити не більше 8 МБ." },
        { status: 413 },
      );
    }
    return unsupported();
  }
}

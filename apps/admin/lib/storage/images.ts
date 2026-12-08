import sharp from "sharp";
import { AVATAR_MAX_SIDE, MAX_AVATAR_INPUT_BYTES } from "@c3/config";
import { ApiError } from "../event-page-repository";

/**
 * Procesado de imágenes subidas (spec 2026-12-07 §2, «Procesado»): formato real, orientación EXIF, recorte o reducción
 * y WebP sin metadatos.
 *
 * - El formato lo decide el contenido (sharp.metadata), nunca el MIME ni la extensión que envía el cliente.
 * - La salida no lleva metadatos: sharp no los copia si no se piden (withMetadata), así se borran EXIF y GPS.
 * - No amplía: una imagen menor que el lado máximo sale con su tamaño.
 */

const ACCEPTED_FORMATS: readonly string[] = ["jpeg", "png", "webp"];
/** Límite de píxeles de entrada (unos 4000 × 4000): evita agotar la memoria al decodificar. */
const MAX_INPUT_PIXELS = 16_000_000;
/** Peso máximo de la salida: 250 KiB. */
const MAX_OUTPUT_BYTES = 250 * 1024;
/** Calidades WebP en orden: se baja hasta cumplir el peso; si ni la última cumple, se acepta. */
const WEBP_QUALITIES = [80, 65, 50] as const;
const SHARP_INPUT = { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" } as const;
const NOT_READABLE = "No pudimos leer la imagen.";

export type ImageMode = "square" | "inside";

export type ProcessedImage = {
  buffer: Buffer;
  contentType: "image/webp";
  sizeBytes: number;
  width: number;
  height: number;
};

export async function processImage(
  input: Buffer,
  options: { mode: ImageMode; maxSide?: number },
): Promise<ProcessedImage> {
  if (input.length > MAX_AVATAR_INPUT_BYTES) {
    throw new ApiError(413, "La imagen pesa más de 3 MB.");
  }
  const maxSide = options.maxSide ?? AVATAR_MAX_SIDE;
  const meta = await readImage(() => sharp(input, SHARP_INPUT).metadata());
  if (!meta.format || !ACCEPTED_FORMATS.includes(meta.format)) {
    throw new ApiError(415, "Formato no admitido: usa JPG, PNG o WebP.");
  }
  if (!meta.width || !meta.height) {
    throw new ApiError(422, NOT_READABLE);
  }

  // rotate() aplica la orientación EXIF antes de recortar o reducir. El lado menor no cambia al girar la imagen, así que
  // el cuadrado se calcula con las medidas de la entrada.
  const side = Math.min(meta.width, meta.height, maxSide);
  const oriented = sharp(input, SHARP_INPUT).rotate();
  const pipeline =
    options.mode === "square"
      ? oriented.resize({ width: side, height: side, fit: "cover", position: "centre" })
      : oriented.resize({ width: maxSide, height: maxSide, fit: "inside", withoutEnlargement: true });

  const encoded = await readImage(() => encodeWithinBudget(pipeline));
  return {
    buffer: encoded.data,
    contentType: "image/webp",
    sizeBytes: encoded.data.length,
    width: encoded.info.width,
    height: encoded.info.height,
  };
}

async function encodeWithinBudget(pipeline: sharp.Sharp) {
  let encoded = await pipeline.clone().webp({ quality: WEBP_QUALITIES[0] }).toBuffer({ resolveWithObject: true });
  for (const quality of WEBP_QUALITIES.slice(1)) {
    if (encoded.data.length <= MAX_OUTPUT_BYTES) {
      break;
    }
    encoded = await pipeline.clone().webp({ quality }).toBuffer({ resolveWithObject: true });
  }
  return encoded;
}

/** Cualquier fallo de sharp al leer o procesar la entrada significa que no es una imagen que podamos usar. */
async function readImage<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch {
    throw new ApiError(422, NOT_READABLE);
  }
}

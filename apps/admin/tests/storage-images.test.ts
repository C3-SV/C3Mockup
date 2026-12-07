import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { MAX_AVATAR_INPUT_BYTES } from "@c3/config";
import { ApiError } from "@/lib/event-page-repository";
import { processImage } from "@/lib/storage/images";

/**
 * Procesado de imágenes de subida (spec 2026-12-07 §2, «Procesado»). Corre con sharp real y con imágenes generadas
 * en la propia prueba: ninguna imagen se guarda en el repositorio.
 */

const KIB = 1024;
const MAX_OUTPUT_BYTES = 250 * KIB;

/** Lo que el repo declara de Buffer (types/node es un stub mínimo); en ejecución es un Buffer completo de Node. */
type NodeBuffer = { indexOf(value: Uint8Array): number; writeUInt16LE(value: number, offset: number): number };

async function solid(width: number, height: number, format: "jpeg" | "png" | "webp" = "jpeg") {
  return sharp({ create: { width, height, channels: 3, background: { r: 200, g: 80, b: 40 } } })[format]().toBuffer();
}

/** Ruido gaussiano en JPEG: pesa mucho en WebP y fuerza el descenso de calidad. */
async function noisy(sigma: number, side = 1000) {
  return sharp({
    create: { width: side, height: side, channels: 3, background: { r: 0, g: 0, b: 0 }, noise: { type: "gaussian", mean: 128, sigma } },
  })
    .jpeg({ quality: 95 })
    .toBuffer();
}

/** Cambia el valor de Orientation (EXIF) de un JPEG con EXIF. sharp no admite escribir un valor distinto de 1. */
function withOrientation(jpeg: Buffer, value: number): Buffer {
  const node = jpeg as unknown as NodeBuffer;
  const at = node.indexOf(Uint8Array.from([0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00]));
  if (at < 0) throw new Error("La imagen de prueba no tiene la etiqueta Orientation.");
  node.writeUInt16LE(value, at + 8);
  return jpeg;
}

/** Espera un rechazo de la API y lo devuelve para comprobar estado y mensaje. */
async function rejectionOf(promise: Promise<unknown>): Promise<ApiError> {
  const error = await promise.then(
    () => {
      throw new Error("Se esperaba un rechazo y la promesa se resolvió.");
    },
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(ApiError);
  return error as ApiError;
}

describe("processImage · formatos de entrada", () => {
  it.each(["jpeg", "png", "webp"] as const)("acepta %s y devuelve WebP", async (format) => {
    const result = await processImage(await solid(300, 200, format), { mode: "inside" });

    expect(result.contentType).toBe("image/webp");
    expect(result.sizeBytes).toBe(result.buffer.length);
    expect(result.width).toBe(300);
    expect(result.height).toBe(200);
    expect((await sharp(result.buffer).metadata()).format).toBe("webp");
  });

  it("rechaza un archivo de texto aunque se llame .jpg (solo cuenta el contenido)", async () => {
    const error = await rejectionOf(processImage(Buffer.from("esto no es una imagen"), { mode: "square" }));

    expect(error.status).toBe(422);
    expect(error.message).toBe("No pudimos leer la imagen.");
  });

  it("rechaza GIF con 415", async () => {
    const gif = Buffer.from("R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==", "base64");

    expect((await rejectionOf(processImage(gif, { mode: "square" }))).status).toBe(415);
  });

  it("rechaza SVG con 415", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>');

    expect((await rejectionOf(processImage(svg, { mode: "square" }))).status).toBe(415);
  });

  it("rechaza una entrada mayor que el límite de bytes antes de decodificarla", async () => {
    const tooBig = Buffer.from(new Uint8Array(MAX_AVATAR_INPUT_BYTES + 1));

    expect((await rejectionOf(processImage(tooBig, { mode: "square" }))).status).toBe(413);
  });

  it("rechaza más de 16 millones de píxeles con 422", async () => {
    const huge = await sharp({ create: { width: 5000, height: 4000, channels: 3, background: { r: 1, g: 2, b: 3 } } })
      .png()
      .toBuffer();

    expect((await rejectionOf(processImage(huge, { mode: "square" }))).status).toBe(422);
  });
});

describe("processImage · metadatos y orientación", () => {
  it("aplica la orientación EXIF antes de medir (6 gira 90 grados)", async () => {
    const source = withOrientation(
      await sharp(await solid(400, 200)).withExifMerge({ IFD0: { Copyright: "privado" } }).toBuffer(),
      6,
    );

    const result = await processImage(source, { mode: "inside" });

    expect(result.width).toBe(200);
    expect(result.height).toBe(400);
  });

  it("elimina el EXIF (GPS, autor, orientación) de la salida", async () => {
    const source = await sharp(await solid(400, 200)).withExifMerge({ IFD0: { Copyright: "privado" } }).toBuffer();
    expect((await sharp(source).metadata()).exif).toBeDefined();

    const result = await processImage(source, { mode: "inside" });

    expect((await sharp(result.buffer).metadata()).exif).toBeUndefined();
  });
});

describe("processImage · tamaño", () => {
  it("el modo cuadrado recorta al centro y mide maxSide (1024 por defecto)", async () => {
    const result = await processImage(await solid(1500, 1200), { mode: "square" });

    expect(result.width).toBe(1024);
    expect(result.height).toBe(1024);
  });

  it("el recorte cuadrado toma la franja central, no el borde", async () => {
    // Tres franjas de 100 px: rojo, verde y azul. El cuadrado centrado de 100 px es la franja verde.
    const width = 300;
    const height = 100;
    const raw = new Uint8Array(width * height * 3);
    for (let x = 0; x < width; x++) {
      const band = x < 100 ? [255, 0, 0] : x < 200 ? [0, 255, 0] : [0, 0, 255];
      for (let y = 0; y < height; y++) {
        raw.set(band, (y * width + x) * 3);
      }
    }
    const png = await sharp(raw, { raw: { width, height, channels: 3 } }).png().toBuffer();

    const result = await processImage(png, { mode: "square" });
    const stats = await sharp(result.buffer).stats();

    expect(result.width).toBe(100);
    expect(stats.channels[0].mean).toBeLessThan(60);
    expect(stats.channels[1].mean).toBeGreaterThan(200);
  });

  it("el modo inside conserva la proporción y respeta maxSide", async () => {
    const result = await processImage(await solid(2000, 1000), { mode: "inside" });

    expect(result.width).toBe(1024);
    expect(result.height).toBe(512);
  });

  it("no amplía imágenes pequeñas", async () => {
    const square = await processImage(await solid(100, 80), { mode: "square" });
    const inside = await processImage(await solid(100, 80), { mode: "inside" });

    expect([square.width, square.height]).toEqual([80, 80]);
    expect([inside.width, inside.height]).toEqual([100, 80]);
  });

  it("baja la calidad WebP hasta quedar en 250 KiB o menos", async () => {
    // Con ruido sigma 30 a 1024 px, WebP pesa unos 377 KB a calidad 80 y unos 230 KB a 50: hace falta bajar.
    const result = await processImage(await noisy(30, 1200), { mode: "square" });

    expect(result.sizeBytes).toBeLessThanOrEqual(MAX_OUTPUT_BYTES);
  });

  it("si ni la calidad mínima llega a 250 KiB, acepta la última y no falla", async () => {
    const result = await processImage(await noisy(60), { mode: "square" });

    expect(result.contentType).toBe("image/webp");
    expect(result.sizeBytes).toBeGreaterThan(MAX_OUTPUT_BYTES);
  });
});

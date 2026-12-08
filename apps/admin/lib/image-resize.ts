import { AVATAR_MAX_SIDE } from "@c3/config";

/** Formatos que se aceptan como foto. El servidor vuelve a comprobar el formato real del archivo. */
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];
// shortcut: el original se decodifica en el navegador; por encima de 10 MB no se acepta. La foto que sube pesa mucho menos.
const MAX_ORIGINAL_BYTES = 10 * 1024 * 1024;
const QUALITY = 0.85;

/** Mensaje si el archivo elegido no sirve como foto, o null si puede prepararse. */
export function checkAvatarFile(file: { type: string; size: number }): string | null {
  if (!ACCEPTED_TYPES.includes(file.type)) {
    return "Usa una imagen JPEG, PNG o WebP.";
  }
  if (file.size > MAX_ORIGINAL_BYTES) {
    return "La imagen pesa más de 10 MB.";
  }
  return null;
}

/** Recorte cuadrado centrado. La imagen se reduce hasta AVATAR_MAX_SIDE, pero nunca se amplía. */
export function squareCrop(width: number, height: number) {
  const sourceSide = Math.min(width, height);
  return {
    sx: (width - sourceSide) / 2,
    sy: (height - sourceSide) / 2,
    sourceSide,
    outSide: Math.min(sourceSide, AVATAR_MAX_SIDE),
  };
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, QUALITY));
}

/**
 * Reduce la foto en el navegador: cuadrado centrado y codificado en WebP. Si el navegador no sabe escribir WebP, usa
 * JPEG; un canvas sin ese soporte devuelve PNG, que pesa demasiado para una foto.
 */
export async function resizeAvatar(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    const { sx, sy, sourceSide, outSide } = squareCrop(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = outSide;
    canvas.height = outSide;

    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("El navegador no puede preparar la imagen.");
    }
    context.drawImage(bitmap, sx, sy, sourceSide, sourceSide, 0, 0, outSide, outSide);

    const webp = await canvasToBlob(canvas, "image/webp");
    if (webp?.type === "image/webp") {
      return webp;
    }
    const jpeg = await canvasToBlob(canvas, "image/jpeg");
    if (!jpeg) {
      throw new Error("No pudimos preparar la imagen. Prueba con otra.");
    }
    return jpeg;
  } finally {
    bitmap.close();
  }
}

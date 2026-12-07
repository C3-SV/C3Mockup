import { MAX_AVATAR_INPUT_BYTES } from "@c3/config";
import { ApiError } from "../event-page-repository";

/**
 * Lectura del formulario multipart de una imagen (spec 2026-12-07 §2, «Subida»). Solo admite el campo `file`: ninguna
 * clave, ruta, bucket ni identidad llega por el cuerpo.
 */

/** Margen sobre la imagen para las cabeceras y los límites del formulario. */
const MULTIPART_MARGIN_BYTES = 1024 * 1024;

export async function readImageUpload(request: Request): Promise<Buffer> {
  // Se rechaza antes de leer el cuerpo cuando la cabecera ya dice que es demasiado grande.
  // Sin una longitud declarada válida no se puede acotar la lectura: formData() cargaría todo en memoria.
  const header = request.headers.get("content-length");
  if (header === null || !/^\d+$/.test(header.trim())) {
    throw new ApiError(411, "Falta la cabecera Content-Length.");
  }
  if (Number(header) > MAX_AVATAR_INPUT_BYTES + MULTIPART_MARGIN_BYTES) {
    throw new ApiError(413, "La imagen pesa más de 3 MB.");
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new ApiError(400, "Envía la imagen como multipart/form-data.");
  }
  for (const name of form.keys()) {
    if (name !== "file") {
      throw new ApiError(400, `Campo no permitido: ${name}.`);
    }
  }

  const files = form.getAll("file");
  const [file] = files;
  if (files.length !== 1 || !(file instanceof File)) {
    throw new ApiError(400, "Falta la imagen: envía un único campo file.");
  }
  if (file.size > MAX_AVATAR_INPUT_BYTES) {
    throw new ApiError(413, "La imagen pesa más de 3 MB.");
  }
  return Buffer.from(await file.arrayBuffer());
}

import { describe, expect, it } from "vitest";
import { checkAvatarFile, squareCrop } from "@/lib/image-resize";

describe("validación previa de la foto", () => {
  it("acepta JPEG, PNG y WebP", () => {
    for (const type of ["image/jpeg", "image/png", "image/webp"]) {
      expect(checkAvatarFile({ type, size: 1024 })).toBeNull();
    }
  });

  it("rechaza otros tipos con un mensaje en español", () => {
    expect(checkAvatarFile({ type: "image/gif", size: 1024 })).toBe("Usa una imagen JPEG, PNG o WebP.");
  });

  it("rechaza originales de más de 10 MB antes de decodificarlos", () => {
    expect(checkAvatarFile({ type: "image/jpeg", size: 10 * 1024 * 1024 })).toBeNull();
    expect(checkAvatarFile({ type: "image/jpeg", size: 10 * 1024 * 1024 + 1 })).toBe("La imagen pesa más de 10 MB.");
  });
});

describe("recorte cuadrado centrado", () => {
  it("una imagen horizontal recorta el centro y reduce a 1024", () => {
    expect(squareCrop(3000, 2000)).toEqual({ sx: 500, sy: 0, sourceSide: 2000, outSide: 1024 });
  });

  it("una imagen vertical pequeña recorta en vertical y no amplía", () => {
    expect(squareCrop(500, 800)).toEqual({ sx: 0, sy: 150, sourceSide: 500, outSide: 500 });
  });
});

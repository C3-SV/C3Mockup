// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resizeAvatar } from "@/lib/image-resize";

/** Codificación en el navegador: WebP cuando el canvas lo soporta; si no, JPEG (nunca PNG para una foto). */
describe("resizeAvatar", () => {
  const drawImage = vi.fn();
  let encodedTypes: string[];

  beforeEach(() => {
    encodedTypes = [];
    vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 2000, height: 1000, close: vi.fn() })));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    drawImage.mockClear();
  });

  function stubEncoder(supportsWebp: boolean) {
    HTMLCanvasElement.prototype.toBlob = function (callback: BlobCallback, type?: string) {
      encodedTypes.push(type ?? "");
      const outType = type === "image/webp" && !supportsWebp ? "image/png" : type ?? "image/png";
      callback(new Blob(["imagen"], { type: outType }));
    };
  }

  it("recorta a cuadrado de 1000 px y codifica en WebP", async () => {
    stubEncoder(true);
    const result = await resizeAvatar(new Blob(["original"], { type: "image/jpeg" }));

    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 500, 0, 1000, 1000, 0, 0, 1000, 1000);
    expect(encodedTypes).toEqual(["image/webp"]);
    expect(result.type).toBe("image/webp");
  });

  it("si el navegador no codifica WebP, cae a JPEG en lugar de PNG", async () => {
    stubEncoder(false);
    const result = await resizeAvatar(new Blob(["original"], { type: "image/jpeg" }));

    expect(encodedTypes).toEqual(["image/webp", "image/jpeg"]);
    expect(result.type).toBe("image/jpeg");
  });
});

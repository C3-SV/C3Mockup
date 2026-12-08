import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_DIRECTORY_FOOTER } from "@c3/config";

/**
 * Pie del directorio para la web (spec 2026-12-07 §2 «Footer»): lee siteSettings/directoryFooter y, si no hay nada
 * válido o Firestore falla, usa los predeterminados. El pie no es crítico: nunca lanza.
 */

const store = vi.hoisted(() => ({ docs: new Map<string, Record<string, unknown>>(), fail: false }));

vi.mock("@/lib/events", () => ({
  getAdminFirestore: () => ({
    collection: (path: string) => ({
      doc: (id: string) => ({
        get: async () => {
          if (store.fail) {
            throw new Error("Firestore no responde.");
          }
          const data = store.docs.get(`${path}/${id}`);
          return { exists: data !== undefined, data: () => data };
        },
      }),
    }),
  }),
}));

import { getDirectoryFooter } from "@/lib/directory-footer-settings";

const BASE = "https://pub.example.dev";
const setFooter = (data: Record<string, unknown>) => store.docs.set("siteSettings/directoryFooter", data);

beforeEach(() => {
  store.docs.clear();
  store.fail = false;
  process.env.R2_PUBLIC_BASE_URL = BASE;
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  delete process.env.R2_PUBLIC_BASE_URL;
  vi.restoreAllMocks();
});

const DEFAULTS = {
  text: DEFAULT_DIRECTORY_FOOTER.text,
  ctaLabel: DEFAULT_DIRECTORY_FOOTER.ctaLabel,
  ctaUrl: DEFAULT_DIRECTORY_FOOTER.ctaUrl,
  imageUrl: null,
};

describe("getDirectoryFooter", () => {
  it("sin documento usa los predeterminados y ninguna imagen", async () => {
    expect(await getDirectoryFooter()).toEqual(DEFAULTS);
  });

  it("con un documento válido devuelve su texto y su botón", async () => {
    setFooter({
      text: "Hola desde el pie.",
      ctaLabel: "Ver eventos",
      ctaUrl: "https://eventos.c3.com.sv/",
      image: null,
      updatedBy: "chris@c3.com.sv",
    });

    expect(await getDirectoryFooter()).toEqual({
      text: "Hola desde el pie.",
      ctaLabel: "Ver eventos",
      ctaUrl: "https://eventos.c3.com.sv/",
      imageUrl: null,
    });
  });

  it("un botón que no apunta a c3.com.sv no se muestra: el texto y el botón son los predeterminados", async () => {
    setFooter({ text: "Texto guardado", ctaLabel: "Compra aquí", ctaUrl: "https://evil.example", image: null });

    const footer = await getDirectoryFooter();

    expect(footer.text).toBe(DEFAULT_DIRECTORY_FOOTER.text);
    expect(footer.ctaLabel).toBe(DEFAULT_DIRECTORY_FOOTER.ctaLabel);
    expect(footer.ctaUrl).toBe(DEFAULT_DIRECTORY_FOOTER.ctaUrl);
    expect(console.warn).toHaveBeenCalled();
  });

  it("si Firestore falla, devuelve los predeterminados sin lanzar y lo registra", async () => {
    store.fail = true;

    await expect(getDirectoryFooter()).resolves.toEqual(DEFAULTS);
    expect(console.error).toHaveBeenCalled();
  });

  it("resuelve la imagen del pie con R2_PUBLIC_BASE_URL", async () => {
    setFooter({ ...validFooter(), image: { key: "brand/directory/abc.webp", contentType: "image/webp", sizeBytes: 9 } });

    expect((await getDirectoryFooter()).imageUrl).toBe(`${BASE}/brand/directory/abc.webp`);
  });

  it("sin base pública no hay URL de imagen, aunque el documento tenga la clave", async () => {
    delete process.env.R2_PUBLIC_BASE_URL;
    setFooter({ ...validFooter(), image: { key: "brand/directory/abc.webp", contentType: "image/webp", sizeBytes: 9 } });

    expect((await getDirectoryFooter()).imageUrl).toBeNull();
  });

  it.each([["pub.example.dev"], ["http://pub.example.dev"]])("con base no https (%j) no hay URL de imagen", async (base) => {
    process.env.R2_PUBLIC_BASE_URL = base;
    setFooter({ ...validFooter(), image: { key: "brand/directory/abc.webp", contentType: "image/webp", sizeBytes: 9 } });

    expect((await getDirectoryFooter()).imageUrl).toBeNull();
  });

  it("solo expone el contrato del pie: nada de claves, auditoría ni la imagen interna", async () => {
    setFooter({ ...validFooter(), image: { key: "brand/directory/abc.webp", contentType: "image/webp", sizeBytes: 9 }, updatedBy: "x@c3.com.sv" });

    const footer = await getDirectoryFooter();

    expect(Object.keys(footer).sort()).toEqual(["ctaLabel", "ctaUrl", "imageUrl", "text"]);
  });
});

function validFooter() {
  return { text: "Pie guardado.", ctaLabel: "Conoce C3", ctaUrl: "https://c3.com.sv" };
}

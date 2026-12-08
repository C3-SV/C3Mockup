import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_DIRECTORY_FOOTER } from "@c3/config";
import { ApiError } from "@/lib/event-page-repository";
import { getFooter, removeFooterImage, setFooterImage, updateFooter } from "@/lib/footer-settings";
import { FakeFirestore } from "./helpers/fake-firestore";
import { FakeMediaStore } from "./helpers/fake-media-store";

/**
 * Pie del directorio (spec 2026-12-07 §2 «Footer» y §3): documento único siteSettings/directoryFooter. El Firestore y
 * el bucket son simulados; el procesado de la imagen es real (sharp).
 */

const ACTOR = "chris@c3.com.sv";
const BUDGET = 2 * 1024 ** 3;
const CACHE = "public, max-age=31536000, immutable";
const KEY = /^brand\/directory\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/;

/** normalizeHttpsUrl devuelve la forma del navegador: la raíz lleva barra final. */
const NORMALIZED_ROOT = "https://c3.com.sv/";

const valid = (over: Record<string, unknown> = {}) => ({
  text: "Conectamos talento, tecnología y oportunidades.",
  ctaLabel: "Conoce C3",
  ctaUrl: "https://c3.com.sv",
  ...over,
});

async function png(width = 900, height = 300): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: 30, g: 40, b: 120 } } })
    .png()
    .toBuffer();
}

const stored = (db: FakeFirestore) => db.read("siteSettings", "directoryFooter");
const stats = (db: FakeFirestore) => db.read("storageStats", "c3-media");

let media: FakeMediaStore;
let logged: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  media = new FakeMediaStore();
  delete process.env.R2_BUDGET_BYTES;
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  logged.mockRestore();
});

describe("getFooter", () => {
  it("sin documento devuelve los predeterminados de @c3/config y ninguna imagen", async () => {
    expect(await getFooter(new FakeFirestore())).toEqual({ ...DEFAULT_DIRECTORY_FOOTER });
  });

  it("con documento devuelve lo guardado, sin las claves de auditoría", async () => {
    const db = new FakeFirestore();
    db.put("siteSettings", "directoryFooter", { ...valid({ text: "Otro texto" }), image: null, updatedBy: ACTOR });

    expect(await getFooter(db)).toEqual({
      text: "Otro texto",
      ctaLabel: "Conoce C3",
      ctaUrl: "https://c3.com.sv",
      image: null,
    });
  });
});

describe("updateFooter", () => {
  it("guarda texto y botón con autoría y conserva la imagen guardada", async () => {
    const db = new FakeFirestore();
    const image = { key: "brand/directory/a.webp", contentType: "image/webp", sizeBytes: 10 };
    db.put("siteSettings", "directoryFooter", { image });

    const footer = await updateFooter(db, ACTOR, valid({ text: "Hola", ctaLabel: "Ver C3" }));

    expect(footer).toEqual({ text: "Hola", ctaLabel: "Ver C3", ctaUrl: NORMALIZED_ROOT, image });
    expect(stored(db)).toMatchObject({ text: "Hola", updatedBy: ACTOR, image });
    expect(stored(db)?.updatedAt).toEqual(expect.any(String));
  });

  it("un enlace fuera de c3.com.sv, con otro puerto o sin https es 400 y no escribe", async () => {
    const db = new FakeFirestore();
    for (const ctaUrl of [
      "https://evil.example",
      "http://c3.com.sv",
      "https://c3.com.sv.evil.example",
      "https://c3.com.sv:8443",
    ]) {
      await expect(updateFooter(db, ACTOR, valid({ ctaUrl }))).rejects.toMatchObject({ status: 400 });
    }
    expect(db.commits).toHaveLength(0);
  });

  it("un texto o un botón vacíos son 400 y no escriben", async () => {
    const db = new FakeFirestore();
    await expect(updateFooter(db, ACTOR, valid({ text: "  " }))).rejects.toMatchObject({ status: 400 });
    await expect(updateFooter(db, ACTOR, valid({ ctaLabel: "" }))).rejects.toMatchObject({ status: 400 });
    expect(db.commits).toHaveLength(0);
  });

  it("el campo image de la petición se ignora: solo las rutas de imagen cambian la foto", async () => {
    const db = new FakeFirestore();

    const footer = await updateFooter(db, ACTOR, valid({ image: { key: "members/x/avatar-1.webp" } }));

    expect(footer.image).toBeNull();
    expect(stored(db)).not.toHaveProperty("image");
  });
});

describe("setFooterImage", () => {
  it("sube la imagen con clave del servidor, cabeceras, avatar del pie y contadores del presupuesto", async () => {
    const db = new FakeFirestore();

    const footer = await setFooterImage(db, media, ACTOR, await png());

    const [key] = [...media.objects.keys()];
    const object = media.objects.get(key);
    expect(key).toMatch(KEY);
    expect(object).toMatchObject({ contentType: "image/webp", cacheControl: CACHE });
    expect(footer.image).toEqual({ key, contentType: "image/webp", sizeBytes: object?.body.length });
    expect(stored(db)).toMatchObject({ image: { key }, updatedBy: ACTOR });
    expect(stats(db)).toMatchObject({ bytes: object?.body.length, objects: 1 });
  });

  it("reemplazar borra la imagen anterior solo después de confirmar, y solo si es del pie", async () => {
    const db = new FakeFirestore();
    await setFooterImage(db, media, ACTOR, await png());
    const [first] = [...media.objects.keys()];

    await setFooterImage(db, media, ACTOR, await png(400, 200));

    expect(media.deleted).toEqual([first]);
    expect(media.objects.size).toBe(1);
    expect(stats(db)).toMatchObject({ objects: 1 });
  });

  it("una imagen anterior con otra clave (de otra carpeta) no se borra nunca", async () => {
    const db = new FakeFirestore();
    const foreign = "members/ana-perez/avatar-00000000-0000-0000-0000-000000000000.webp";
    db.put("siteSettings", "directoryFooter", {
      image: { key: foreign, contentType: "image/webp", sizeBytes: 5 },
    });
    media.objects.set(foreign, { body: Buffer.from("x"), contentType: "image/webp", cacheControl: CACHE });

    await setFooterImage(db, media, ACTOR, await png());

    expect(media.deleted).toEqual([]);
    expect(media.objects.has(foreign)).toBe(true);
  });

  it("si la transacción falla de forma ambigua, el pie no cambia y el objeto queda huérfano (no se borra)", async () => {
    const db = new FakeFirestore();
    db.beforeCommit = () => {
      throw new Error("Firestore no responde.");
    };

    await expect(setFooterImage(db, media, ACTOR, await png())).rejects.toThrow("Firestore no responde.");

    expect(media.objects.size).toBe(1);
    expect(stored(db)).toBeUndefined();
  });

  it("presupuesto bloqueado (95 % o más): rechaza la subida con 507 y no llega a R2", async () => {
    const db = new FakeFirestore();
    db.put("storageStats", "c3-media", { bytes: Math.ceil(BUDGET * 0.96), objects: 3 });

    await expect(setFooterImage(db, media, ACTOR, await png())).rejects.toMatchObject({ status: 507 });

    expect(media.objects.size).toBe(0);
  });

  it("un archivo que no es una imagen es 422 y no sube nada", async () => {
    const db = new FakeFirestore();

    await expect(setFooterImage(db, media, ACTOR, Buffer.from("no es una imagen"))).rejects.toMatchObject({
      status: 422,
    });

    expect(media.objects.size).toBe(0);
  });
});

describe("removeFooterImage", () => {
  it("retira la imagen, resta el presupuesto y borra el objeto del pie", async () => {
    const db = new FakeFirestore();
    await setFooterImage(db, media, ACTOR, await png());
    const [key] = [...media.objects.keys()];

    const footer = await removeFooterImage(db, media, ACTOR);

    expect(footer.image).toBeNull();
    expect(media.deleted).toEqual([key]);
    expect(stats(db)).toMatchObject({ bytes: 0, objects: 0 });
    expect(stored(db)).toMatchObject({ image: null, updatedBy: ACTOR });
  });

  it("sin imagen no escribe nada", async () => {
    const db = new FakeFirestore();
    const commits = db.commits.length;

    await removeFooterImage(db, media, ACTOR);

    expect(db.commits).toHaveLength(commits);
  });

  it("nunca borra una clave que no es del pie, aunque figure como imagen", async () => {
    const db = new FakeFirestore();
    const foreign = "members/ana-perez/avatar-00000000-0000-0000-0000-000000000000.webp";
    db.put("siteSettings", "directoryFooter", {
      image: { key: foreign, contentType: "image/webp", sizeBytes: 5 },
    });
    media.objects.set(foreign, { body: Buffer.from("x"), contentType: "image/webp", cacheControl: CACHE });

    const footer = await removeFooterImage(db, media, ACTOR);

    expect(footer.image).toBeNull();
    expect(media.deleted).toEqual([]);
    expect(media.objects.has(foreign)).toBe(true);
  });
});

describe("setFooterImage ante un fallo de la transacción", () => {
  const failing = (db: FakeFirestore, error: Error) =>
    Object.assign(Object.create(db), { runTransaction: async () => { throw error; } }) as FakeFirestore;

  it("un error genérico (commit ambiguo) NO borra el objeto nuevo y registra su clave", async () => {
    const db = new FakeFirestore();

    await expect(setFooterImage(failing(db, new Error("respuesta perdida")), media, ACTOR, await png())).rejects.toThrow(
      "respuesta perdida",
    );

    expect(media.deleted).toEqual([]);
    expect(media.objects.size).toBe(1);
    expect(logged).toHaveBeenCalledWith(expect.stringContaining("huérfano"), [...media.objects.keys()][0], expect.any(Error));
  });

  it("un ApiError definitivo sí borra el objeto nuevo", async () => {
    const db = new FakeFirestore();

    await expect(setFooterImage(failing(db, new ApiError(507, "lleno")), media, ACTOR, await png())).rejects.toMatchObject({
      status: 507,
    });

    expect(media.objects.size).toBe(0);
    expect(media.deleted).toHaveLength(1);
  });
});

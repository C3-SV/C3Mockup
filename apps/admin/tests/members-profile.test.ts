import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/event-page-repository";
import { createMember, getOwnMemberProfile, updateMember, updateOwnNetworkingPreferences } from "@/lib/members-repository";
import { removeAvatar, updateOwnCard, uploadAvatar } from "@/lib/members-profile";
import { type Data, FakeFirestore } from "./helpers/fake-firestore";
import { FakeMediaStore } from "./helpers/fake-media-store";

/**
 * Tarjeta propia, foto de perfil y bucket (spec 2026-12-07 §2, §3 y §5). El Firestore y el bucket son simulados; el
 * procesado de la imagen es real (sharp). Cada escritura de Firestore va en una sola confirmación.
 */

const ACTOR = "chris@c3.com.sv";
const ANA = "ana@c3.com.sv";
const LUIS = "luis@c3.com.sv";
const GIB = 1024 ** 3;
const CACHE = "public, max-age=31536000, immutable";
const KEY_SHAPE = (memberId: string) =>
  new RegExp(`^members/${memberId}/avatar-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.webp$`);

const payload = (over: Record<string, unknown> = {}) => ({
  fullName: "Ana Pérez",
  email: ANA,
  position: "Ingeniera de software",
  department: "Compite",
  membershipStatus: "active",
  headline: "",
  bio: "",
  avatarUrl: null,
  links: [],
  accent: "compite",
  ...over,
});

async function jpeg(width = 800, height = 600): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: 200, g: 80, b: 40 } } })
    .jpeg()
    .toBuffer();
}

/** Tarjeta guardada: el avatar tiene la forma de CardAvatar; el resto de campos se comprueba por nombre. */
type CardRecord = Data & { avatar?: { key: string; sizeBytes: number } | null };
const card = (db: FakeFirestore, slug = "ana-perez") => db.read("memberCards", slug) as CardRecord;
const stats = (db: FakeFirestore) => db.read("storageStats", "c3-media");

describe("networking preferences", () => {
  it("legacy members default to off; enabling messages enables notifications once", async () => {
    const db = new FakeFirestore();
    const ana = await createMember(db, ACTOR, payload());
    const member = db.read("members", ana.id)!;
    delete member.networking;
    db.put("members", ana.id, member);

    expect((await getOwnMemberProfile(db, ana.id))?.member.networking).toEqual({
      messagesEnabled: false,
      emailNotificationsEnabled: false,
    });
    await updateOwnNetworkingPreferences(db, ana.id, { messagesEnabled: true });
    expect((await getOwnMemberProfile(db, ana.id))?.member.networking).toEqual({
      messagesEnabled: true,
      emailNotificationsEnabled: true,
    });
    await updateOwnNetworkingPreferences(db, ana.id, { emailNotificationsEnabled: false });
    expect((await getOwnMemberProfile(db, ana.id))?.member.networking.emailNotificationsEnabled).toBe(false);
  });

  it("rejects unknown fields, non-booleans and inactive membership without writing", async () => {
    const db = new FakeFirestore();
    const ana = await createMember(db, ACTOR, payload());
    await expect(updateOwnNetworkingPreferences(db, ana.id, { email: "private@example.com" })).rejects.toMatchObject({ status: 400 });
    await expect(updateOwnNetworkingPreferences(db, ana.id, { messagesEnabled: "true" })).rejects.toMatchObject({ status: 400 });
    await updateMember(db, ana.id, ACTOR, { membershipStatus: "inactive" });
    const commits = db.commits.length;
    await expect(updateOwnNetworkingPreferences(db, ana.id, { messagesEnabled: true })).rejects.toMatchObject({ status: 403 });
    expect(db.commits).toHaveLength(commits);
  });
});

/** Registro de errores: un fallo al borrar un objeto huérfano se anota aquí y no detiene la petición. */
let logged: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  logged.mockRestore();
});

describe("updateOwnCard", () => {
  it("cambia solo los campos enviados y no toca publicación, cargo, área ni slug", async () => {
    const db = new FakeFirestore();
    const ana = await createMember(db, ACTOR, payload());
    await updateMember(db, ana.id, ACTOR, { published: true });
    const commits = db.commits.length;

    await updateOwnCard(db, ana.id, { headline: "Construyo herramientas para la comunidad" });

    expect(db.commits).toHaveLength(commits + 1);
    expect(db.commits[commits].writes.map((write) => write.path)).toEqual(["memberCards/ana-perez"]);
    expect(card(db)).toMatchObject({
      headline: "Construyo herramientas para la comunidad",
      published: true,
      position: "Ingeniera de software",
      department: "Compite",
      slug: "ana-perez",
    });
  });

  it("un cambio administrativo intercalado no se pierde: el PATCH parcial no reescribe la tarjeta entera", async () => {
    const db = new FakeFirestore();
    const ana = await createMember(db, ACTOR, payload());
    let intercepted = false;
    db.beforeCommit = async ({ attempt }) => {
      if (attempt !== 1 || intercepted) return;
      intercepted = true;
      // El admin cambia el cargo mientras el dueño edita la biografía.
      await updateMember(db, ana.id, ACTOR, { position: "Líder técnica" });
    };

    await updateOwnCard(db, ana.id, { bio: "Me gusta enseñar." });

    expect(card(db)).toMatchObject({ bio: "Me gusta enseñar.", position: "Líder técnica" });
  });

  it("una membresía inactiva o un usuario sin ficha son un 403 sin escribir", async () => {
    const db = new FakeFirestore();
    const inactive = await createMember(db, ACTOR, payload({ membershipStatus: "inactive" }));
    const commits = db.commits.length;

    await expect(updateOwnCard(db, inactive.id, { headline: "Hola" })).rejects.toMatchObject({ status: 403 });
    await expect(updateOwnCard(db, null, { headline: "Hola" })).rejects.toMatchObject({ status: 403 });
    expect(db.commits).toHaveLength(commits);
  });

  it.each([
    ["published", { published: true }],
    ["position", { position: "Directora" }],
    ["slug", { slug: "otro" }],
    ["memberId", { memberId: "m-1" }],
    ["role", { role: "admin" }],
    ["avatarUrl", { avatarUrl: "https://ejemplo.dev/foto.jpg" }],
    ["avatar", { avatar: { key: "members/x/avatar-1.webp" } }],
  ])("el campo %s no es editable por el dueño: 400 sin escribir", async (_name, input) => {
    const db = new FakeFirestore();
    const ana = await createMember(db, ACTOR, payload());
    const commits = db.commits.length;

    await expect(updateOwnCard(db, ana.id, input)).rejects.toMatchObject({ status: 400 });
    expect(db.commits).toHaveLength(commits);
  });

  it("un enlace peligroso, un nombre vacío o un acento desconocido son un 400 sin escribir", async () => {
    const db = new FakeFirestore();
    const ana = await createMember(db, ACTOR, payload());
    const commits = db.commits.length;

    for (const input of [
      { links: [{ id: "w", type: "website", label: "Web", url: "javascript:alert(1)", visible: true }] },
      { displayName: "   " },
      { accent: "morado" },
    ]) {
      await expect(updateOwnCard(db, ana.id, input)).rejects.toMatchObject({ status: 400 });
    }
    expect(db.commits).toHaveLength(commits);
  });

  it("cambiar el acento reemplaza la apariencia y elimina el theme heredado de Fase 1", async () => {
    const db = new FakeFirestore();
    const ana = await createMember(db, ACTOR, payload());
    db.put("memberCards", "ana-perez", { ...card(db), appearance: { theme: "light", accent: "compite" } });

    const profile = await updateOwnCard(db, ana.id, { accent: "conecta" });

    expect(card(db).appearance).toEqual({ accent: "conecta" });
    expect(profile.card.appearance).toEqual({ accent: "conecta" });
  });

  it("solo cambia la tarjeta del llamante: la de otro miembro queda igual", async () => {
    const db = new FakeFirestore();
    const ana = await createMember(db, ACTOR, payload());
    await createMember(db, ACTOR, payload({ fullName: "Luis Mena", email: LUIS, slug: "luis-mena" }));
    const luisBefore = db.read("memberCards", "luis-mena");

    await updateOwnCard(db, ana.id, { bio: "Solo Ana" });

    expect(db.read("memberCards", "luis-mena")).toEqual(luisBefore);
  });
});

describe("uploadAvatar", () => {
  it("subida correcta: guarda la clave generada por el servidor, cabeceras, avatar y contadores", async () => {
    const db = new FakeFirestore();
    const store = new FakeMediaStore();
    const ana = await createMember(db, ACTOR, payload());

    const avatar = await uploadAvatar(db, store, { memberId: ana.id, buffer: await jpeg() });

    expect(avatar.key).toMatch(KEY_SHAPE(ana.id));
    expect(avatar).toEqual({ key: avatar.key, contentType: "image/webp", sizeBytes: expect.any(Number) });
    expect(store.objects.get(avatar.key)).toMatchObject({ contentType: "image/webp", cacheControl: CACHE });
    expect(card(db).avatar).toEqual(avatar);
    expect(card(db)).toMatchObject({ uploadCount: 1, uploadWindowStart: expect.any(String) });
    expect(stats(db)).toMatchObject({ bytes: avatar.sizeBytes, objects: 1 });
  });

  it("la clave nunca sale del cliente: el nombre del archivo no influye en el destino", async () => {
    const db = new FakeFirestore();
    const store = new FakeMediaStore();
    const ana = await createMember(db, ACTOR, payload());

    const avatar = await uploadAvatar(db, store, { memberId: ana.id, buffer: await jpeg() });

    expect([...store.objects.keys()]).toEqual([avatar.key]);
    expect(avatar.key.startsWith(`members/${ana.id}/`)).toBe(true);
  });

  it("reemplazar borra la foto anterior solo después de confirmar, y solo si era de este miembro", async () => {
    const db = new FakeFirestore();
    const store = new FakeMediaStore();
    const ana = await createMember(db, ACTOR, payload());
    const first = await uploadAvatar(db, store, { memberId: ana.id, buffer: await jpeg() });
    const seenAtDelete: unknown[] = [];
    const remove = store.delete.bind(store);
    store.delete = async (key: string) => {
      seenAtDelete.push(card(db).avatar?.key);
      return remove(key);
    };

    const second = await uploadAvatar(db, store, { memberId: ana.id, buffer: await jpeg(300, 300) });

    expect(store.deleted).toEqual([first.key]);
    expect(seenAtDelete).toEqual([second.key]);
    expect([...store.objects.keys()]).toEqual([second.key]);
    expect(stats(db)).toMatchObject({ objects: 1, bytes: second.sizeBytes });
  });

  it("si la foto anterior es externa o de otro miembro, reemplazarla no borra nada ajeno", async () => {
    const db = new FakeFirestore();
    const store = new FakeMediaStore();
    const ana = await createMember(db, ACTOR, payload({ avatarUrl: "https://ejemplo.dev/ana.jpg" }));
    store.objects.set("members/otro-id/avatar-x.webp", { body: Buffer.from("x"), contentType: "image/webp", cacheControl: CACHE });
    db.put("memberCards", "ana-perez", {
      ...card(db),
      avatar: { key: "members/otro-id/avatar-x.webp", contentType: "image/webp", sizeBytes: 1 },
    });

    await uploadAvatar(db, store, { memberId: ana.id, buffer: await jpeg() });

    expect(store.deleted).toEqual([]);
    expect(store.objects.has("members/otro-id/avatar-x.webp")).toBe(true);
  });

  it("un fallo de store.put no toca Firestore", async () => {
    const db = new FakeFirestore();
    const store = new FakeMediaStore();
    store.failPut = true;
    const ana = await createMember(db, ACTOR, payload());
    const commits = db.commits.length;

    await expect(uploadAvatar(db, store, { memberId: ana.id, buffer: await jpeg() })).rejects.toThrow("R2 no responde.");
    expect(db.commits).toHaveLength(commits);
    expect(card(db).avatar ?? null).toBeNull();
  });

  it("si la transacción falla, borra el objeto recién subido y no cambia la tarjeta", async () => {
    const db = new FakeFirestore();
    const store = new FakeMediaStore();
    const ana = await createMember(db, ACTOR, payload());
    let intercepted = false;
    db.beforeCommit = async ({ attempt }) => {
      if (attempt !== 1 || intercepted) return;
      intercepted = true;
      // La membresía se desactiva entre la comprobación previa y la transacción.
      await updateMember(db, ana.id, ACTOR, { membershipStatus: "inactive" });
    };

    await expect(uploadAvatar(db, store, { memberId: ana.id, buffer: await jpeg() })).rejects.toMatchObject({ status: 403 });
    expect(store.objects.size).toBe(0);
    expect(store.deleted).toHaveLength(1);
    expect(card(db).avatar ?? null).toBeNull();
  });

  it("un fallo al borrar la foto anterior no falla la subida: queda registrada como huérfana", async () => {
    const db = new FakeFirestore();
    const store = new FakeMediaStore();
    const ana = await createMember(db, ACTOR, payload());
    const first = await uploadAvatar(db, store, { memberId: ana.id, buffer: await jpeg() });
    store.failDelete.add(first.key);

    const second = await uploadAvatar(db, store, { memberId: ana.id, buffer: await jpeg() });

    expect(card(db).avatar).toEqual(second);
    expect(store.objects.has(first.key)).toBe(true);
    expect(logged).toHaveBeenCalledWith(expect.stringContaining("huérfano"), first.key, expect.any(Error));
  });

  it("presupuesto bloqueado (95 % o más): rechaza la subida nueva con 507 sin escribir nada", async () => {
    const db = new FakeFirestore();
    const store = new FakeMediaStore();
    const ana = await createMember(db, ACTOR, payload());
    db.put("storageStats", "c3-media", { bytes: 2 * GIB, objects: 5 });
    const commits = db.commits.length;

    await expect(uploadAvatar(db, store, { memberId: ana.id, buffer: await jpeg() })).rejects.toMatchObject({
      status: 507,
    });
    expect(store.objects.size).toBe(0);
    expect(db.commits).toHaveLength(commits);
  });

  it("presupuesto bloqueado: reemplazar por una foto más pequeña sigue permitido (delta neto)", async () => {
    const db = new FakeFirestore();
    const store = new FakeMediaStore();
    const ana = await createMember(db, ACTOR, payload());
    const first = await uploadAvatar(db, store, { memberId: ana.id, buffer: await jpeg(800, 800) });
    db.put("storageStats", "c3-media", { bytes: 2 * GIB, objects: 1 });

    const second = await uploadAvatar(db, store, { memberId: ana.id, buffer: await jpeg(64, 64) });

    expect(second.sizeBytes).toBeLessThan(first.sizeBytes);
    expect(card(db).avatar).toEqual(second);
  });

  it("límite de 10 subidas por hora: la undécima es 429, sin escribir en R2 ni en Firestore", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-07T10:00:00.000Z"));
    const db = new FakeFirestore();
    const store = new FakeMediaStore();
    const ana = await createMember(db, ACTOR, payload());
    for (let i = 0; i < 10; i += 1) {
      await uploadAvatar(db, store, { memberId: ana.id, buffer: await jpeg(64, 64) });
    }
    const objects = store.objects.size;
    const commits = db.commits.length;

    await expect(uploadAvatar(db, store, { memberId: ana.id, buffer: await jpeg(64, 64) })).rejects.toMatchObject({
      status: 429,
      message: "Demasiadas subidas, inténtalo más tarde.",
    });
    expect(store.objects.size).toBe(objects);
    expect(db.commits).toHaveLength(commits);
  });

  it("el límite se renueva cuando pasa la hora de la ventana", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-07T10:00:00.000Z"));
    const db = new FakeFirestore();
    const store = new FakeMediaStore();
    const ana = await createMember(db, ACTOR, payload());
    for (let i = 0; i < 10; i += 1) {
      await uploadAvatar(db, store, { memberId: ana.id, buffer: await jpeg(64, 64) });
    }
    vi.setSystemTime(new Date("2026-12-07T11:00:01.000Z"));

    await expect(uploadAvatar(db, store, { memberId: ana.id, buffer: await jpeg(64, 64) })).resolves.toBeDefined();
    expect(card(db)).toMatchObject({ uploadCount: 1, uploadWindowStart: "2026-12-07T11:00:01.000Z" });
  });

  it("un archivo que no es una imagen (aunque se llame .jpg) es un 422 sin escribir", async () => {
    const db = new FakeFirestore();
    const store = new FakeMediaStore();
    const ana = await createMember(db, ACTOR, payload());
    const commits = db.commits.length;

    await expect(
      uploadAvatar(db, store, { memberId: ana.id, buffer: Buffer.from("<script>alert(1)</script>") }),
    ).rejects.toMatchObject({ status: 422 });
    expect(store.objects.size).toBe(0);
    expect(db.commits).toHaveLength(commits);
  });

  it("una imagen de un formato que no admitimos (TIFF) es un 415 y no se guarda", async () => {
    const db = new FakeFirestore();
    const store = new FakeMediaStore();
    const ana = await createMember(db, ACTOR, payload());
    const tiff = await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 0, g: 0, b: 0 } } })
      .tiff()
      .toBuffer();

    await expect(uploadAvatar(db, store, { memberId: ana.id, buffer: tiff })).rejects.toMatchObject({ status: 415 });
    expect(store.objects.size).toBe(0);
  });

  it("un miembro inexistente, un id con barras o un miembro inactivo no reciben subidas", async () => {
    const db = new FakeFirestore();
    const store = new FakeMediaStore();
    const inactive = await createMember(db, ACTOR, payload({ membershipStatus: "inactive" }));
    const buffer = await jpeg();
    const commits = db.commits.length;

    await expect(uploadAvatar(db, store, { memberId: "no-existe", buffer })).rejects.toMatchObject({ status: 404 });
    await expect(uploadAvatar(db, store, { memberId: "../x", buffer })).rejects.toMatchObject({ status: 404 });
    await expect(uploadAvatar(db, store, { memberId: null, buffer })).rejects.toMatchObject({ status: 403 });
    await expect(uploadAvatar(db, store, { memberId: inactive.id, buffer })).rejects.toMatchObject({ status: 403 });
    expect(store.objects.size).toBe(0);
    expect(db.commits).toHaveLength(commits);
  });

  it("el tamaño de la imagen y el formato se validan antes de guardar (413 si pesa más de 3 MB)", async () => {
    const db = new FakeFirestore();
    const store = new FakeMediaStore();
    const ana = await createMember(db, ACTOR, payload());

    await expect(
      uploadAvatar(db, store, { memberId: ana.id, buffer: Buffer.from(new Uint8Array(3 * 1024 * 1024 + 1)) }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(store.objects.size).toBe(0);
  });
});

describe("removeAvatar", () => {
  it("retirar la foto pone avatar en null, resta bytes y borra el objeto de este miembro", async () => {
    const db = new FakeFirestore();
    const store = new FakeMediaStore();
    const ana = await createMember(db, ACTOR, payload());
    const avatar = await uploadAvatar(db, store, { memberId: ana.id, buffer: await jpeg() });

    await removeAvatar(db, store, ana.id);

    expect(card(db).avatar).toBeNull();
    expect(store.deleted).toEqual([avatar.key]);
    expect(stats(db)).toMatchObject({ bytes: 0, objects: 0 });
  });

  it("nunca borra una avatarUrl externa ni una clave de otro miembro", async () => {
    const db = new FakeFirestore();
    const store = new FakeMediaStore();
    const ana = await createMember(db, ACTOR, payload({ avatarUrl: "https://ejemplo.dev/ana.jpg" }));

    await removeAvatar(db, store, ana.id);
    expect(card(db).avatarUrl).toBe("https://ejemplo.dev/ana.jpg");
    expect(store.deleted).toEqual([]);

    db.put("memberCards", "ana-perez", {
      ...card(db),
      avatar: { key: "members/otro-id/avatar-x.webp", contentType: "image/webp", sizeBytes: 10 },
    });
    await removeAvatar(db, store, ana.id);
    expect(card(db).avatar).toBeNull();
    expect(store.deleted).toEqual([]);
  });

  it("si el borrado en R2 falla, la retirada queda hecha y se registra el huérfano", async () => {
    const db = new FakeFirestore();
    const store = new FakeMediaStore();
    const ana = await createMember(db, ACTOR, payload());
    const avatar = await uploadAvatar(db, store, { memberId: ana.id, buffer: await jpeg() });
    store.failDelete.add(avatar.key);

    await expect(removeAvatar(db, store, ana.id)).resolves.toBeUndefined();
    expect(card(db).avatar).toBeNull();
    expect(logged).toHaveBeenCalledWith(expect.stringContaining("huérfano"), avatar.key, expect.any(Error));
  });

  it("retirar cuando no hay foto no cambia nada", async () => {
    const db = new FakeFirestore();
    const store = new FakeMediaStore();
    const ana = await createMember(db, ACTOR, payload());
    const commits = db.commits.length;

    await removeAvatar(db, store, ana.id);

    expect(db.commits).toHaveLength(commits);
    expect(store.deleted).toEqual([]);
  });

  it("retirar la foto funciona aunque el presupuesto esté bloqueado, y no deja bytes negativos", async () => {
    const db = new FakeFirestore();
    const store = new FakeMediaStore();
    const ana = await createMember(db, ACTOR, payload());
    await uploadAvatar(db, store, { memberId: ana.id, buffer: await jpeg() });
    db.put("storageStats", "c3-media", { bytes: 2 * GIB, objects: 1 });

    await removeAvatar(db, store, ana.id);

    expect(stats(db)).toMatchObject({ objects: 0 });
    expect(stats(db)?.bytes).toBeGreaterThanOrEqual(0);
  });
});

describe("removeAvatar con la membresía inactiva", () => {
  it("el dueño inactivo no puede retirar su foto (403)", async () => {
    const db = new FakeFirestore();
    const store = new FakeMediaStore();
    const ana = await createMember(db, ACTOR, payload());
    await uploadAvatar(db, store, { memberId: ana.id, buffer: await jpeg() });
    await updateMember(db, ana.id, ACTOR, { membershipStatus: "inactive" });

    await expect(removeAvatar(db, store, ana.id)).rejects.toMatchObject({ status: 403 });
    expect(store.deleted).toEqual([]);
  });

  it("con requireActive:false (camino de administración) retira la foto, borra el objeto y baja el presupuesto", async () => {
    const db = new FakeFirestore();
    const store = new FakeMediaStore();
    const ana = await createMember(db, ACTOR, payload());
    const avatar = await uploadAvatar(db, store, { memberId: ana.id, buffer: await jpeg() });
    await updateMember(db, ana.id, ACTOR, { membershipStatus: "inactive" });

    await removeAvatar(db, store, ana.id, { requireActive: false });

    expect(card(db).avatar).toBeNull();
    expect(store.deleted).toEqual([avatar.key]);
    expect(stats(db)).toMatchObject({ bytes: 0, objects: 0 });
  });
});

describe("uploadAvatar ante un fallo de la transacción", () => {
  /** Firestore cuya transacción lanza `error` sin confirmar nada (simula el fallo, definitivo o ambiguo). */
  const failing = (db: FakeFirestore, error: Error) =>
    Object.assign(Object.create(db), { runTransaction: async () => { throw error; } }) as FakeFirestore;

  it("un error genérico (commit ambiguo) NO borra el objeto nuevo y registra su clave", async () => {
    const db = new FakeFirestore();
    const store = new FakeMediaStore();
    const ana = await createMember(db, ACTOR, payload());

    await expect(
      uploadAvatar(failing(db, new Error("respuesta perdida")), store, { memberId: ana.id, buffer: await jpeg() }),
    ).rejects.toThrow("respuesta perdida");

    expect(store.deleted).toEqual([]);
    expect(store.objects.size).toBe(1);
    expect(logged).toHaveBeenCalledWith(expect.stringContaining("huérfano"), [...store.objects.keys()][0], expect.any(Error));
  });

  it("un ApiError definitivo (límite, membresía, presupuesto) sí borra el objeto nuevo", async () => {
    const db = new FakeFirestore();
    const store = new FakeMediaStore();
    const ana = await createMember(db, ACTOR, payload());

    await expect(
      uploadAvatar(failing(db, new ApiError(507, "lleno")), store, { memberId: ana.id, buffer: await jpeg() }),
    ).rejects.toMatchObject({ status: 507 });

    expect(store.objects.size).toBe(0);
    expect(store.deleted).toHaveLength(1);
  });
});

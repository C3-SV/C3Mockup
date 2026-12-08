import { describe, expect, it } from "vitest";
import {
  applyReconciliation,
  isOldEnough,
  ORPHAN_MIN_AGE_MS,
  parseReconcileArgs,
  reconcileMedia,
} from "@/lib/storage/reconcile";
import { FakeFirestore } from "./helpers/fake-firestore";
import { FakeMediaStore } from "./helpers/fake-media-store";

/**
 * Reconciliación del presupuesto de medios (spec 2026-12-07 §2, «Presupuesto»; tarea P8). Todo corre sobre un bucket y
 * un Firestore simulados en memoria: ninguna prueba habla con R2 ni con un proyecto real.
 */

const HOUR = 60 * 60 * 1000;
const NOW = new Date("2026-12-07T12:00:00.000Z");
const OLD = new Date(NOW.getTime() - 48 * HOUR);
const RECENT = new Date(NOW.getTime() - 2 * HOUR);

const ANA_AVATAR = "members/m1/avatar-6f1c2a9e-0d4b-4c3a-9b8e-1a2b3c4d5e6f.webp";
const FOOTER = "brand/directory/9b8a7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d.webp";
const ORPHAN = "members/m9/avatar-0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f.webp";
const ORPHAN_RECENT = "members/m8/avatar-1d2e3f4a-5b6c-4d7e-8f9a-0b1c2d3e4f5a.webp";
const ORPHAN_UNDATED = "members/m7/avatar-2e3f4a5b-6c7d-4e8f-9a0b-1c2d3e4f5a6b.webp";
const MUNET = "munet/logo-1.webp";

/** Sube un objeto simulado con una fecha de modificación fija (el bucket de pruebas pone la de ahora). */
async function upload(store: FakeMediaStore, key: string, size: number, modified: Date | null) {
  await store.put(key, Buffer.from("x".repeat(size)), { contentType: "image/webp", cacheControl: "no-cache" });
  const object = store.objects.get(key);
  if (object) {
    object.lastModified = modified;
  }
}

/** Firestore con la foto de Ana y el logo del pie referenciados. Sin contador guardado, salvo que se pase uno. */
function setup(counter?: { bytes: number; objects: number }) {
  const db = new FakeFirestore();
  const store = new FakeMediaStore();
  if (counter) {
    db.put("storageStats", "c3-media", counter);
  }
  db.put("memberCards", "ana-perez", { avatar: { key: ANA_AVATAR, contentType: "image/webp", sizeBytes: 100 } });
  db.put("siteSettings", "directoryFooter", { image: { key: FOOTER, contentType: "image/webp", sizeBytes: 50 } });
  return { db, store };
}

/** Las dos claves referenciadas, subidas y antiguas: 150 bytes en 2 objetos. */
async function uploadReferenced(store: FakeMediaStore) {
  await upload(store, ANA_AVATAR, 100, OLD);
  await upload(store, FOOTER, 50, OLD);
}

describe("reconcileMedia", () => {
  it("coincide: el contador es igual a lo real y no hay huérfanos ni referencias rotas", async () => {
    const { db, store } = setup({ bytes: 150, objects: 2 });
    await uploadReferenced(store);

    const report = await reconcileMedia(db, store);

    expect(report).toEqual({
      counter: { bytes: 150, objects: 2 },
      real: { bytes: 150, objects: 2 },
      orphans: [],
      brokenRefs: [],
    });
  });

  it("difiere: informa del contador guardado y del real", async () => {
    const { db, store } = setup({ bytes: 999, objects: 5 });
    await uploadReferenced(store);

    const report = await reconcileMedia(db, store);

    expect(report.counter).toEqual({ bytes: 999, objects: 5 });
    expect(report.real).toEqual({ bytes: 150, objects: 2 });
  });

  it("sin contador guardado, el contador cuenta como cero", async () => {
    const { db, store } = setup();
    await uploadReferenced(store);

    expect((await reconcileMedia(db, store)).counter).toEqual({ bytes: 0, objects: 0 });
  });

  it("huérfanos: un objeto sin referencia aparece con su fecha y cuenta en lo real", async () => {
    const { db, store } = setup({ bytes: 180, objects: 3 });
    await uploadReferenced(store);
    await upload(store, ORPHAN, 30, OLD);

    const report = await reconcileMedia(db, store);

    expect(report.orphans).toEqual([{ key: ORPHAN, sizeBytes: 30, lastModified: OLD }]);
    expect(report.real).toEqual({ bytes: 180, objects: 3 });
  });

  it("referencia rota: una clave de Firestore que no existe en R2 se informa", async () => {
    const { db, store } = setup();

    const report = await reconcileMedia(db, store);

    expect(report.brokenRefs).toEqual([
      { path: "memberCards/ana-perez", key: ANA_AVATAR },
      { path: "siteSettings/directoryFooter", key: FOOTER },
    ]);
  });

  it("una referencia fuera de los prefijos no es rota si el objeto existe", async () => {
    const db = new FakeFirestore();
    const store = new FakeMediaStore();
    db.put("siteSettings", "directoryFooter", { image: { key: MUNET, contentType: "image/webp", sizeBytes: 10 } });
    await upload(store, MUNET, 10, OLD);

    expect((await reconcileMedia(db, store)).brokenRefs).toEqual([]);
  });

  it("ignora otros prefijos: ni los cuenta ni los borra aunque sean antiguos", async () => {
    const { db, store } = setup({ bytes: 150, objects: 2 });
    await uploadReferenced(store);
    await upload(store, MUNET, 500, OLD);

    const report = await reconcileMedia(db, store);
    await applyReconciliation(db, store, report, { deleteOrphans: true, now: NOW });

    expect(report.real).toEqual({ bytes: 150, objects: 2 });
    expect(report.orphans).toEqual([]);
    expect(store.objects.has(MUNET)).toBe(true);
  });
});

describe("applyReconciliation", () => {
  it("dry-run: reconcileMedia no escribe ni borra nada", async () => {
    const { db, store } = setup({ bytes: 999, objects: 9 });
    await uploadReferenced(store);
    await upload(store, ORPHAN, 30, OLD);

    await reconcileMedia(db, store);

    expect(db.commits).toEqual([]);
    expect(db.read("storageStats", "c3-media")).toEqual({ bytes: 999, objects: 9 });
    expect(store.deleted).toEqual([]);
    expect(store.objects.has(ORPHAN)).toBe(true);
  });

  it("sin --delete-orphans no borra huérfanos antiguos, pero reescribe el contador con lo real", async () => {
    const { db, store } = setup({ bytes: 999, objects: 9 });
    await uploadReferenced(store);
    await upload(store, ORPHAN, 30, OLD);

    const report = await reconcileMedia(db, store);
    await applyReconciliation(db, store, report, { deleteOrphans: false, now: NOW });

    expect(store.objects.has(ORPHAN)).toBe(true);
    expect(db.read("storageStats", "c3-media")).toEqual({ bytes: 180, objects: 3, updatedAt: NOW.toISOString() });
  });

  it("con --delete-orphans borra el huérfano antiguo y recalcula el contador con lo que queda", async () => {
    const { db, store } = setup({ bytes: 999, objects: 9 });
    await uploadReferenced(store);
    await upload(store, ORPHAN, 30, OLD);

    const report = await reconcileMedia(db, store);
    const result = await applyReconciliation(db, store, report, { deleteOrphans: true, now: NOW });

    expect(store.deleted).toEqual([ORPHAN]);
    expect(result.deleted.map(({ key }) => key)).toEqual([ORPHAN]);
    expect(db.read("storageStats", "c3-media")).toEqual({ bytes: 150, objects: 2, updatedAt: NOW.toISOString() });
  });

  it("no borra nunca un objeto referenciado, aunque sea antiguo", async () => {
    const { db, store } = setup({ bytes: 150, objects: 2 });
    await uploadReferenced(store);

    const report = await reconcileMedia(db, store);
    await applyReconciliation(db, store, report, { deleteOrphans: true, now: NOW });

    expect(store.deleted).toEqual([]);
    expect(store.objects.has(ANA_AVATAR)).toBe(true);
    expect(store.objects.has(FOOTER)).toBe(true);
  });

  it("no borra huérfanos recientes ni los que no tienen fecha", async () => {
    const { db, store } = setup({ bytes: 150, objects: 2 });
    await uploadReferenced(store);
    await upload(store, ORPHAN_RECENT, 10, RECENT);
    await upload(store, ORPHAN_UNDATED, 10, null);

    const report = await reconcileMedia(db, store);
    await applyReconciliation(db, store, report, { deleteOrphans: true, now: NOW });

    expect(report.orphans.map(({ key }) => key)).toEqual([ORPHAN_RECENT, ORPHAN_UNDATED]);
    expect(store.deleted).toEqual([]);
  });

  it("un fallo al borrar deja el huérfano y no lo descuenta del contador", async () => {
    const { db, store } = setup({ bytes: 150, objects: 2 });
    await uploadReferenced(store);
    await upload(store, ORPHAN, 30, OLD);
    store.failDelete.add(ORPHAN);

    const report = await reconcileMedia(db, store);
    const result = await applyReconciliation(db, store, report, { deleteOrphans: true, now: NOW });

    expect(result.failed.map(({ key }) => key)).toEqual([ORPHAN]);
    expect(store.objects.has(ORPHAN)).toBe(true);
    expect(db.read("storageStats", "c3-media")).toEqual({ bytes: 180, objects: 3, updatedAt: NOW.toISOString() });
  });
});

describe("applyReconciliation y subidas concurrentes", () => {
  it("conserva lo subido entre el informe y la escritura: aplica la diferencia, no un total absoluto", async () => {
    const { db, store } = setup({ bytes: 999, objects: 9 });
    await uploadReferenced(store);

    const report = await reconcileMedia(db, store);
    // Otra subida confirma 40 bytes más después de calcular el informe.
    db.put("storageStats", "c3-media", { bytes: 1039, objects: 10 });
    await applyReconciliation(db, store, report, { deleteOrphans: false, now: NOW });

    expect(db.read("storageStats", "c3-media")).toMatchObject({ bytes: 190, objects: 3 });
  });
});

describe("isOldEnough", () => {
  const at = (ms: number | null) => ({
    key: ORPHAN,
    sizeBytes: 1,
    lastModified: ms === null ? null : new Date(NOW.getTime() - ms),
  });

  it("considera antiguo un objeto de 24 h o más", () => {
    expect(isOldEnough(at(ORPHAN_MIN_AGE_MS), NOW)).toBe(true);
    expect(isOldEnough(at(ORPHAN_MIN_AGE_MS - 1), NOW)).toBe(false);
  });

  it("un objeto sin fecha no se considera antiguo", () => {
    expect(isOldEnough(at(null), NOW)).toBe(false);
  });
});

describe("parseReconcileArgs", () => {
  it("por defecto solo ensaya", () => {
    expect(parseReconcileArgs([])).toEqual({
      apply: false,
      deleteOrphans: false,
      confirmProduction: false,
      project: undefined,
    });
  });

  it("lee --apply, --delete-orphans, --project y --confirm-production", () => {
    expect(
      parseReconcileArgs(["--apply", "--delete-orphans", "--project", "c3-prod", "--confirm-production"]),
    ).toEqual({ apply: true, deleteOrphans: true, confirmProduction: true, project: "c3-prod" });
  });

  it("--delete-orphans sin --apply es un error", () => {
    expect(() => parseReconcileArgs(["--delete-orphans"])).toThrow("--delete-orphans exige --apply.");
  });

  it("una bandera desconocida es un error", () => {
    expect(() => parseReconcileArgs(["--borrar-todo"])).toThrow("Bandera no reconocida: --borrar-todo.");
  });
});

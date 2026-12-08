import { readStorageStats, STATS_DOC, type StorageStats } from "./budget";
import type { MediaStore } from "./r2";

/**
 * Reconciliación del presupuesto de medios (spec 2026-12-07 §2, «Presupuesto»; tarea P8). Recorre R2 y compara lo que
 * hay con storageStats/c3-media y con las claves que guardan las tarjetas y el pie.
 *
 * - Solo mira members/ y brand/directory/. Lo demás del bucket no se lista ni se toca.
 * - Un objeto que ninguna referencia usa es huérfano. Con deleteOrphans se borra solo si tiene 24 h o más: una subida
 *   reciente puede no estar aún en Firestore. Sin fecha no se sabe su edad, así que se conserva.
 * - Una referencia cuya clave no existe en R2 es rota: se informa, nunca se corrige sola.
 * - applyReconciliation reescribe el contador con los totales que quedan, descontados los borrados que sí salieron bien.
 * - Como budget.ts, recibe adaptadores con la forma mínima de Firestore y de R2, no el SDK.
 */

/** Prefijos que reconcilia el script. Ningún otro prefijo del bucket se lista ni se borra. */
export const RECONCILED_PREFIXES = ["members/", "brand/directory/"] as const;
/** Antigüedad mínima para borrar un huérfano: 24 h. */
export const ORPHAN_MIN_AGE_MS = 24 * 60 * 60 * 1000;

const CARDS_COLLECTION = "memberCards";
const FOOTER_PATH = "siteSettings/directoryFooter";

export type ReconcileSnapshot = { readonly id: string; readonly exists: boolean; data(): unknown };
export type ReconcileDocRef = { get(): Promise<ReconcileSnapshot> };
export interface ReconcileTransaction {
  increment(amount: number): unknown;
  set(ref: ReconcileDocRef, data: Record<string, unknown>, options: { merge: true }): unknown;
}
/** Forma mínima de Firestore: la cumplen el SDK de firebase-admin y el simulado de las pruebas. */
export interface ReconcileStore {
  doc(path: string): ReconcileDocRef;
  collection(path: string): { get(): Promise<{ readonly docs: readonly ReconcileSnapshot[] }> };
  runTransaction<T>(fn: (tx: ReconcileTransaction) => Promise<T>): Promise<T>;
}

export type MediaObject = { key: string; sizeBytes: number; lastModified: Date | null };
export type Reference = { path: string; key: string };
export type ReconcileReport = {
  counter: StorageStats;
  real: StorageStats;
  orphans: MediaObject[];
  brokenRefs: Reference[];
};
export type ApplyResult = {
  deleted: MediaObject[];
  failed: Array<{ key: string; reason: string }>;
  /** Contador escrito: el real menos los borrados que salieron bien. */
  counter: StorageStats;
};
export type ReconcileArgs = {
  apply: boolean;
  deleteOrphans: boolean;
  confirmProduction: boolean;
  project: string | undefined;
};

/** Clave de la imagen guardada en `field` ({ key }), o null si no hay imagen. */
function imageKey(data: unknown, field: "avatar" | "image"): string | null {
  const image = (data as Partial<Record<typeof field, { key?: unknown } | null>> | undefined)?.[field];
  return typeof image?.key === "string" && image.key !== "" ? image.key : null;
}

const totalsOf = (objects: readonly MediaObject[]): StorageStats =>
  objects.reduce((sum, object) => ({ bytes: sum.bytes + object.sizeBytes, objects: sum.objects + 1 }), {
    bytes: 0,
    objects: 0,
  });

/** Un objeto es borrable si tiene 24 h o más. Sin fecha no se sabe su edad: cuenta como reciente. */
export function isOldEnough(object: MediaObject, now: Date): boolean {
  return object.lastModified !== null && now.getTime() - object.lastModified.getTime() >= ORPHAN_MIN_AGE_MS;
}

/** Solo lee: compara el contador y el bucket con las referencias. No escribe ni borra nada. */
export async function reconcileMedia(db: ReconcileStore, store: MediaStore): Promise<ReconcileReport> {
  const counter = readStorageStats(await db.doc(STATS_DOC).get());

  const references: Reference[] = [];
  for (const card of (await db.collection(CARDS_COLLECTION).get()).docs) {
    const key = imageKey(card.data(), "avatar");
    if (key !== null) {
      references.push({ path: `${CARDS_COLLECTION}/${card.id}`, key });
    }
  }
  const footerKey = imageKey((await db.doc(FOOTER_PATH).get()).data(), "image");
  if (footerKey !== null) {
    references.push({ path: FOOTER_PATH, key: footerKey });
  }

  const listed = new Map<string, MediaObject>();
  for (const prefix of RECONCILED_PREFIXES) {
    for await (const item of store.listPrefix(prefix)) {
      // Defensa: aunque el almacén devolviera otra clave, no se cuenta ni se borra.
      if (item.key.startsWith(prefix)) {
        listed.set(item.key, item);
      }
    }
  }

  const objects = [...listed.values()];
  const referenced = new Set(references.map(({ key }) => key));
  const brokenRefs: Reference[] = [];
  for (const { path, key } of references) {
    // Una clave fuera de los prefijos no está en el listado: se comprueba con HEAD, sin tocarla.
    if (!listed.has(key) && (await store.head(key)) === null) {
      brokenRefs.push({ path, key });
    }
  }

  return {
    counter,
    real: totalsOf(objects),
    orphans: objects.filter(({ key }) => !referenced.has(key)),
    brokenRefs,
  };
}

/**
 * Borra los huérfanos borrables (solo con deleteOrphans) y reescribe el contador con los totales que quedan. Un borrado
 * que falla deja su objeto dentro del contador.
 */
export async function applyReconciliation(
  db: ReconcileStore,
  store: MediaStore,
  report: ReconcileReport,
  options: { deleteOrphans: boolean; now: Date },
): Promise<ApplyResult> {
  const deleted: MediaObject[] = [];
  const failed: ApplyResult["failed"] = [];
  if (options.deleteOrphans) {
    for (const orphan of report.orphans.filter((object) => isOldEnough(object, options.now))) {
      try {
        await store.delete(orphan.key);
        deleted.push(orphan);
      } catch (error) {
        failed.push({ key: orphan.key, reason: error instanceof Error ? error.message : String(error) });
      }
    }
  }

  const freed = totalsOf(deleted);
  const counter = { bytes: report.real.bytes - freed.bytes, objects: report.real.objects - freed.objects };
  await db.runTransaction(async (tx) => {
    const ref = db.doc(STATS_DOC);
    // Se aplica la diferencia sobre el contador vivo, no un total absoluto: una subida confirmada tras el informe no se pierde.
    // shortcut: un objeto subido a R2 tras listar el bucket pero antes de aplicar queda sin contar hasta la siguiente reconciliación.
    tx.set(
      ref,
      {
        bytes: tx.increment(counter.bytes - report.counter.bytes),
        objects: tx.increment(counter.objects - report.counter.objects),
        updatedAt: options.now.toISOString(),
      },
      { merge: true },
    );
  });
  return { deleted, failed, counter };
}

/** Banderas del script. --delete-orphans sin --apply se rechaza: un ensayo no debe parecer que borra. */
export function parseReconcileArgs(argv: readonly string[]): ReconcileArgs {
  const args: ReconcileArgs = { apply: false, deleteOrphans: false, confirmProduction: false, project: undefined };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--apply") {
      args.apply = true;
    } else if (arg === "--delete-orphans") {
      args.deleteOrphans = true;
    } else if (arg === "--confirm-production") {
      args.confirmProduction = true;
    } else if (arg === "--project") {
      args.project = argv[index + 1];
      index += 1;
    } else {
      throw new Error(`Bandera no reconocida: ${arg}.`);
    }
  }
  if (args.deleteOrphans && !args.apply) {
    throw new Error("--delete-orphans exige --apply.");
  }
  return args;
}

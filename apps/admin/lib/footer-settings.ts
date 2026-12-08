import {
  buildMediaUrl,
  DEFAULT_DIRECTORY_FOOTER,
  validateDirectoryFooterInput,
  type CardAvatar,
  type DirectoryFooter,
} from "@c3/config";
import { ApiError } from "./event-page-repository";
import type { ProfileStore } from "./members-profile";
import { applyDelta, assertUploadAllowed, readStorageStats, STATS_DOC } from "./storage/budget";
import { processImage } from "./storage/images";
import type { MediaStore } from "./storage/r2";

/**
 * Pie del directorio (spec 2026-12-07 §2 «Footer» y §3): un único documento, siteSettings/directoryFooter. No es un
 * CMS: texto, botón e imagen. Sin documento valen los predeterminados de @c3/config.
 *
 * - Texto y botón pasan por validateDirectoryFooterInput. La imagen nunca entra por la petición: solo la cambian
 *   setFooterImage y removeFooterImage.
 * - La imagen sigue el camino de la foto de perfil: subir, confirmar en una transacción con el presupuesto y borrar la
 *   anterior solo después y solo si su clave es de brand/directory/.
 */

const FOOTER_PATH = "siteSettings/directoryFooter";
const FOOTER_IMAGE_TYPE = "image/webp";
/** Las claves llevan UUID: una imagen nueva tiene otra URL y la caché nunca se queda con la vieja. */
const FOOTER_IMAGE_CACHE = "public, max-age=31536000, immutable";
/** Solo las claves que genera este módulo: nunca se borra otro objeto. */
const FOOTER_IMAGE_KEY = /^brand\/directory\/[A-Za-z0-9-]+\.webp$/;

type Snapshot = { readonly exists: boolean; data(): unknown };
type Env = Record<string, string | undefined>;

const footerRef = (db: ProfileStore) => db.doc(FOOTER_PATH);

/** Imagen guardada en el documento del pie, o null. */
function imageOf(snapshot: Snapshot): CardAvatar | null {
  return snapshot.exists ? ((snapshot.data() as { image?: CardAvatar | null }).image ?? null) : null;
}

/** Pie guardado. Sin documento, o con campos que faltan, los predeterminados. */
export async function getFooter(db: ProfileStore): Promise<DirectoryFooter> {
  const snapshot = await footerRef(db).get();
  const stored = (snapshot.exists ? snapshot.data() : {}) as Partial<DirectoryFooter>;
  return {
    text: stored.text ?? DEFAULT_DIRECTORY_FOOTER.text,
    ctaLabel: stored.ctaLabel ?? DEFAULT_DIRECTORY_FOOTER.ctaLabel,
    ctaUrl: stored.ctaUrl ?? DEFAULT_DIRECTORY_FOOTER.ctaUrl,
    image: stored.image ?? null,
  };
}

/** Lo que ve el panel: el pie con la imagen ya resuelta como URL pública, sin la clave interna. */
export function toFooterView(footer: DirectoryFooter, env: Env = process.env) {
  return {
    text: footer.text,
    ctaLabel: footer.ctaLabel,
    ctaUrl: footer.ctaUrl,
    imageUrl: footer.image ? buildMediaUrl(env.R2_PUBLIC_BASE_URL, footer.image.key) : null,
  };
}

/** Guarda texto y botón (no la imagen) con autoría, y devuelve el pie guardado. */
export async function updateFooter(db: ProfileStore, actorEmail: string, payload: unknown): Promise<DirectoryFooter> {
  const checked = validateDirectoryFooterInput(payload);
  if (!checked.ok) {
    throw new ApiError(400, checked.errors.join(" "));
  }
  const nowIso = new Date().toISOString();
  await db.runTransaction(async (tx) => {
    // merge: la imagen guardada no se toca.
    tx.set(footerRef(db), { ...checked.footer, updatedAt: nowIso, updatedBy: actorEmail }, { merge: true });
  });
  return getFooter(db);
}

/** Sube la imagen del pie y la guarda. Mismo orden que la foto de perfil: R2 antes, Firestore en transacción. */
export async function setFooterImage(
  db: ProfileStore,
  store: MediaStore,
  actorEmail: string,
  buffer: Buffer,
): Promise<DirectoryFooter> {
  const nowIso = new Date().toISOString();
  const image = await processImage(buffer, { mode: "inside" });

  // Comprobación previa sin escribir: una subida rechazada no llega a R2.
  const before = imageOf(await footerRef(db).get());
  assertUploadAllowed(readStorageStats(await db.doc(STATS_DOC).get()), image.sizeBytes - (before?.sizeBytes ?? 0));

  // La clave la genera el servidor; el nombre del archivo del cliente nunca influye.
  const key = `brand/directory/${crypto.randomUUID()}.webp`;
  await store.put(key, image.buffer, { contentType: FOOTER_IMAGE_TYPE, cacheControl: FOOTER_IMAGE_CACHE });
  const stored: CardAvatar = { key, contentType: FOOTER_IMAGE_TYPE, sizeBytes: image.sizeBytes };

  let previous: CardAvatar | null;
  try {
    previous = await db.runTransaction(async (tx) => {
      const old = imageOf(await tx.get(footerRef(db)));
      const statsRef = db.doc(STATS_DOC);
      const delta = stored.sizeBytes - (old?.sizeBytes ?? 0);
      assertUploadAllowed(readStorageStats(await tx.get(statsRef)), delta);
      await applyDelta(tx, statsRef, delta, old ? 0 : 1, nowIso);
      tx.set(footerRef(db), { image: stored, updatedAt: nowIso, updatedBy: actorEmail }, { merge: true });
      return old;
    });
  } catch (error) {
    // Solo un fallo definitivo (ApiError) permite borrar; uno ambiguo deja el objeto huérfano para storage:reconcile.
    if (error instanceof ApiError) {
      await discard(store, key);
    } else {
      console.error("Objeto de medios huérfano en R2:", key, error);
    }
    throw error;
  }

  if (previous && FOOTER_IMAGE_KEY.test(previous.key)) {
    await discard(store, previous.key);
  }
  return getFooter(db);
}

/** Retira la imagen del pie. Sin imagen no escribe nada. */
export async function removeFooterImage(db: ProfileStore, store: MediaStore, actorEmail: string): Promise<DirectoryFooter> {
  const nowIso = new Date().toISOString();
  const removed = await db.runTransaction(async (tx) => {
    const old = imageOf(await tx.get(footerRef(db)));
    if (old === null) {
      return null;
    }
    await applyDelta(tx, db.doc(STATS_DOC), -old.sizeBytes, -1, nowIso);
    tx.set(footerRef(db), { image: null, updatedAt: nowIso, updatedBy: actorEmail }, { merge: true });
    return old;
  });

  if (removed && FOOTER_IMAGE_KEY.test(removed.key)) {
    await discard(store, removed.key);
  }
  return getFooter(db);
}

/** Borra un objeto de R2. Un fallo no se propaga: el objeto queda registrado como huérfano. */
async function discard(store: MediaStore, key: string): Promise<void> {
  try {
    await store.delete(key);
  } catch (error) {
    console.error("Objeto de medios huérfano en R2:", key, error);
  }
}

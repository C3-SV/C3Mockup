import {
  buildMediaUrl,
  isMemberAvatarKey,
  validateOwnerCardInput,
  type CardAvatar,
  type OwnerCardFields,
} from "@c3/config";
import { ApiError } from "./event-page-repository";
import {
  getOwnMemberProfile,
  isMemberId,
  readCard,
  readMember,
  type OwnMemberProfile,
  type StoredMember,
  type StoredMemberCard,
} from "./members-repository";
import type { UserStore, UserStoreDocRef, UserStoreSnapshot } from "./users-repository";
import { applyDelta, assertUploadAllowed, readStorageStats, STATS_DOC } from "./storage/budget";
import { processImage } from "./storage/images";
import type { MediaStore } from "./storage/r2";

/**
 * Tarjeta propia, foto de perfil y su objeto en R2 (spec 2026-12-07 §2, §3 y §5).
 *
 * - La identidad llega siempre del llamador verificado (memberId del token o de la ruta de admin), nunca del cuerpo.
 * - Editar la tarjeta escribe solo los campos enviados. Si cambia el cargo, lo sincroniza con el miembro en la misma transacción.
 * - Subir una foto: comprobaciones previas sin escribir; el objeto va a R2 antes que Firestore; una transacción guarda
 *   la clave, ajusta el presupuesto y el límite de subidas; si la transacción falla se borra el objeto nuevo; la foto
 *   anterior se borra solo después de confirmar y solo si la clave es de este miembro.
 * - Como users-repository, recibe adaptadores (ProfileStore y MediaStore), no el SDK.
 */

const NOT_FOUND = "Miembro no encontrado.";
const NO_CARD = "Tu cuenta no tiene una ficha de miembro.";
const INACTIVE = "La membresía no está activa; no se puede cambiar la ficha.";
const RATE_LIMITED = "Demasiadas subidas, inténtalo más tarde.";

const AVATAR_TYPE = "image/webp";
/** Las claves llevan UUID: una foto nueva tiene otra URL y la caché del navegador nunca se queda con la vieja. */
const AVATAR_CACHE = "public, max-age=31536000, immutable";
const UPLOADS_PER_HOUR = 10;
const WINDOW_MS = 60 * 60 * 1000;

/** Documento con su ruta completa: el presupuesto la necesita para el documento de estadísticas. */
export type ProfileDocRef = UserStoreDocRef & { readonly path: string };

/** Transacción con lecturas, escrituras parciales (update), merge e incrementos atómicos (FieldValue.increment). */
export interface ProfileTransaction {
  get(ref: ProfileDocRef): Promise<UserStoreSnapshot>;
  update(ref: ProfileDocRef, data: Record<string, unknown>): unknown;
  set(ref: ProfileDocRef, data: Record<string, unknown>, options?: { merge: true }): unknown;
  increment(amount: number): unknown;
}

/** Adaptador de Firestore para la tarjeta y las fotos. Lo cumple el SDK (con FieldValue) y el simulado de las pruebas. */
export interface ProfileStore extends Omit<UserStore, "runTransaction"> {
  doc(path: string): ProfileDocRef;
  runTransaction<T>(fn: (tx: ProfileTransaction) => Promise<T>): Promise<T>;
}

type Env = Record<string, string | undefined>;
type Reader = (ref: ProfileDocRef) => Promise<UserStoreSnapshot>;
type Owner = { id: string; member: StoredMember; cardRef: ProfileDocRef; card: StoredMemberCard };

/**
 * Miembro y tarjeta del dueño, leídos con `read` (dentro de la transacción o fuera de ella). Exige membresía activa.
 * Sin memberId (cuenta sin ficha) es un 403; un id que no es de miembro es un 404.
 */
async function readOwner(
  db: ProfileStore,
  read: Reader,
  memberId: string | null,
  requireActive = true,
): Promise<Owner> {
  if (memberId === null) {
    throw new ApiError(403, NO_CARD);
  }
  if (!isMemberId(memberId)) {
    throw new ApiError(404, NOT_FOUND);
  }
  const member = readMember(await read(db.doc(`members/${memberId}`)));
  if (!member) {
    throw new ApiError(404, NOT_FOUND);
  }
  if (requireActive && member.membershipStatus !== "active") {
    throw new ApiError(403, INACTIVE);
  }
  const cardRef = db.doc(`memberCards/${member.cardSlug}`);
  const card = readCard(await read(cardRef));
  if (!card) {
    throw new ApiError(404, NOT_FOUND);
  }
  return { id: memberId, member, cardRef, card };
}

/**
 * Ventana de una hora por tarjeta. Dentro de la ventana, la subida número 11 es un 429; fuera de ella (o sin ventana)
 * empieza otra. Devuelve los contadores que deben guardarse con la subida.
 */
function uploadWindowFor(card: StoredMemberCard, nowMs: number, nowIso: string) {
  const start = card.uploadWindowStart;
  if (typeof start === "string" && nowMs - Date.parse(start) < WINDOW_MS) {
    const count = card.uploadCount ?? 0;
    if (count >= UPLOADS_PER_HOUR) {
      throw new ApiError(429, RATE_LIMITED);
    }
    return { uploadWindowStart: start, uploadCount: count + 1 };
  }
  return { uploadWindowStart: nowIso, uploadCount: 1 };
}

/** Borra un objeto de R2. Un fallo no se propaga: el objeto queda huérfano y se registra para revisarlo. */
async function discard(store: MediaStore, key: string): Promise<void> {
  try {
    await store.delete(key);
  } catch (error) {
    console.error("Objeto de medios huérfano en R2:", key, error);
  }
}

/** Solo los campos presentes en la petición (validateOwnerCardInput no añade ninguno más). */
function cardChanges(fields: OwnerCardFields, nowIso: string): Record<string, unknown> {
  const { accent, ...rest } = fields;
  return { ...rest, ...(accent === undefined ? {} : { appearance: { accent } }), updatedAt: nowIso };
}

/** Edita la tarjeta propia. Los campos que no están en la lista blanca (publicación, área, slug…) son 400. */
export async function updateOwnCard(
  db: ProfileStore,
  memberId: string | null,
  payload: unknown,
): Promise<OwnMemberProfile> {
  const nowIso = new Date().toISOString();
  await db.runTransaction(async (tx) => {
    const owner = await readOwner(db, (ref) => tx.get(ref), memberId);
    const checked = validateOwnerCardInput(payload);
    if (!checked.ok) {
      throw new ApiError(400, checked.errors.join(" "));
    }
    tx.update(owner.cardRef, cardChanges(checked.fields, nowIso));
    if (checked.fields.position !== undefined) {
      tx.update(db.doc(`members/${owner.id}`), { position: checked.fields.position, updatedAt: nowIso });
    }
  });

  const profile = await getOwnMemberProfile(db, memberId);
  if (!profile) {
    throw new ApiError(404, NOT_FOUND);
  }
  return profile;
}

/**
 * Sube una foto de perfil y la guarda como avatar de la tarjeta. Devuelve el avatar guardado.
 * El presupuesto se mide con el delta neto: reemplazar por una foto más pequeña se permite aunque esté bloqueado.
 */
export async function uploadAvatar(
  db: ProfileStore,
  store: MediaStore,
  target: { memberId: string | null; buffer: Buffer },
): Promise<CardAvatar> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // Comprobaciones previas sin escribir: así una subida rechazada no llega a R2.
  const before = await readOwner(db, (ref) => ref.get(), target.memberId);
  uploadWindowFor(before.card, nowMs, nowIso);
  const image = await processImage(target.buffer, { mode: "square" });
  const previousBytes = before.card.avatar?.sizeBytes ?? 0;
  assertUploadAllowed(readStorageStats(await db.doc(STATS_DOC).get()), image.sizeBytes - previousBytes);

  // La clave la genera el servidor; el nombre del archivo del cliente nunca influye.
  const key = `members/${before.id}/avatar-${crypto.randomUUID()}.webp`;
  await store.put(key, image.buffer, { contentType: AVATAR_TYPE, cacheControl: AVATAR_CACHE });
  const avatar: CardAvatar = { key, contentType: AVATAR_TYPE, sizeBytes: image.sizeBytes };

  let previous: CardAvatar | null;
  try {
    previous = await db.runTransaction(async (tx) => {
      // Todo lo que decide qué se borra o cuánto cuenta se lee aquí dentro.
      const owner = await readOwner(db, (ref) => tx.get(ref), before.id);
      const rate = uploadWindowFor(owner.card, nowMs, nowIso);
      const old = owner.card.avatar ?? null;
      const delta = avatar.sizeBytes - (old?.sizeBytes ?? 0);
      const statsRef = db.doc(STATS_DOC);
      assertUploadAllowed(readStorageStats(await tx.get(statsRef)), delta);
      await applyDelta(tx, statsRef, delta, old ? 0 : 1, nowIso);
      tx.update(owner.cardRef, { avatar, ...rate, updatedAt: nowIso });
      return old;
    });
  } catch (error) {
    // Solo un fallo definitivo (ApiError dentro de la transacción) garantiza que Firestore no referencia el objeto; ante
    // un fallo ambiguo (respuesta perdida tras confirmar) se conserva y storage:reconcile lo resuelve.
    if (error instanceof ApiError) {
      await discard(store, key);
    } else {
      console.error("Objeto de medios huérfano en R2:", key, error);
    }
    throw error;
  }

  if (previous && isMemberAvatarKey(before.id, previous.key)) {
    await discard(store, previous.key);
  }
  return avatar;
}

/**
 * Retira la foto de la tarjeta. Nunca toca la avatarUrl externa ni un objeto que no sea de este miembro.
 * `requireActive: false` solo para el camino de administración: un admin debe poder retirar la foto de un miembro inactivo.
 */
export async function removeAvatar(
  db: ProfileStore,
  store: MediaStore,
  memberId: string | null,
  options: { requireActive?: boolean } = {},
): Promise<void> {
  const nowIso = new Date().toISOString();
  const removed = await db.runTransaction(async (tx) => {
    const owner = await readOwner(db, (ref) => tx.get(ref), memberId, options.requireActive ?? true);
    const old = owner.card.avatar ?? null;
    if (old === null) {
      return null;
    }
    await applyDelta(tx, db.doc(STATS_DOC), -old.sizeBytes, -1, nowIso);
    tx.update(owner.cardRef, { avatar: null, updatedAt: nowIso });
    return { memberId: owner.id, avatar: old };
  });

  if (removed && isMemberAvatarKey(removed.memberId, removed.avatar.key)) {
    await discard(store, removed.avatar.key);
  }
}

/** URL pública de la foto: la de R2 si existe (con R2_PUBLIC_BASE_URL); si no, la URL externa de compatibilidad. */
export function avatarPublicUrl(
  card: { avatar?: CardAvatar | null; avatarUrl: string | null },
  env: Env = process.env,
): string | null {
  const own = card.avatar ? buildMediaUrl(env.R2_PUBLIC_BASE_URL, card.avatar.key) : null;
  return own ?? card.avatarUrl;
}

/** Lo que ve el dueño de su ficha: la foto ya resuelta y sin la clave interna de R2. */
export function toOwnProfileView(profile: OwnMemberProfile, env: Env = process.env) {
  const { avatar, ...card } = profile.card;
  return {
    member: profile.member,
    card: { ...card, avatarUrl: avatarPublicUrl({ avatar: avatar ?? null, avatarUrl: card.avatarUrl }, env) },
  };
}

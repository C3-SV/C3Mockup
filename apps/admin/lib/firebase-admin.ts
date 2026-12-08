import "server-only";

import { cert, getApp, getApps, initializeApp, type App, type ServiceAccount } from "firebase-admin/app";
import { FirebaseAuthError, getAuth, type DecodedIdToken } from "firebase-admin/auth";
import { FieldValue, getFirestore, type Firestore } from "firebase-admin/firestore";
import {
  defaultEvents,
  scheduleComparator,
  normalizeFirebasePrivateKey,
  type AdminEventRecord,
  type Role,
} from "@c3/config";
import {
  ApiError,
  createEventFromPayload,
  deleteEventWithPage,
  getStoredAdminEvent,
  listStoredAdminEvents,
  toErrorBody,
  updateEventFromPayload,
  upsertEventsWithPages,
} from "./event-page-repository";
import {
  createMember,
  getMember,
  getOwnMemberProfile,
  listMembers,
  updateMember,
  updateOwnNetworkingPreferences,
} from "./members-repository";
import {
  createUser,
  listUsers,
  resolveUserForAuth,
  updateUser,
  type PublicUser,
} from "./users-repository";
import {
  avatarPublicUrl,
  removeAvatar,
  toOwnProfileView,
  updateOwnCard,
  uploadAvatar,
  type ProfileStore,
} from "./members-profile";
import {
  getFooter,
  removeFooterImage,
  setFooterImage,
  toFooterView,
  updateFooter,
} from "./footer-settings";
import { readStorageReport } from "./storage/report";
import { createR2Store, type MediaStore } from "./storage/r2";

/**
 * HttpError es el mismo ApiError del repositorio: las rutas distinguen 400/401/403/409 con un solo instanceof y el
 * cuerpo de error (toErrorBody) conserva los errores por campo de la ficha.
 */
export { ApiError, ApiError as HttpError, toErrorBody };

function readServiceAccount(): ServiceAccount | null {
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.trim();

  if (!projectId || !clientEmail || !privateKey) {
    return null;
  }

  return {
    projectId,
    clientEmail,
    privateKey: normalizeFirebasePrivateKey(privateKey),
  };
}

function getAdminApp(): App {
  const serviceAccount = readServiceAccount();
  if (!serviceAccount) {
    throw new ApiError(500, "Firebase service account is not configured.");
  }

  if (getApps().length) {
    return getApp();
  }

  return initializeApp({
    credential: cert(serviceAccount),
    projectId: serviceAccount.projectId,
  });
}

let firestore: Firestore | null = null;

export function getAdminFirestore() {
  if (firestore) {
    return firestore;
  }

  firestore = getFirestore(getAdminApp());
  return firestore;
}

/** Identidad verificada y su usuario. Las rutas la usan; nunca se devuelve al navegador tal cual (sin UID). */
export type AuthContext = {
  uid: string;
  email: string;
  name: string;
  picture: string;
  role: Role;
  /** Id del usuario en Firestore: su correo normalizado. */
  userId: string;
  memberId: string | null;
};

/** Token Bearer válido, no revocado y con correo verificado. No consulta Firestore. */
export async function verifyAuthenticatedRequest(request: Request): Promise<DecodedIdToken & { email: string }> {
  const header = request.headers.get("authorization");
  const token = header?.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";

  if (!token) {
    throw new ApiError(401, "Missing authorization token.");
  }

  let decoded: DecodedIdToken;
  try {
    // checkRevoked: una sesión cerrada o una cuenta deshabilitada deja de valer en la siguiente petición.
    decoded = await getAuth(getAdminApp()).verifyIdToken(token, true);
  } catch (error) {
    if (error instanceof FirebaseAuthError) {
      throw new ApiError(401, "Invalid or expired authorization token.");
    }
    throw error;
  }

  if (!decoded.email) {
    throw new ApiError(403, "Google account email is required.");
  }

  if (decoded.email_verified !== true) {
    throw new ApiError(403, "Google account email must be verified.");
  }

  return { ...decoded, email: decoded.email };
}

/** Usuario activo en Firestore para la identidad verificada. El primer acceso vincula el UID (ver users-repository). */
export async function verifyUserRequest(request: Request): Promise<AuthContext> {
  const decoded = await verifyAuthenticatedRequest(request);
  const user = await resolveUserForAuth(getAdminFirestore(), { uid: decoded.uid, email: decoded.email });

  return {
    uid: decoded.uid,
    email: decoded.email,
    name: decoded.name || user.displayName || decoded.email,
    picture: decoded.picture || "",
    role: user.role,
    userId: user.email,
    memberId: user.memberId,
  };
}

export async function verifyAdminRequest(request: Request): Promise<AuthContext> {
  const context = await verifyUserRequest(request);

  if (context.role !== "admin") {
    throw new ApiError(403, "This account is not allowed to access the admin.");
  }

  return context;
}

/** Eventos incluidos en el código como registros administrativos. No tienen ficha (page): el admin la crea después. */
function bundledAdminEvents(now: string): AdminEventRecord[] {
  return defaultEvents
    .map((event) => ({ ...event, page: undefined, createdAt: now, updatedAt: now }))
    .sort(scheduleComparator(new Date(now)));
}

export async function listAdminEvents() {
  try {
    const { empty, events } = await listStoredAdminEvents(getAdminFirestore());
    return empty ? bundledAdminEvents(new Date().toISOString()) : events;
  } catch (error) {
    console.warn("Falling back to bundled events data in admin:", error);
    return bundledAdminEvents(new Date().toISOString());
  }
}

/**
 * Escrituras: todas pasan por el repositorio (event-page-repository.ts), que guarda evento y reserva de slug en una
 * transacción. No hay otra ruta de escritura de events/{id}.
 */
export async function createAdminEvent(input: unknown) {
  return createEventFromPayload(getAdminFirestore(), input);
}

export async function getAdminEvent(id: string) {
  return getStoredAdminEvent(getAdminFirestore(), id);
}

export async function updateAdminEvent(id: string, input: unknown) {
  return updateEventFromPayload(getAdminFirestore(), id, input);
}

export async function deleteAdminEvent(id: string) {
  await deleteEventWithPage(getAdminFirestore(), id);
}

export async function upsertAdminEvents(events: AdminEventRecord[]) {
  return upsertEventsWithPages(getAdminFirestore(), events);
}

export async function listAdminUsers(): Promise<PublicUser[]> {
  return listUsers(getAdminFirestore());
}

export async function createAdminUser(actorEmail: string, input: unknown) {
  return createUser(getAdminFirestore(), actorEmail, input);
}

export async function updateAdminUser(id: string, actorEmail: string, input: unknown) {
  return updateUser(getAdminFirestore(), id, actorEmail, input);
}

export async function listAdminMembers() {
  return listMembers(getAdminFirestore());
}

export async function createAdminMember(actorEmail: string, input: unknown) {
  return createMember(getAdminFirestore(), actorEmail, input);
}

export async function getAdminMember(id: string) {
  return getMember(getAdminFirestore(), id);
}

export async function updateAdminMember(id: string, actorEmail: string, input: unknown) {
  return updateMember(getAdminFirestore(), id, actorEmail, input);
}

/** Perfil propio del llamante: el memberId viene del contexto verificado, nunca del cliente. */
export async function getAdminOwnMemberProfile(memberId: string | null) {
  return getOwnMemberProfile(getAdminFirestore(), memberId);
}

/**
 * Adaptador de Firestore para la tarjeta y las fotos. FieldValue.increment no es un método de la transacción del SDK:
 * se expone como `increment`, que es lo que espera el presupuesto de almacenamiento.
 */
function profileStore(): ProfileStore {
  const db = getAdminFirestore();
  return {
    collection: (path) => db.collection(path),
    doc: (path) => db.doc(path),
    runTransaction: (fn) =>
      db.runTransaction((tx) => fn(Object.assign(tx, { increment: (amount: number) => FieldValue.increment(amount) }))),
  };
}

let mediaStore: MediaStore | null = null;

/** Bucket de medios (R2). Se crea en la primera operación; sin configuración, cada operación responde 500. */
function getAdminMediaStore(): MediaStore {
  mediaStore ??= createR2Store();
  return mediaStore;
}

/** Edita la tarjeta propia (PATCH /api/me). El memberId viene del token verificado, nunca del cuerpo. */
export async function updateAdminOwnCard(memberId: string | null, input: unknown) {
  return toOwnProfileView(await updateOwnCard(profileStore(), memberId, input));
}

/** Actualiza las preferencias privadas de networking del usuario y miembro verificados. */
export async function updateAdminOwnNetworking(memberId: string | null, input: unknown) {
  return updateOwnNetworkingPreferences(getAdminFirestore(), memberId, input);
}

/** Sube la foto de un miembro (la propia o la que sube un administrador). Devuelve la URL pública. */
export async function uploadMemberAvatar(memberId: string | null, buffer: Buffer): Promise<string | null> {
  const avatar = await uploadAvatar(profileStore(), getAdminMediaStore(), { memberId, buffer });
  return avatarPublicUrl({ avatar, avatarUrl: null });
}

/** Retira la foto de un miembro (la propia o la que retira un administrador). */
export async function removeMemberAvatar(memberId: string | null, options?: { requireActive?: boolean }): Promise<void> {
  await removeAvatar(profileStore(), getAdminMediaStore(), memberId, options);
}

/** Uso del bucket de medios para el panel (GET /api/storage). */
export async function getAdminStorageReport() {
  return readStorageReport(profileStore());
}

/** Pie del directorio para el panel (siteSettings/directoryFooter). La imagen sale como URL pública. */
export async function getAdminDirectoryFooter() {
  return toFooterView(await getFooter(profileStore()));
}

export async function updateAdminDirectoryFooter(actorEmail: string, input: unknown) {
  return toFooterView(await updateFooter(profileStore(), actorEmail, input));
}

export async function setAdminDirectoryFooterImage(actorEmail: string, buffer: Buffer) {
  return toFooterView(await setFooterImage(profileStore(), getAdminMediaStore(), actorEmail, buffer));
}

export async function removeAdminDirectoryFooterImage(actorEmail: string) {
  return toFooterView(await removeFooterImage(profileStore(), getAdminMediaStore(), actorEmail));
}

import { MAX_NAME, normalizeEmail, type Role, type UserStatus } from "@c3/config";
import { ApiError } from "./event-page-repository";

/**
 * Usuarios del admin y su vínculo con la identidad de Firebase Auth (spec 2026-12-07 §3–§4).
 *
 * - users/{email} es la fuente de verdad de acceso: rol y estado se leen en cada petición, sin custom claims.
 * - authUids/{uid} se crea en la misma transacción que el vínculo: un UID no puede vincularse a dos usuarios y un
 *   usuario no puede vincularse a dos UID.
 * - Último administrador: degradar o desactivar al último admin activo se rechaza dentro de la transacción. La
 *   consulta de admins activos se lee en ella, así dos cambios concurrentes no pueden dejar cero admins.
 *
 * Como event-page-repository, recibe un adaptador con la forma mínima de Firestore (UserStore), no el SDK.
 */

const USERS_COLLECTION = "users";
const AUTH_UIDS_COLLECTION = "authUids";
const MEMBERS_COLLECTION = "members";

const ROLES: readonly Role[] = ["admin", "member"];
const STATUSES: readonly UserStatus[] = ["active", "inactive"];
/** Mismo mensaje para todo rechazo de acceso: no revela si el correo existe ni por qué no entra. */
const DENIED = "Esta cuenta no tiene acceso autorizado.";
const NOT_FOUND = "Usuario no encontrado.";
const MEMBER_INACTIVE = "La membresía está inactiva; reactívala desde Miembros.";

export type StoredUser = {
  email: string;
  normalizedEmail: string;
  authUid: string | null;
  role: Role;
  status: UserStatus;
  memberId: string | null;
  displayName: string;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
  roleUpdatedBy: string | null;
  roleUpdatedAt: string | null;
};

/** Forma de usuario que sale a la API. Nunca el UID: solo si está vinculado. */
export type PublicUser = {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  status: UserStatus;
  linked: boolean;
  memberId: string | null;
  roleUpdatedAt: string | null;
};

export type AuthIdentity = { uid: string; email: string };

// ---------------------------------------------------------------------------------------------------------
// Adaptador mínimo de Firestore (lo cumple el Firestore de firebase-admin y el simulado de las pruebas)
// ---------------------------------------------------------------------------------------------------------

export interface UserStoreSnapshot {
  readonly id: string;
  readonly exists: boolean;
  data(): unknown;
}

export interface UserStoreQuerySnapshot {
  readonly empty: boolean;
  readonly docs: readonly UserStoreSnapshot[];
}

export interface UserStoreQuery {
  where(field: string, op: "==", value: unknown): UserStoreQuery;
  get(): Promise<UserStoreQuerySnapshot>;
}

export interface UserStoreDocRef {
  readonly id: string;
  get(): Promise<UserStoreSnapshot>;
}

export interface UserStoreTransaction {
  get(ref: UserStoreDocRef): Promise<UserStoreSnapshot>;
  get(query: UserStoreQuery): Promise<UserStoreQuerySnapshot>;
  set(ref: UserStoreDocRef, data: Record<string, unknown>): unknown;
}

export interface UserStore {
  /** Sin id, `doc()` da una referencia con id automático (como Firestore). */
  collection(path: string): UserStoreQuery & { doc(id?: string): UserStoreDocRef };
  runTransaction<T>(fn: (tx: UserStoreTransaction) => Promise<T>): Promise<T>;
}

// ---------------------------------------------------------------------------------------------------------
// Validación de entrada (sin asignación masiva: solo los campos de la lista)
// ---------------------------------------------------------------------------------------------------------

/** Compartido con members-repository: el cuerpo debe ser un objeto y solo puede traer campos de la lista. */
export function readPayload(payload: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new ApiError(400, "Los datos deben enviarse como un objeto JSON.");
  }
  const input = payload as Record<string, unknown>;
  const unknownField = Object.keys(input).find((key) => !allowed.includes(key));
  if (unknownField !== undefined) {
    throw new ApiError(400, `Campo no permitido: ${unknownField}.`);
  }
  return input;
}

function readOption<T extends string>(options: readonly T[], value: unknown, message: string): T {
  const option = options.find((candidate) => candidate === value);
  if (option === undefined) {
    throw new ApiError(400, message);
  }
  return option;
}

function readDisplayName(value: unknown): string {
  if (value === undefined || value === null) {
    return "";
  }
  const text = typeof value === "string" ? value.trim() : null;
  if (text === null || text.length > MAX_NAME) {
    throw new ApiError(400, `Nombre: máximo ${MAX_NAME} caracteres.`);
  }
  return text;
}

const isActiveAdmin = (user: Pick<StoredUser, "role" | "status">) => user.role === "admin" && user.status === "active";

export function readUser(snapshot: UserStoreSnapshot): StoredUser | null {
  return snapshot.exists ? (snapshot.data() as StoredUser) : null;
}

function toPublicUser(user: StoredUser): PublicUser {
  return {
    id: user.email,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    status: user.status,
    linked: user.authUid !== null,
    memberId: user.memberId,
    roleUpdatedAt: user.roleUpdatedAt,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Acceso y vínculo
// ---------------------------------------------------------------------------------------------------------

/**
 * Resuelve el usuario de una identidad ya verificada. El acceso habitual (UID ya vinculado) es una sola lectura; solo
 * el primer acceso vincula el UID (usuario + reserva authUids/{uid}) en una transacción.
 */
/** Apertura del Directorio a los miembros: sábado 19-dic-2026, 00:00 en El Salvador (UTC-6, sin horario de verano). */
export const MEMBER_ACCESS_OPENS_AT = Date.parse("2026-12-19T00:00:00-06:00");

/** Abierto a partir de la fecha de lanzamiento, o antes si `DIRECTORY_MEMBER_ACCESS=enabled` (adelantarlo a mano). */
export function memberAccessOpen(now = Date.now()) {
  return process.env.DIRECTORY_MEMBER_ACCESS === "enabled" || now >= MEMBER_ACCESS_OPENS_AT;
}

export async function resolveUserForAuth(db: UserStore, identity: AuthIdentity): Promise<StoredUser> {
  const email = normalizeEmail(identity.email);
  if (email === null) {
    throw new ApiError(403, DENIED);
  }
  const userRef = db.collection(USERS_COLLECTION).doc(email);
  const user = readUser(await userRef.get());
  if (!user || user.status !== "active") {
    throw new ApiError(403, DENIED);
  }
  // Interruptor de lanzamiento: hasta que se active, solo entran administradores (el Directorio es una sorpresa).
  if (user.role === "member" && !memberAccessOpen()) {
    throw new ApiError(403, DENIED);
  }
  if (user.authUid === identity.uid) {
    return user;
  }
  if (user.authUid !== null) {
    throw new ApiError(403, DENIED);
  }

  const now = new Date().toISOString();
  return db.runTransaction(async (tx) => {
    // Se relee dentro: otra petición pudo vincular el usuario entre la lectura de arriba y esta transacción.
    const stored = readUser(await tx.get(userRef));
    if (!stored || stored.status !== "active") {
      throw new ApiError(403, DENIED);
    }
    if (stored.authUid === identity.uid) {
      return stored;
    }
    if (stored.authUid !== null) {
      throw new ApiError(403, DENIED);
    }

    const authRef = db.collection(AUTH_UIDS_COLLECTION).doc(identity.uid);
    if ((await tx.get(authRef)).exists) {
      // La identidad ya está vinculada a otro usuario.
      throw new ApiError(403, DENIED);
    }

    const linked = { ...stored, authUid: identity.uid, lastLoginAt: now, updatedAt: now };
    tx.set(userRef, linked);
    tx.set(authRef, { email, createdAt: now });
    return linked;
  });
}

// ---------------------------------------------------------------------------------------------------------
// Administración (solo rutas con rol admin)
// ---------------------------------------------------------------------------------------------------------

export async function listUsers(db: UserStore): Promise<PublicUser[]> {
  const snapshot = await db.collection(USERS_COLLECTION).get();
  return snapshot.docs.map((doc) => toPublicUser(doc.data() as StoredUser));
}

export async function createUser(db: UserStore, actorEmail: string, payload: unknown): Promise<PublicUser> {
  const input = readPayload(payload, ["email", "role", "displayName"]);
  const email = normalizeEmail(input.email);
  if (email === null) {
    throw new ApiError(400, "Correo no válido.");
  }
  const role = readOption(ROLES, input.role, "Rol no válido: admin o member.");
  const displayName = readDisplayName(input.displayName);
  const now = new Date().toISOString();

  return db.runTransaction(async (tx) => {
    const ref = db.collection(USERS_COLLECTION).doc(email);
    if ((await tx.get(ref)).exists) {
      throw new ApiError(409, "Ya existe un usuario con ese correo.");
    }
    const user: StoredUser = {
      email,
      normalizedEmail: email,
      authUid: null,
      role,
      status: "active",
      memberId: null,
      displayName,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: null,
      roleUpdatedBy: actorEmail,
      roleUpdatedAt: now,
    };
    tx.set(ref, user);
    return toPublicUser(user);
  });
}

export async function updateUser(
  db: UserStore,
  id: string,
  actorEmail: string,
  payload: unknown,
): Promise<PublicUser> {
  const input = readPayload(payload, ["role", "status", "displayName"]);
  const email = normalizeEmail(id);
  if (email === null) {
    throw new ApiError(404, NOT_FOUND);
  }
  const changes: Partial<Pick<StoredUser, "role" | "status" | "displayName">> = {};
  if (input.role !== undefined) {
    changes.role = readOption(ROLES, input.role, "Rol no válido: admin o member.");
  }
  if (input.status !== undefined) {
    changes.status = readOption(STATUSES, input.status, "Estado no válido: active o inactive.");
  }
  if (input.displayName !== undefined) {
    changes.displayName = readDisplayName(input.displayName);
  }
  const now = new Date().toISOString();

  return db.runTransaction(async (tx) => {
    const ref = db.collection(USERS_COLLECTION).doc(email);
    const stored = readUser(await tx.get(ref));
    if (!stored) {
      throw new ApiError(404, NOT_FOUND);
    }
    const next: StoredUser = { ...stored, ...changes, updatedAt: now };

    if (next.status === "active" && stored.status !== "active" && stored.memberId) {
      // Reactivar no salta la membresía: si está inactiva, se reactiva primero desde Miembros.
      const member = await tx.get(db.collection(MEMBERS_COLLECTION).doc(stored.memberId));
      if (member.exists && (member.data() as { membershipStatus: string }).membershipStatus === "inactive") {
        throw new ApiError(409, MEMBER_INACTIVE);
      }
    }
    if (isActiveAdmin(stored) && !isActiveAdmin(next)) {
      const activeAdmins = db.collection(USERS_COLLECTION).where("role", "==", "admin").where("status", "==", "active");
      const otherAdmins = (await tx.get(activeAdmins)).docs.filter((doc) => doc.id !== email);
      if (otherAdmins.length === 0) {
        throw new ApiError(409, "No puedes quitar al último administrador activo.");
      }
    }
    if (changes.role !== undefined && changes.role !== stored.role) {
      next.roleUpdatedBy = actorEmail;
      next.roleUpdatedAt = now;
    }

    tx.set(ref, next);
    return toPublicUser(next);
  });
}

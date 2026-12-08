import {
  DEFAULT_APPEARANCE,
  DEFAULT_NETWORKING_PREFERENCES,
  isValidSlug,
  slugify,
  validateMemberInput,
  type CardAvatar,
  type LineKey,
  type MembershipStatus,
  type NetworkingPreferences,
  type PublicMemberCard,
  type Role,
  type UserStatus,
} from "@c3/config";
import { ApiError } from "./event-page-repository";
import {
  readPayload,
  readUser,
  type StoredUser,
  type UserStore,
  type UserStoreDocRef,
  type UserStoreSnapshot,
} from "./users-repository";

/**
 * Miembros del directorio, su tarjeta y su usuario (spec 2026-12-07 §3 y §5).
 *
 * - members/{id} (id automático), memberCards/{slug} y users/{email} se escriben siempre en una sola transacción:
 *   no existe un miembro sin tarjeta ni sin usuario.
 * - Crear nunca publica. Publicar exige membresía activa. Desactivar la membresía despublica la tarjeta y desactiva
 *   al usuario solo si es miembro (nunca un administrador). Reactivar reactiva ese usuario y no republica la tarjeta.
 * - Los efectos sobre el usuario ocurren al cambiar la membresía, no en cada edición: así una edición no revierte
 *   un cambio manual hecho en la pantalla de usuarios.
 *
 * Como users-repository, recibe el adaptador UserStore, no el SDK.
 */

const MEMBERS_COLLECTION = "members";
const CARDS_COLLECTION = "memberCards";
const USERS_COLLECTION = "users";

const NOT_FOUND = "Miembro no encontrado.";
const SLUG_TAKEN = "Ese enlace ya está en uso; elige otro.";
const SLUG_INVALID = "Enlace de la tarjeta no válido: usa de 3 a 60 minúsculas, números o guiones.";
const ALREADY_LINKED = "Ese correo ya pertenece a otro miembro.";
const INACTIVE_PUBLISH = "Una membresía inactiva no puede publicarse.";

/** Alta: el slug es opcional (se deriva del nombre) y `published` no existe: crear nunca publica. */
const CREATE_FIELDS = [
  "slug",
  "fullName",
  "email",
  "position",
  "department",
  "membershipStatus",
  "headline",
  "bio",
  "avatarUrl",
  "links",
  "accent",
];
/** Edición: sin slug, correo ni vínculos (inmutables o internos). */
const EDIT_FIELDS = [
  "fullName",
  "position",
  "department",
  "membershipStatus",
  "headline",
  "bio",
  "avatarUrl",
  "links",
  "accent",
  "published",
];

export type StoredMember = {
  fullName: string;
  department: string;
  position: string;
  membershipStatus: MembershipStatus;
  userId: string;
  cardSlug: string;
  networking?: NetworkingPreferences;
  createdAt: string;
  updatedAt: string;
};

/** Tarjeta guardada: lo que sale al navegador (PublicMemberCard) más su vínculo y su estado de publicación. */
export type StoredMemberCard = PublicMemberCard & {
  memberId: string;
  published: boolean;
  createdAt: string;
  updatedAt: string;
  /** Foto guardada en R2. Ausente o null: sin foto propia (la avatarUrl externa, si existe, sigue valiendo). */
  avatar?: CardAvatar | null;
  /** Ventana de una hora para el límite de subidas y cuántas subidas van en ella. */
  uploadWindowStart?: string | null;
  uploadCount?: number;
};

export type MemberListItem = {
  id: string;
  fullName: string;
  department: string;
  position: string;
  membershipStatus: MembershipStatus;
  email: string;
  cardSlug: string;
  published: boolean;
  avatarUrl: string | null;
  linked: boolean;
};

/** Detalle de administración: la tarjeta completa y el estado del usuario, nunca su UID. */
export type MemberDetail = {
  id: string;
  fullName: string;
  department: string;
  position: string;
  membershipStatus: MembershipStatus;
  email: string;
  cardSlug: string;
  card: StoredMemberCard;
  user: { role: Role; status: UserStatus; linked: boolean } | null;
};

/** Lo que el miembro ve de su propia ficha. Sin correo, UID, rol ni memberId. */
export type OwnMemberProfile = {
  member: {
    fullName: string;
    position: string;
    department: string;
    membershipStatus: MembershipStatus;
    networking: NetworkingPreferences;
  };
  card: Pick<
    StoredMemberCard,
    "slug" | "published" | "displayName" | "headline" | "bio" | "avatarUrl" | "avatar" | "links" | "appearance"
  >;
};

/** Ids de los documentos generados (alfanuméricos) más los de prueba. Firestore reserva __x__ y no admite «.» ni «..». */
const MEMBER_ID = /^(?!__.*__$)[A-Za-z0-9_-]{1,40}$/;

/** Id válido para un documento de miembro. Lo que no lo sea no existe: nunca llega a Firestore como camino. */
export function isMemberId(id: string | null): id is string {
  return id !== null && MEMBER_ID.test(id);
}

/** Id de la URL o del usuario: nunca un camino de Firestore. Lo que no sea un id válido no existe. */
function memberRef(db: ReadStore, id: string | null): UserStoreDocRef | null {
  return isMemberId(id) ? db.collection(MEMBERS_COLLECTION).doc(id) : null;
}

export function readMember(snapshot: UserStoreSnapshot): StoredMember | null {
  return snapshot.exists ? (snapshot.data() as StoredMember) : null;
}

/**
 * Tarjeta tal como se lee. Las tarjetas de Fase 1 tienen `appearance.theme`: ese campo ya no existe para el producto,
 * así que se descarta y solo queda el acento.
 */
export function readCard(snapshot: UserStoreSnapshot): StoredMemberCard | null {
  if (!snapshot.exists) {
    return null;
  }
  const stored = snapshot.data() as Omit<StoredMemberCard, "appearance"> & {
    appearance?: { accent?: LineKey; theme?: string };
  };
  return { ...stored, appearance: { accent: stored.appearance?.accent ?? DEFAULT_APPEARANCE.accent } };
}

function checkMember(input: unknown) {
  const result = validateMemberInput(input);
  if (!result.ok) {
    throw new ApiError(400, result.errors.join(" "));
  }
  return result.member;
}

function toDetail(id: string, member: StoredMember, card: StoredMemberCard, user: StoredUser | null): MemberDetail {
  return {
    id,
    fullName: member.fullName,
    department: member.department,
    position: member.position,
    membershipStatus: member.membershipStatus,
    email: member.userId,
    cardSlug: member.cardSlug,
    card,
    user: user ? { role: user.role, status: user.status, linked: user.authUid !== null } : null,
  };
}

/**
 * Alta: miembro, tarjeta borrador y usuario en una transacción. El correo es obligatorio. Un usuario existente sin
 * miembro recibe el vínculo sin cambiar su rol ni su estado. Un slug usado nunca se reutiliza.
 */
export async function createMember(
  db: UserStore,
  actorEmail: string,
  payload: unknown,
  /** Solo para scripts de confianza (import:members); la API del admin nunca lo pasa y siempre crea un miembro. */
  access: { role: Role; status: UserStatus } | null = null,
): Promise<MemberDetail> {
  const input = readPayload(payload, CREATE_FIELDS);
  const member = checkMember(input);
  if (member.email === null) {
    throw new ApiError(400, "Correo: obligatorio para crear un miembro.");
  }
  const email = member.email;
  const slug = input.slug === undefined ? slugify(member.fullName) : input.slug;
  if (typeof slug !== "string" || !isValidSlug(slug)) {
    throw new ApiError(400, SLUG_INVALID);
  }
  const now = new Date().toISOString();

  return db.runTransaction(async (tx) => {
    const cardRef = db.collection(CARDS_COLLECTION).doc(slug);
    if ((await tx.get(cardRef)).exists) {
      throw new ApiError(409, SLUG_TAKEN);
    }
    const userRef = db.collection(USERS_COLLECTION).doc(email);
    const existing = readUser(await tx.get(userRef));
    if (existing?.memberId) {
      throw new ApiError(409, ALREADY_LINKED);
    }

    const newRef = db.collection(MEMBERS_COLLECTION).doc();
    const storedMember: StoredMember = {
      fullName: member.fullName,
      department: member.department,
      position: member.position,
      membershipStatus: member.membershipStatus,
      userId: email,
      cardSlug: slug,
      networking: DEFAULT_NETWORKING_PREFERENCES,
      createdAt: now,
      updatedAt: now,
    };
    const card: StoredMemberCard = {
      slug,
      memberId: newRef.id,
      displayName: member.fullName,
      position: member.position,
      department: member.department,
      headline: member.headline,
      bio: member.bio,
      avatarUrl: member.avatarUrl,
      links: member.links,
      appearance: member.appearance,
      published: false,
      createdAt: now,
      updatedAt: now,
    };
    // Un miembro sigue el estado de su membresía; un administrador conserva el suyo.
    const user: StoredUser = existing
      ? {
          ...existing,
          memberId: newRef.id,
          status: existing.role === "member" ? member.membershipStatus : existing.status,
          updatedAt: now,
        }
      : {
          email,
          normalizedEmail: email,
          authUid: null,
          role: access?.role ?? "member",
          status: access?.status ?? member.membershipStatus,
          memberId: newRef.id,
          displayName: member.fullName,
          createdAt: now,
          updatedAt: now,
          lastLoginAt: null,
          roleUpdatedBy: actorEmail,
          roleUpdatedAt: now,
        };

    tx.set(newRef, storedMember);
    tx.set(cardRef, card);
    tx.set(userRef, user);
    return toDetail(newRef.id, storedMember, card, user);
  });
}

export async function listMembers(db: UserStore): Promise<MemberListItem[]> {
  const [members, cards, users] = await Promise.all([
    db.collection(MEMBERS_COLLECTION).get(),
    db.collection(CARDS_COLLECTION).get(),
    db.collection(USERS_COLLECTION).get(),
  ]);
  const cardsBySlug = new Map(cards.docs.map((doc) => [doc.id, doc.data() as StoredMemberCard]));
  const usersByEmail = new Map(users.docs.map((doc) => [doc.id, doc.data() as StoredUser]));

  return members.docs
    .map((doc) => {
      const member = doc.data() as StoredMember;
      const card = cardsBySlug.get(member.cardSlug);
      return {
        id: doc.id,
        fullName: member.fullName,
        department: member.department,
        position: member.position,
        membershipStatus: member.membershipStatus,
        email: member.userId,
        cardSlug: member.cardSlug,
        published: card?.published === true,
        avatarUrl: card?.avatarUrl ?? null,
        linked: Boolean(usersByEmail.get(member.userId)?.authUid),
      };
    })
    .sort((a, b) => a.fullName.localeCompare(b.fullName, "es"));
}

export async function getMember(db: UserStore, id: string): Promise<MemberDetail> {
  const ref = memberRef(db, id);
  const member = ref ? readMember(await ref.get()) : null;
  const card = member ? readCard(await db.collection(CARDS_COLLECTION).doc(member.cardSlug).get()) : null;
  if (!member || !card) {
    throw new ApiError(404, NOT_FOUND);
  }
  const user = readUser(await db.collection(USERS_COLLECTION).doc(member.userId).get());
  return toDetail(id, member, card, user);
}

/**
 * Edición. Solo entran los campos de EDIT_FIELDS (slug, correo y vínculos son inmutables aquí). Los enlaces guardados
 * ya son hrefs normalizados (mailto:, tel:…) y no se validan de nuevo: solo se validan los que llegan en la petición.
 */
export async function updateMember(
  db: UserStore,
  id: string,
  actorEmail: string,
  payload: unknown,
): Promise<MemberDetail> {
  const input = readPayload(payload, EDIT_FIELDS);
  const requested = input.published;
  if (requested !== undefined && typeof requested !== "boolean") {
    throw new ApiError(400, "Publicar: debe ser sí o no.");
  }
  const ref = memberRef(db, id);
  if (!ref) {
    throw new ApiError(404, NOT_FOUND);
  }
  const now = new Date().toISOString();

  return db.runTransaction(async (tx) => {
    const member = readMember(await tx.get(ref));
    if (!member) {
      throw new ApiError(404, NOT_FOUND);
    }
    const cardRef = db.collection(CARDS_COLLECTION).doc(member.cardSlug);
    const card = readCard(await tx.get(cardRef));
    if (!card) {
      throw new ApiError(404, NOT_FOUND);
    }
    const userRef = db.collection(USERS_COLLECTION).doc(member.userId);
    const user = readUser(await tx.get(userRef));

    const next = checkMember({
      fullName: member.fullName,
      position: member.position,
      department: member.department,
      membershipStatus: member.membershipStatus,
      headline: card.headline,
      bio: card.bio,
      avatarUrl: card.avatarUrl,
      accent: card.appearance.accent,
      links: [],
      ...input,
    });
    if (requested === true && next.membershipStatus !== "active") {
      throw new ApiError(409, INACTIVE_PUBLISH);
    }

    const statusChanged = next.membershipStatus !== member.membershipStatus;
    const storedMember: StoredMember = {
      ...member,
      fullName: next.fullName,
      position: next.position,
      department: next.department,
      membershipStatus: next.membershipStatus,
      updatedAt: now,
    };
    const storedCard: StoredMemberCard = {
      ...card,
      // El nombre de presentación sigue al nombre completo solo si el dueño no lo cambió.
      displayName: card.displayName === member.fullName ? next.fullName : card.displayName,
      position: next.position,
      department: next.department,
      headline: next.headline,
      bio: next.bio,
      avatarUrl: next.avatarUrl,
      links: input.links === undefined ? card.links : next.links,
      appearance: next.appearance,
      published: next.membershipStatus === "active" && (requested ?? card.published),
      updatedAt: now,
    };

    let linkedUser = user;
    if (user && statusChanged && user.role === "member") {
      linkedUser = { ...user, status: next.membershipStatus, updatedAt: now };
      tx.set(userRef, linkedUser);
    }
    tx.set(ref, storedMember);
    tx.set(cardRef, storedCard);
    return toDetail(id, storedMember, storedCard, linkedUser);
  });
}

/** Lo mínimo que necesitan las lecturas por id: la colección. Así la tarjeta propia puede leerse dentro de otra transacción. */
export type ReadStore = Pick<UserStore, "collection">;

/** Perfil propio (mi-perfil). El id sale del contexto verificado del servidor; null si no hay miembro ni tarjeta. */
export async function getOwnMemberProfile(
  db: ReadStore,
  memberId: string | null,
): Promise<OwnMemberProfile | null> {
  const ref = memberRef(db, memberId);
  const member = ref ? readMember(await ref.get()) : null;
  const card = member ? readCard(await db.collection(CARDS_COLLECTION).doc(member.cardSlug).get()) : null;
  if (!member || !card) {
    return null;
  }
  return {
    member: {
      fullName: member.fullName,
      position: member.position,
      department: member.department,
      membershipStatus: member.membershipStatus,
      networking: {
        messagesEnabled: member.networking?.messagesEnabled === true,
        emailNotificationsEnabled: member.networking?.emailNotificationsEnabled === true,
      },
    },
    card: {
      slug: card.slug,
      published: card.published,
      displayName: card.displayName,
      headline: card.headline,
      bio: card.bio,
      avatarUrl: card.avatarUrl,
      avatar: card.avatar ?? null,
      links: card.links,
      appearance: card.appearance,
    },
  };
}

/** Preferencias del miembro autenticado. No se escribe nada en la tarjeta pública. */
export async function updateOwnNetworkingPreferences(
  db: UserStore,
  memberId: string | null,
  payload: unknown,
): Promise<NetworkingPreferences> {
  const input = readPayload(payload, ["messagesEnabled", "emailNotificationsEnabled"]);
  if (Object.keys(input).length === 0) throw new ApiError(400, "Elige al menos una preferencia.");
  for (const [key, value] of Object.entries(input)) {
    if (typeof value !== "boolean") throw new ApiError(400, `La preferencia ${key} debe ser sí o no.`);
  }

  const ref = memberRef(db, memberId);
  if (!ref) throw new ApiError(403, "No tienes una membresía activa para esta opción.");

  return db.runTransaction(async (tx) => {
    const member = readMember(await tx.get(ref));
    if (!member || member.membershipStatus !== "active") {
      throw new ApiError(403, "No tienes una membresía activa para esta opción.");
    }
    const current = {
      messagesEnabled: member.networking?.messagesEnabled === true,
      emailNotificationsEnabled: member.networking?.emailNotificationsEnabled === true,
    };
    const messagesEnabled = (input.messagesEnabled as boolean | undefined) ?? current.messagesEnabled;
    const emailNotificationsEnabled =
      (input.emailNotificationsEnabled as boolean | undefined) ??
      (!current.messagesEnabled && messagesEnabled ? true : current.emailNotificationsEnabled);
    const networking = { messagesEnabled, emailNotificationsEnabled };
    tx.set(ref, { ...member, networking, updatedAt: new Date().toISOString() });
    return networking;
  });
}

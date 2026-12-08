import "server-only";

import { cache } from "react";
import {
  buildMediaUrl,
  isValidSlug,
  isCardAction,
  toPublicCard,
  type CardAvatar,
  type NetworkingPreferences,
  type PublicMemberCard,
} from "@c3/config";
import { getAdminFirestore } from "@/lib/events";

const MEMBER_CARDS_COLLECTION = "memberCards";

/** Esquemas que la web enlaza. El admin ya los exige al guardar; se revisa también al leer (defensa en profundidad). */
const SAFE_LINK_URL = /^(https:\/\/|mailto:|tel:)/;

/** Forma guardada: la tarjeta pública más la clave de la foto en R2 y el estado de publicación. */
type StoredCard = PublicMemberCard & { avatar?: CardAvatar | null };

export type DirectoryNetworkingTarget = {
  card: PublicMemberCard;
  memberId: string;
  ownerEmail: string;
  preferences: NetworkingPreferences;
};

/**
 * Foto que ve el público: la de R2 si la tarjeta tiene clave y hay base pública; si no, la URL externa de
 * compatibilidad. La clave nunca sale de aquí.
 */
function publicAvatarUrl(data: StoredCard): string | null {
  const own = data.avatar?.key ? buildMediaUrl(process.env.R2_PUBLIC_BASE_URL, data.avatar.key) : null;
  return own ?? data.avatarUrl;
}

/** Proyección pública y, además, descarta enlaces con otro esquema y avatares que no sean https. */
function toSafePublicCard(data: PublicMemberCard): PublicMemberCard {
  const card = toPublicCard(data);
  return {
    ...card,
    avatarUrl: card.avatarUrl?.startsWith("https://") ? card.avatarUrl : null,
    links: card.links.filter((link) => isCardAction(link) || SAFE_LINK_URL.test(link.url)),
  };
}

/**
 * Tarjeta publicada de memberCards/{slug} (id del documento = slug), o null (→ 404) si el slug no es válido, la
 * tarjeta no existe o no está publicada. Un fallo de Firestore no se captura: llega a error.tsx, no es un 404.
 *
 * Forma guardada: {slug, memberId, displayName, position, department, headline, bio, avatarUrl, avatar, links,
 * appearance, published, createdAt, updatedAt}. Solo sale el contrato público (toSafePublicCard) con la foto ya
 * resuelta: nunca el documento entero ni la clave de R2.
 */
async function readPublishedCard(slug: string): Promise<PublicMemberCard | null> {
  if (!isValidSlug(slug)) {
    return null;
  }

  const snapshot = await getAdminFirestore().collection(MEMBER_CARDS_COLLECTION).doc(slug).get();
  if (!snapshot.exists) {
    return null;
  }

  const data = snapshot.data();
  if (!data || data.published !== true) {
    return null;
  }

  const stored = data as StoredCard;
  let card = toSafePublicCard({ ...stored, avatarUrl: publicAvatarUrl(stored) });
  if (card.links.some((entry) => isCardAction(entry) && entry.action === "leave-message")) {
    const memberSnapshot = typeof data.memberId === "string"
      ? await getAdminFirestore().collection("members").doc(data.memberId).get()
      : null;
    const networking = memberSnapshot?.data()?.networking as Partial<NetworkingPreferences> | undefined;
    if (networking?.messagesEnabled !== true) {
      card = { ...card, links: card.links.filter((entry) => !isCardAction(entry) || entry.action !== "leave-message") };
    }
  }
  return card;
}

/** generateMetadata y la página piden la misma tarjeta en una petición: se lee una vez. */
export const getPublishedCard = cache(readPublishedCard);

/** Destino válido y cuenta propietaria activa para operaciones de networking; las preferencias nunca salen a público. */
export async function getDirectoryNetworkingTarget(slug: string): Promise<DirectoryNetworkingTarget | null> {
  if (!isValidSlug(slug)) return null;
  const db = getAdminFirestore();
  const cardSnapshot = await db.collection(MEMBER_CARDS_COLLECTION).doc(slug).get();
  const raw = cardSnapshot.data() as (StoredCard & { memberId?: unknown; published?: unknown }) | undefined;
  if (!raw || raw.published !== true || typeof raw.memberId !== "string") return null;

  const memberSnapshot = await db.collection("members").doc(raw.memberId).get();
  const member = memberSnapshot.data() as
    | { userId?: unknown; membershipStatus?: unknown; networking?: Partial<NetworkingPreferences> }
    | undefined;
  if (!member || member.membershipStatus !== "active" || typeof member.userId !== "string") return null;

  const userSnapshot = await db.collection("users").doc(member.userId).get();
  const user = userSnapshot.data() as
    | { email?: unknown; memberId?: unknown; status?: unknown; role?: unknown }
    | undefined;
  if (
    !user ||
    typeof user.email !== "string" ||
    user.memberId !== raw.memberId ||
    user.status !== "active" ||
    (user.role !== "member" && user.role !== "admin")
  ) return null;


  const card = toSafePublicCard({ ...raw, avatarUrl: publicAvatarUrl(raw) });
  return {
    card,
    memberId: raw.memberId,
    ownerEmail: user.email,
    preferences: {
      messagesEnabled: member.networking?.messagesEnabled === true,
      emailNotificationsEnabled: member.networking?.emailNotificationsEnabled === true,
    },
  };
}

import "server-only";

import { cache } from "react";
import { buildMediaUrl, isValidSlug, toPublicCard, type CardAvatar, type PublicMemberCard } from "@c3/config";
import { getAdminFirestore } from "@/lib/events";

const MEMBER_CARDS_COLLECTION = "memberCards";

/** Esquemas que la web enlaza. El admin ya los exige al guardar; se revisa también al leer (defensa en profundidad). */
const SAFE_LINK_URL = /^(https:\/\/|mailto:|tel:)/;

/** Forma guardada: la tarjeta pública más la clave de la foto en R2 y el estado de publicación. */
type StoredCard = PublicMemberCard & { avatar?: CardAvatar | null };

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
    links: card.links.filter((link) => SAFE_LINK_URL.test(link.url)),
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
  return toSafePublicCard({ ...stored, avatarUrl: publicAvatarUrl(stored) });
}

/** generateMetadata y la página piden la misma tarjeta en una petición: se lee una vez. */
export const getPublishedCard = cache(readPublishedCard);

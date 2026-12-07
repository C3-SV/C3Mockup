import "server-only";

import { cache } from "react";
import { isValidSlug, toPublicCard, type PublicMemberCard } from "@c3/config";
import { getAdminFirestore } from "@/lib/events";

const MEMBER_CARDS_COLLECTION = "memberCards";

/**
 * Tarjeta publicada de memberCards/{slug} (id del documento = slug), o null (→ 404) si el slug no es válido, la
 * tarjeta no existe o no está publicada. Un fallo de Firestore no se captura: llega a error.tsx, no es un 404.
 *
 * Forma guardada: {slug, memberId, displayName, position, department, headline, bio, avatarUrl, links, appearance,
 * published, createdAt, updatedAt}. Solo sale el contrato público (toPublicCard): nunca el documento entero.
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

  return toPublicCard(data as PublicMemberCard);
}

/** generateMetadata y la página piden la misma tarjeta en una petición: se lee una vez. */
export const getPublishedCard = cache(readPublishedCard);

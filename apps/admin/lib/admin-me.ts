import { toPublicCard, validateCardEntries, type LineKey, type PublicMemberCard } from "@c3/config";
import { fetchAdminApi } from "./admin-api";
import { toCardEntryDraft, toCardEntryInput } from "./admin-members";
import type { CardEntryDraft, CardEntryInput, OwnCardView, OwnMemberView } from "./admin-types";

/**
 * Edición propia de la tarjeta (/mi-perfil). Solo lleva lo que el dueño puede cambiar: nombre de presentación,
 * titular, biografía, enlaces y acento. Cargo, área, publicación y foto tienen sus propios caminos.
 */
export type OwnCardDraft = {
  displayName: string;
  headline: string;
  bio: string;
  accent: LineKey;
  links: CardEntryDraft[];
};

/** Cuerpo de PATCH /api/me: exactamente los campos de OWNER_EDITABLE_FIELDS. */
export type OwnCardPayload = Omit<OwnCardDraft, "links"> & { links: CardEntryInput[] };

export function toOwnDraft(card: OwnCardView): OwnCardDraft {
  return {
    displayName: card.displayName,
    headline: card.headline,
    bio: card.bio,
    accent: card.appearance.accent,
    links: card.links.map(toCardEntryDraft),
  };
}

export function toOwnPayload(draft: OwnCardDraft): OwnCardPayload {
  return {
    displayName: draft.displayName.trim(),
    headline: draft.headline.trim(),
    bio: draft.bio.trim(),
    accent: draft.accent,
    links: draft.links.map(toCardEntryInput),
  };
}

/** Compara borradores completos: el orden de los enlaces también cuenta como cambio. */
export function isSameDraft(a: OwnCardDraft, b: OwnCardDraft): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Tarjeta de la vista previa: el borrador tal como quedaría publicado. Los enlaces pasan por el mismo validador que el
 * servidor; los que aún no validan (texto a medias) no salen. Sin nombre de presentación se muestra el completo.
 */
export function toPreviewCard(
  draft: OwnCardDraft,
  member: OwnMemberView,
  base: { slug: string; avatarUrl: string | null },
): PublicMemberCard {
  const links = draft.links.flatMap((row) => {
    const result = validateCardEntries([toCardEntryInput(row)]);
    return result.ok ? result.entries : [];
  });

  return toPublicCard({
    slug: base.slug,
    displayName: draft.displayName.trim() || member.fullName,
    position: member.position,
    department: member.department,
    headline: draft.headline.trim(),
    bio: draft.bio.trim(),
    avatarUrl: base.avatarUrl,
    links,
    appearance: { accent: draft.accent },
  });
}

/** Texto de un error para mostrarlo: el de la API ya viene en español. */
export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** Guarda los campos de texto, enlaces y acento. */
export async function saveOwnCard(token: string, draft: OwnCardDraft) {
  return fetchAdminApi<{ ok: true }>("/api/me", token, {
    method: "PATCH",
    body: JSON.stringify(toOwnPayload(draft)),
  });
}

/** Sube la foto ya reducida en el navegador. La guarda al instante; el servidor decide el nombre y la clave. */
export async function uploadOwnAvatar(token: string, image: Blob) {
  const form = new FormData();
  form.append("file", image, "foto");
  return fetchAdminApi<{ ok: true; avatarUrl: string | null }>("/api/me/avatar", token, {
    method: "POST",
    body: form,
  });
}

/** Retira la foto propia. Una URL externa de compatibilidad sigue visible: quien llama vuelve a leer la tarjeta. */
export async function removeOwnAvatar(token: string) {
  return fetchAdminApi<{ ok: true }>("/api/me/avatar", token, { method: "DELETE" });
}

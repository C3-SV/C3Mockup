import { DEFAULT_APPEARANCE, isCardAction, validateLinks, type CardEntry, type CardLink, type LinkType, type MembershipStatus } from "@c3/config";
import { fetchAdminApi } from "./admin-api";
import type {
  AdminMemberCreateInput,
  AdminMemberDetail,
  AdminMemberFields,
  AdminMemberListItem,
  AdminMemberUpdateInput,
  CardLinkDraft,
  CardLinkInput,
  CardEntryDraft,
  CardEntryInput,
  MemberDraft,
} from "./admin-types";
import { normalizeSearchText } from "./utils";

/** Sitio público: de aquí sale el enlace que se copia. Sin variable de entorno, el dominio de producción. */
export const PUBLIC_SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://c3.com.sv").replace(/\/+$/, "");

export const linkTypeLabels: Record<LinkType, string> = {
  email: "Correo",
  whatsapp: "WhatsApp",
  linkedin: "LinkedIn",
  instagram: "Instagram",
  github: "GitHub",
  website: "Sitio web",
  portfolio: "Portafolio",
  phone: "Teléfono",
  calendar: "Calendario",
  custom: "Otro",
};

export const membershipLabels: Record<MembershipStatus, string> = { active: "Activa", inactive: "Inactiva" };

export type MemberStatusFilter = "all" | MembershipStatus;

const LINK_ROW_ERROR = "Revisa tipo, etiqueta y dirección: solo https, correo o teléfono según el tipo.";

/** Prefijo que el servidor guarda; se quita al cargar para que el campo muestre lo que escribió el admin. */
const STORED_PREFIX: Partial<Record<LinkType, string>> = {
  email: "mailto:",
  phone: "tel:",
  whatsapp: "https://wa.me/",
};

/** Qué pide el campo de valor según el tipo de enlace. */
export function linkValueField(type: LinkType): { label: string; placeholder: string; hint?: string } {
  if (type === "email") return { label: "Correo del enlace", placeholder: "nombre@correo.com" };
  if (type === "phone" || type === "whatsapp") {
    return { label: "Número", placeholder: "+50370000000", hint: "Solo dígitos, con + opcional." };
  }
  return { label: "Dirección", placeholder: "https://…" };
}

export function publicMemberUrl(slug: string) {
  return `${PUBLIC_SITE_URL}/directorio/${slug}`;
}

export function toLinkDraft(link: CardLink): CardLinkDraft {
  const prefix = STORED_PREFIX[link.type];
  const value = prefix && link.url.startsWith(prefix) ? link.url.slice(prefix.length) : link.url;
  return { id: link.id, type: link.type, label: link.label, value, visible: link.visible };
}

export function toLinkInput(row: CardLinkDraft): CardLinkInput {
  return { id: row.id, type: row.type, label: row.label, url: row.value, visible: row.visible };
}

export function toCardEntryDraft(entry: CardEntry): CardEntryDraft {
  return isCardAction(entry) ? { ...entry } : toLinkDraft(entry);
}

export function toCardEntryInput(row: CardEntryDraft): CardEntryInput {
  return row.kind === "action" ? { ...row } : toLinkInput(row);
}

/** Error de una fila con las mismas reglas que el servidor (validateLinks). Null = fila válida. */
export function linkRowError(row: CardLinkDraft): string | null {
  return validateLinks([toLinkInput(row)]).ok ? null : LINK_ROW_ERROR;
}

export function cardEntryRowError(row: CardEntryDraft): string | null {
  return row.kind === "action" ? null : linkRowError(row);
}

export function toMemberDraft(member: AdminMemberDetail | null): MemberDraft {
  return {
    fullName: member?.fullName ?? "",
    email: member?.email ?? "",
    position: member?.position ?? "",
    department: member?.department ?? "",
    membershipStatus: member?.membershipStatus ?? "active",
    slug: member?.cardSlug ?? "",
    headline: member?.card.headline ?? "",
    bio: member?.card.bio ?? "",
    avatarUrl: member?.card.avatarUrl ?? "",
    accent: member?.card.appearance.accent ?? DEFAULT_APPEARANCE.accent,
    links: member?.card.links.map(toCardEntryDraft) ?? [],
  };
}

function toFields(draft: MemberDraft): AdminMemberFields {
  return {
    fullName: draft.fullName.trim(),
    position: draft.position.trim(),
    department: draft.department.trim(),
    membershipStatus: draft.membershipStatus,
    headline: draft.headline.trim(),
    bio: draft.bio.trim(),
    avatarUrl: draft.avatarUrl.trim(),
    links: draft.links.map(toCardEntryInput),
    accent: draft.accent,
  };
}

/** Alta: lleva slug y correo. No existe `published`: crear nunca publica. */
export function toCreatePayload(draft: MemberDraft): AdminMemberCreateInput {
  return { ...toFields(draft), slug: draft.slug.trim(), email: draft.email.trim() };
}

/** Edición: solo campos editables. Slug y correo no cambian aquí. */
export function toUpdatePayload(draft: MemberDraft): AdminMemberFields {
  return toFields(draft);
}

export function toListItem(member: AdminMemberDetail): AdminMemberListItem {
  return {
    id: member.id,
    fullName: member.fullName,
    department: member.department,
    position: member.position,
    membershipStatus: member.membershipStatus,
    email: member.email,
    cardSlug: member.cardSlug,
    published: member.card.published,
    avatarUrl: member.card.avatarUrl,
    linked: member.user?.linked ?? false,
  };
}

export type MemberPublishedFilter = "all" | "published" | "draft";

/** Búsqueda por nombre, correo, cargo o área; filtra por membresía, área exacta y publicación de la tarjeta. */
export function filterMembers(
  members: AdminMemberListItem[],
  search: string,
  status: MemberStatusFilter,
  department = "",
  published: MemberPublishedFilter = "all",
) {
  const query = normalizeSearchText(search);
  return members.filter(
    (member) =>
      (status === "all" || member.membershipStatus === status) &&
      (!department || member.department === department) &&
      (published === "all" || member.published === (published === "published")) &&
      (!query ||
        normalizeSearchText(`${member.fullName} ${member.email} ${member.position} ${member.department}`).includes(query)),
  );
}

export function memberInitials(fullName: string) {
  const initials = fullName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");
  return initials || "?";
}

export async function fetchMembers(token: string) {
  return fetchAdminApi<{ ok: true; members: AdminMemberListItem[] }>("/api/members", token);
}

export async function fetchMember(token: string, memberId: string) {
  return fetchAdminApi<{ ok: true; member: AdminMemberDetail }>(`/api/members/${encodeURIComponent(memberId)}`, token);
}

export async function createMember(token: string, payload: AdminMemberCreateInput) {
  return fetchAdminApi<{ ok: true; member: AdminMemberDetail }>("/api/members", token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateMember(token: string, memberId: string, payload: AdminMemberUpdateInput) {
  return fetchAdminApi<{ ok: true; member: AdminMemberDetail }>(`/api/members/${encodeURIComponent(memberId)}`, token, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

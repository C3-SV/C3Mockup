import { slugifyEventId } from "./admin-event";
import { lineKeys, type LineKey } from "./events";

// Límites del directorio: los validadores y la UI usan estos mismos valores.
export const MAX_LINKS = 12;
export const MAX_CARD_ENTRIES = MAX_LINKS + 2;
export const MAX_LABEL = 40;
export const MAX_URL = 500;
export const MAX_HEADLINE = 120;
export const MAX_BIO = 600;
export const MAX_NAME = 80;
export const MAX_CONNECTION_CONTACT = 300;
export const MAX_CONNECTION_MESSAGE = 500;
export const CONNECTION_CONSENT_VERSION = "2026-12-07-v1";

export const NETWORKING_LIMITS = {
  originWindowMs: 10 * 60 * 1000,
  messagesPerOriginAndCard: 3,
  messagesPerCardPerDay: 20,
  messagesPerDirectoryPerDay: 100,
  notificationsPerRecipientPerDay: 5,
  notificationsPerDirectoryPerDay: 50,
  retentionDays: 180,
  pageSize: 20,
} as const;

const MAX_LINK_ID = 40;
const MAX_EMAIL = 254;
const SLUG_MIN = 3;
const SLUG_MAX = 60;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// Solo caracteres seguros: el correo es id de documento y va dentro de mailto:.
const EMAIL_PATTERN = /^[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;
const PHONE_PATTERN = /^\+?\d{7,15}$/;

export const linkTypes = [
  "email",
  "whatsapp",
  "linkedin",
  "instagram",
  "github",
  "website",
  "portfolio",
  "phone",
  "calendar",
  "custom",
] as const;
export type LinkType = (typeof linkTypes)[number];

export const membershipStatuses = ["active", "inactive"] as const;
export type MembershipStatus = (typeof membershipStatuses)[number];

export type Role = "admin" | "member";
export type UserStatus = "active" | "inactive";

export type CardLink = {
  id: string;
  type: LinkType;
  label: string;
  url: string;
  visible: boolean;
};

export type CardActionKind = "save-contact" | "leave-message";
export type CardAction = { id: string; kind: "action"; action: CardActionKind; visible: boolean };
export type CardEntry = CardLink | CardAction;

export function isCardAction(entry: CardEntry): entry is CardAction {
  return "kind" in entry && entry.kind === "action";
}

export type NetworkingPreferences = {
  messagesEnabled: boolean;
  emailNotificationsEnabled: boolean;
};

export const DEFAULT_NETWORKING_PREFERENCES: NetworkingPreferences = {
  messagesEnabled: false,
  emailNotificationsEnabled: false,
};

/** Un solo tema: lo que cambia es el acento de la línea. Los documentos con `theme` se leen y se ignora ese campo. */
export type CardAppearance = {
  accent: LineKey;
};

export const DEFAULT_APPEARANCE: CardAppearance = { accent: "compite" };

/** Campos que el dueño puede cambiar desde su perfil. El área, la publicación y el rol de acceso son del admin. */
export const OWNER_EDITABLE_FIELDS = ["displayName", "position", "headline", "bio", "links", "accent"] as const;

/** Solo los campos presentes en la petición: nunca el registro entero. */
export type OwnerCardFields = {
  displayName?: string;
  position?: string;
  headline?: string;
  bio?: string;
  links?: CardEntry[];
  accent?: LineKey;
};

export type OwnerCardResult = { ok: true; fields: OwnerCardFields } | { ok: false; errors: string[] };

/** Único contrato que sale al navegador: sin correo de acceso, UID, rol ni memberId. */
export type PublicMemberCard = {
  slug: string;
  displayName: string;
  position: string;
  department: string;
  headline: string;
  bio: string;
  avatarUrl: string | null;
  links: CardEntry[];
  appearance: CardAppearance;
};

export type MemberInput = {
  fullName: string;
  email: string | null;
  position: string;
  department: string;
  membershipStatus: MembershipStatus;
  headline: string;
  bio: string;
  avatarUrl: string | null;
  links: CardEntry[];
  appearance: CardAppearance;
};

export type LinksResult = { ok: true; links: CardLink[] } | { ok: false; errors: string[] };
export type CardEntriesResult = { ok: true; entries: CardEntry[] } | { ok: false; errors: string[] };
export type MemberResult = { ok: true; member: MemberInput } | { ok: false; errors: string[] };

/** Correo en forma canónica (minúsculas, sin espacios) o null si no es un correo simple válido. */
export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const email = value.trim().toLowerCase();
  return email.length <= MAX_EMAIL && EMAIL_PATTERN.test(email) ? email : null;
}

/** Slug a partir del nombre, con el mismo criterio que los ids de evento. Puede quedar corto o vacío: ver isValidSlug. */
export function slugify(name: string): string {
  return slugifyEventId(name).slice(0, SLUG_MAX).replace(/-+$/, "");
}

export function isValidSlug(value: string): boolean {
  return value.length >= SLUG_MIN && value.length <= SLUG_MAX && SLUG_PATTERN.test(value);
}

/**
 * Valida la lista de enlaces y conserva su orden. Solo https para web, mailto: para correo y tel: o wa.me para
 * teléfono; cualquier otro esquema (javascript:, data:, http:…) se rechaza.
 */
export function validateLinks(input: unknown): LinksResult {
  if (!Array.isArray(input)) {
    return { ok: false, errors: ["Los enlaces deben ser una lista."] };
  }
  if (input.length > MAX_LINKS) {
    return { ok: false, errors: [`Máximo ${MAX_LINKS} enlaces.`] };
  }

  const links: CardLink[] = [];
  const errors: string[] = [];
  input.forEach((entry, index) => {
    const link = validateLink(entry);
    if (link) {
      links.push(link);
    } else {
      errors.push(`Enlace ${index + 1} no válido: revisa tipo, etiqueta, URL y visibilidad.`);
    }
  });
  return errors.length > 0 ? { ok: false, errors } : { ok: true, links };
}

/** Valida el orden mixto de enlaces externos y acciones del sistema. Las acciones no admiten URL ni etiqueta editable. */
export function validateCardEntries(input: unknown): CardEntriesResult {
  if (!Array.isArray(input) || input.length > MAX_CARD_ENTRIES) {
    return { ok: false, errors: [`La lista debe tener como máximo ${MAX_CARD_ENTRIES} elementos.`] };
  }

  const entries: CardEntry[] = [];
  const ids = new Set<string>();
  const actions = new Set<CardActionKind>();
  const errors: string[] = [];

  input.forEach((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      errors.push(`Elemento ${index + 1} no válido.`);
      return;
    }

    const value = entry as Record<string, unknown>;
    if (value.kind === "action") {
      const allowedKeys = ["id", "kind", "action", "visible"];
      const id = typeof value.id === "string" ? value.id.trim() : "";
      const action = value.action === "save-contact" || value.action === "leave-message" ? value.action : null;
      if (
        Object.keys(value).some((key) => !allowedKeys.includes(key)) ||
        !id || id.length > MAX_LINK_ID ||
        !action ||
        typeof value.visible !== "boolean" ||
        ids.has(id) ||
        actions.has(action)
      ) {
        errors.push(`Acción ${index + 1} no válida o duplicada.`);
        return;
      }
      ids.add(id);
      actions.add(action);
      entries.push({ id, kind: "action", action, visible: value.visible });
      return;
    }

    const link = validateLink(entry);
    if (!link || ids.has(link.id)) {
      errors.push(`Enlace ${index + 1} no válido o duplicado: revisa tipo, etiqueta, URL y visibilidad.`);
      return;
    }
    ids.add(link.id);
    entries.push(link);
  });

  const linksCount = entries.filter((entry) => !isCardAction(entry)).length;
  if (linksCount > MAX_LINKS) errors.push(`Máximo ${MAX_LINKS} enlaces.`);
  return errors.length > 0 ? { ok: false, errors } : { ok: true, entries };
}

/** Valida y normaliza el alta o edición de un miembro desde el admin. */
export function validateMemberInput(input: unknown): MemberResult {
  if (!input || typeof input !== "object") {
    return { ok: false, errors: ["Datos del miembro no válidos."] };
  }
  const data = input as Record<string, unknown>;
  const errors: string[] = [];

  const fullName = readText(data.fullName, MAX_NAME, true);
  if (fullName === null) errors.push(`Nombre completo: obligatorio, máximo ${MAX_NAME} caracteres.`);

  const position = readText(data.position, MAX_NAME, true);
  if (position === null) errors.push(`Cargo: obligatorio, máximo ${MAX_NAME} caracteres.`);

  const department = readText(data.department, MAX_NAME, true);
  if (department === null) errors.push(`Departamento: obligatorio, máximo ${MAX_NAME} caracteres.`);

  const headline = readText(data.headline, MAX_HEADLINE, false);
  if (headline === null) errors.push(`Titular: máximo ${MAX_HEADLINE} caracteres.`);

  const bio = readText(data.bio, MAX_BIO, false);
  if (bio === null) errors.push(`Biografía: máximo ${MAX_BIO} caracteres.`);

  const email = isBlank(data.email) ? null : normalizeEmail(data.email);
  if (!isBlank(data.email) && email === null) errors.push("Correo: no es una dirección válida.");

  const avatarUrl = isBlank(data.avatarUrl) ? null : normalizeHttpsUrl(data.avatarUrl);
  if (!isBlank(data.avatarUrl) && avatarUrl === null) errors.push("Foto: debe ser una URL https válida.");

  const membershipStatus = membershipStatuses.find((status) => status === data.membershipStatus);
  if (membershipStatus === undefined) errors.push("Estado de membresía no válido.");

  const accent = isBlank(data.accent) ? DEFAULT_APPEARANCE.accent : lineKeys.find((key) => key === data.accent);
  if (accent === undefined) errors.push("Color de acento no válido: compite, crea o conecta.");

  const links = validateCardEntries(data.links ?? []);
  if (!links.ok) errors.push(...links.errors);

  // Los null de abajo solo sirven para estrechar los tipos: si algo falló, `errors` ya tiene el motivo.
  if (
    errors.length > 0 ||
    fullName === null ||
    position === null ||
    department === null ||
    headline === null ||
    bio === null ||
    membershipStatus === undefined ||
    accent === undefined ||
    !links.ok
  ) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    member: {
      fullName,
      email,
      position,
      department,
      membershipStatus,
      headline,
      bio,
      avatarUrl,
      links: links.entries,
      appearance: { accent },
    },
  };
}

/**
 * Edición propia de la tarjeta (PATCH de /api/me). Rechaza cualquier campo fuera de OWNER_EDITABLE_FIELDS y reutiliza
 * los validadores del admin. A diferencia del alta, un acento vacío es error: no se sustituye en silencio por el por defecto.
 */
export function validateOwnerCardInput(input: unknown): OwnerCardResult {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, errors: ["Datos de la tarjeta no válidos."] };
  }
  const data = input as Record<string, unknown>;
  const errors: string[] = [];
  const fields: OwnerCardFields = {};

  if (Object.keys(data).some((key) => !(OWNER_EDITABLE_FIELDS as readonly string[]).includes(key))) {
    errors.push("Campo no permitido");
  }
  if (data.displayName !== undefined) {
    const displayName = readText(data.displayName, MAX_NAME, true);
    if (displayName === null) errors.push(`Nombre de presentación: obligatorio, máximo ${MAX_NAME} caracteres.`);
    else fields.displayName = displayName;
  }
  if (data.position !== undefined) {
    const position = readText(data.position, MAX_NAME, true);
    if (position === null) errors.push(`Cargo: obligatorio, máximo ${MAX_NAME} caracteres.`);
    else fields.position = position;
  }
  if (data.headline !== undefined) {
    const headline = readText(data.headline, MAX_HEADLINE, false);
    if (headline === null) errors.push(`Titular: máximo ${MAX_HEADLINE} caracteres.`);
    else fields.headline = headline;
  }
  if (data.bio !== undefined) {
    const bio = readText(data.bio, MAX_BIO, false);
    if (bio === null) errors.push(`Biografía: máximo ${MAX_BIO} caracteres.`);
    else fields.bio = bio;
  }
  if (data.links !== undefined) {
    const links = validateCardEntries(data.links);
    if (links.ok) fields.links = links.entries;
    else errors.push(...links.errors);
  }
  if (data.accent !== undefined) {
    const accent = lineKeys.find((key) => key === data.accent);
    if (accent === undefined) errors.push("Color de acento no válido: compite, crea o conecta.");
    else fields.accent = accent;
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, fields };
}

/** Proyección pública: solo campos del contrato y solo enlaces visibles. Nunca copia el resto del registro. */
export function toPublicCard(card: PublicMemberCard): PublicMemberCard {
  return {
    slug: card.slug,
    displayName: card.displayName,
    position: card.position,
    department: card.department,
    headline: card.headline,
    bio: card.bio,
    avatarUrl: card.avatarUrl,
    links: card.links.filter((link) => link.visible),
    appearance: { accent: card.appearance.accent },
  };
}

const isBlank = (value: unknown) => value === undefined || value === null || value === "";

const isLinkType = (value: unknown): value is LinkType =>
  typeof value === "string" && (linkTypes as readonly string[]).includes(value);

/** Texto recortado. Obligatorio: no vacío. Opcional: ausente vale "". Null si no cumple. */
export function readText(value: unknown, max: number, required: boolean): string | null {
  if (isBlank(value)) {
    return required ? null : "";
  }
  if (typeof value !== "string") {
    return null;
  }
  const text = value.trim();
  if (text.length > max || (required && text.length === 0)) {
    return null;
  }
  return text;
}

function validateLink(entry: unknown): CardLink | null {
  if (!entry || typeof entry !== "object") {
    return null;
  }
  const { id, type, label, url, visible } = entry as Record<string, unknown>;
  const cleanId = typeof id === "string" ? id.trim() : "";
  const cleanLabel = typeof label === "string" ? label.trim() : "";
  if (
    !cleanId ||
    cleanId.length > MAX_LINK_ID ||
    !isLinkType(type) ||
    !cleanLabel ||
    cleanLabel.length > MAX_LABEL ||
    typeof visible !== "boolean"
  ) {
    return null;
  }

  const href = toHref(type, url);
  return href === null ? null : { id: cleanId, type, label: cleanLabel, url: href, visible };
}

/** Lo que escribe el admin se convierte en el enlace que se guarda, según el tipo. */
function toHref(type: LinkType, value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const text = value.trim();

  if (type === "email") {
    const email = normalizeEmail(text);
    return email === null ? null : `mailto:${email}`;
  }
  if (type === "phone" || type === "whatsapp") {
    if (!PHONE_PATTERN.test(text)) {
      return null;
    }
    return type === "phone" ? `tel:${text}` : `https://wa.me/${text.replace(/^\+/, "")}`;
  }
  return normalizeHttpsUrl(text);
}

/** https absoluta sin credenciales, dentro de MAX_URL. Devuelve la forma normalizada del navegador o null. */
export function normalizeHttpsUrl(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    return null;
  }
  const valid =
    parsed.protocol === "https:" &&
    parsed.hostname !== "" &&
    !parsed.username &&
    !parsed.password &&
    parsed.href.length <= MAX_URL;
  return valid ? parsed.href : null;
}

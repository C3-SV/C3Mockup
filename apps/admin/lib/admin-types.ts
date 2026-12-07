import type { ComponentType } from "react";
import type {
  AdminEventRecord,
  EventAgendaStatus,
  EventModality,
  EventPagePublication,
  EventStatus,
  ExperienceKind,
  LineKey,
  LinkType,
  MembershipStatus,
  PublicMemberCard,
  Role,
  UserStatus,
} from "@c3/config";

/** Logística de la ficha (H9) como texto de formulario; buildPagePayload la convierte al contrato. Vacío = no enviar. */
export type EventLogisticsDraft = {
  venue: string;
  street: string;
  locality: string;
  region: string;
  country: string;
  startTime: string;
  endTime: string;
  organizerName: string;
  organizerUrl: string;
  /** Una persona por línea. */
  speakers: string;
  offerPrice: string;
  offerUrl: string;
  registrationOpensOn: string;
  agendaStatus: EventAgendaStatus | "";
};

/** Identidad de /api/session y /api/me. El rol decide a qué pantallas llega: solo `admin` entra al panel. */
export type AdminSession = {
  email: string;
  name: string;
  picture?: string;
  role: Role;
  /** Miembro vinculado a la cuenta; null mientras no tenga tarjeta. */
  memberId: string | null;
};

/** Usuario tal como lo devuelve /api/users (sin UID). `id` es el correo normalizado. */
export type AdminUser = {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  status: UserStatus;
  linked: boolean;
  memberId: string | null;
  roleUpdatedAt: string | null;
};

export type AdminUserCreateInput = { email: string; role: Role; displayName?: string };
export type AdminUserUpdateInput = { role?: Role; status?: UserStatus; displayName?: string };

/** Fila de GET /api/members. Sin UID: `linked` dice si la cuenta ya entró alguna vez. */
export type AdminMemberListItem = {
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

/** Tarjeta completa del detalle: lo público más su estado de publicación. Los enlaces están como se guardaron (href). */
export type AdminMemberCard = PublicMemberCard & {
  memberId: string;
  published: boolean;
  createdAt: string;
  updatedAt: string;
};

/** Detalle de GET y de las respuestas de alta y edición en /api/members. */
export type AdminMemberDetail = {
  id: string;
  fullName: string;
  department: string;
  position: string;
  membershipStatus: MembershipStatus;
  email: string;
  cardSlug: string;
  card: AdminMemberCard;
  user: { role: Role; status: UserStatus; linked: boolean } | null;
};

/** Fila del editor de enlaces. `value` es lo que escribe el admin: un correo, un número o un enlace https. */
export type CardLinkDraft = { id: string; type: LinkType; label: string; value: string; visible: boolean };

/** Enlace tal como lo recibe la API: `url` es el valor escrito; el servidor lo convierte en href (mailto:, tel:…). */
export type CardLinkInput = { id: string; type: LinkType; label: string; url: string; visible: boolean };

/** Campos que alta y edición comparten. Sin slug, correo ni published: cada uno tiene su propia regla. */
export type AdminMemberFields = {
  fullName: string;
  position: string;
  department: string;
  membershipStatus: MembershipStatus;
  headline: string;
  bio: string;
  avatarUrl: string;
  links: CardLinkInput[];
  accent: LineKey;
};

export type AdminMemberCreateInput = AdminMemberFields & { slug: string; email: string };
/** Edición de campos (sin slug ni correo) o cambio de publicación solo. */
export type AdminMemberUpdateInput = AdminMemberFields | { published: boolean };

/** Borrador del formulario de miembro: texto y filas de enlaces, sin convertir todavía. */
export type MemberDraft = {
  fullName: string;
  email: string;
  position: string;
  department: string;
  membershipStatus: MembershipStatus;
  slug: string;
  headline: string;
  bio: string;
  avatarUrl: string;
  accent: LineKey;
  links: CardLinkDraft[];
};

export type AdminFeedbackKind = "idle" | "success" | "warning" | "error";

export type AdminFeedback = {
  kind: AdminFeedbackKind;
  text: string;
};

export type AdminNavigationItem = {
  id: string;
  label: string;
  href: string;
  icon: ComponentType<{ className?: string }>;
};

/**
 * Borrador de la ficha por edición. Misma forma que EventPage, con los campos opcionales como texto (vacío =
 * ausente) y la confirmación de derechos como booleano, porque un formulario necesita poder dejarla sin marcar.
 * buildEventPayload es el único paso de borrador a payload; el servidor sigue siendo la autoridad de validación.
 */
export type EventMemoryResultDraft = { label: string; value: string; context: string; evidenceUrl: string };
export type EventMemoryOutputDraft = { title: string; description: string; url: string };
export type EventPageImageDraft = { url: string; alt: string; caption: string; rightsConfirmed: boolean };

export type EventMemoryDraft = {
  publication: EventPagePublication;
  summary: string[];
  learnings: string[];
  results: EventMemoryResultDraft[];
  outputs: EventMemoryOutputDraft[];
};

export type EventPageDraft = {
  slug: string;
  publication: EventPagePublication;
  overview: string[];
  audience: string;
  requirements: string[];
  modality: EventModality | "";
  location: string;
  logistics: EventLogisticsDraft;
  participation: { label: string; url: string };
  resources: { title: string; url: string }[];
  /** Fotos de la ficha (ADR-0018): no dependen de la memoria ni de que la edición haya terminado. */
  gallery: EventPageImageDraft[];
  /**
   * undefined: sin memoria (no se envía); objeto: se envía completa; null: el editor la quitó y el payload lleva
   * `memory: null`, la única forma de borrarla (omitirla la conserva).
   */
  memory?: EventMemoryDraft | null;
};

export type EventDraft = {
  id: string;
  title: string;
  description: string;
  cta: string;
  href: string;
  external: boolean;
  featured: boolean;
  /** Orden en el destacado rotativo. Texto del campo: vacío = sin orden (se ordena por fecha). */
  featuredOrder: string;
  eventDate: string;
  eventDateEnd: string;
  status: EventStatus;
  /** Tipo de experiencia. Vacío = sin tipo (ícono genérico). */
  kind: ExperienceKind | "";
  lines: LineKey[];
  /** Portada por enlace https (como las fotos de la galería). Vacía = sin portada. Va con texto alternativo. */
  coverUrl: string;
  coverAlt: string;
  /** Origen no se edita aquí: viaja intacto en la ida y vuelta. */
  source?: string;
  /** Ficha por edición. undefined = el evento no tiene ficha y el formulario no la envía. */
  page?: EventPageDraft;
  createdAt?: string;
  updatedAt?: string;
};

export type EventFiltersState = {
  search: string;
  status: "all" | EventStatus;
  line: "all" | LineKey;
  featured: boolean;
};

export type AdminStats = {
  total: number;
  upcoming: number;
  openRegistrations: number;
  featured: number;
};

/** Registro del panel: la ficha lleva borradores y derechos (EventPage), no la proyección pública. */
export type { AdminEventRecord };

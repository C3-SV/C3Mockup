import type { AdminEventRecord, EventPageErrors } from "@c3/config";
import type { DirectoryCardFooter } from "@c3/ui/directory";
import type {
  AdminSession,
  AdminUser,
  AdminUserCreateInput,
  AdminUserUpdateInput,
  OwnCardView,
  OwnMemberView,
} from "./admin-types";

type ApiResponse<T> = {
  ok: boolean;
  message?: string;
  errors?: unknown;
} & T;

/** Resultado de pedir al sitio que refresque sus páginas tras un cambio (lib/revalidate-site.ts). */
export type SiteRevalidationStatus = { ok: boolean; skipped?: boolean; paths?: string[]; message?: string; status?: number };

/**
 * Aviso cuando el cambio quedó guardado pero el sitio aún no se refrescó. El guardado sigue confirmado: solo falta
 * que el sitio público lo muestre, lo que ocurre solo en cuanto vence la caché de las fichas (60 s).
 */
export const REFRESH_PENDING_MESSAGE =
  "Los cambios quedaron guardados, pero no pudimos pedir al sitio que se refresque ahora. El sitio público los mostrará solo en aproximadamente un minuto.";

/** Marca opcional que el proveedor añade al resultado de un guardado o borrado cuyo refresco quedó pendiente. */
export type RefreshPending = { refreshPending?: boolean };

/**
 * ¿Quedó pendiente el refresco del sitio? Solo se da por hecho cuando el webhook confirmó (ok y no omitido). Un
 * fallo, un webhook sin configurar o una respuesta sin datos de revalidación cuentan como pendiente: nunca se
 * afirma un refresco que no consta.
 */
export function getRefreshPending(response: { revalidation?: SiteRevalidationStatus }): boolean {
  const status = response.revalidation;
  return !(status && status.ok === true && status.skipped !== true);
}

/**
 * Error de la API del panel. Conserva el estado HTTP (400 datos inválidos, 409 slug o id ocupado) y los errores por
 * campo del cuerpo (`errors`, p. ej. «memory.results.0.value»), para que el formulario los muestre junto a cada control.
 */
export class AdminApiError extends Error {
  readonly status: number;
  readonly errors: EventPageErrors;

  constructor(message: string, status: number, errors: EventPageErrors = {}) {
    super(message);
    this.name = "AdminApiError";
    this.status = status;
    this.errors = errors;
  }
}

/** Solo se aceptan pares clave → texto: el cuerpo viene de la red y no se confía en su forma. */
function readFieldErrors(value: unknown): EventPageErrors {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
}

async function readJson<T>(response: Response): Promise<T> {
  const data = (await response.json().catch(() => null)) as T | null;

  if (!data) {
    throw new Error("No se pudo leer la respuesta del servidor.");
  }

  return data;
}

export async function fetchAdminApi<T>(
  path: string,
  token: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(path, {
    ...init,
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${token}`,
      // Un FormData lleva su propio boundary de multipart: no se le pone Content-Type JSON.
      ...(init.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(init.headers ?? {}),
    },
  });

  const data = await readJson<ApiResponse<T>>(response);

  if (!response.ok || data.ok === false) {
    throw new AdminApiError(
      data.message || `Request failed with ${response.status}.`,
      response.status,
      readFieldErrors(data.errors),
    );
  }

  return data as T;
}

export async function fetchAdminSession(token: string) {
  return fetchAdminApi<{ ok: true; user: AdminSession }>("/api/session", token);
}

/** Identidad del llamante (cualquier rol) y, si tiene ficha, su miembro y su tarjeta. La usa /mi-perfil. */
export async function fetchMe(token: string) {
  return fetchAdminApi<{
    ok: true;
    user: AdminSession;
    member: OwnMemberView | null;
    card: OwnCardView | null;
    /** Pie público de la tarjeta, para la vista previa. */
    footer?: DirectoryCardFooter;
  }>("/api/me", token);
}

export type OwnConnectionView = {
  id: string;
  contactInformation: string;
  message: string;
  createdAt: string;
  readAt: string | null;
};

export async function fetchOwnConnections(token: string, cursor?: string) {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  return fetchAdminApi<{ ok: true; messages: OwnConnectionView[]; nextCursor: string | null }>(`/api/me/connections${query}`, token);
}

export async function markOwnConnectionReadApi(token: string, id: string) {
  return fetchAdminApi<{ ok: true }>(`/api/me/connections/${encodeURIComponent(id)}`, token, {
    method: "PATCH", body: JSON.stringify({ action: "read" }),
  });
}

export async function deleteOwnConnectionApi(token: string, id: string) {
  return fetchAdminApi<{ ok: true }>(`/api/me/connections/${encodeURIComponent(id)}`, token, { method: "DELETE" });
}

export async function fetchAdminUsers(token: string) {
  return fetchAdminApi<{ ok: true; users: AdminUser[] }>("/api/users", token);
}

export async function createAdminUser(token: string, payload: AdminUserCreateInput) {
  return fetchAdminApi<{ ok: true; user: AdminUser }>("/api/users", token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateAdminUser(token: string, userId: string, payload: AdminUserUpdateInput) {
  return fetchAdminApi<{ ok: true; user: AdminUser }>(`/api/users/${encodeURIComponent(userId)}`, token, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function fetchAdminEvents(token: string) {
  return fetchAdminApi<{ ok: true; events: AdminEventRecord[] }>("/api/events", token);
}

export async function fetchAdminEvent(token: string, eventId: string) {
  return fetchAdminApi<{ ok: true; event: AdminEventRecord }>(
    `/api/events/${encodeURIComponent(eventId)}`,
    token,
  );
}

export async function createAdminEvent(token: string, payload: unknown) {
  return fetchAdminApi<{ ok: true; event: AdminEventRecord; revalidation?: SiteRevalidationStatus }>("/api/events", token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateAdminEvent(token: string, eventId: string, payload: unknown) {
  return fetchAdminApi<{ ok: true; event: AdminEventRecord; revalidation?: SiteRevalidationStatus }>(
    `/api/events/${encodeURIComponent(eventId)}`,
    token,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export async function deleteAdminEvent(token: string, eventId: string) {
  return fetchAdminApi<{ ok: true; revalidation?: SiteRevalidationStatus }>(`/api/events/${encodeURIComponent(eventId)}`, token, {
    method: "DELETE",
  });
}

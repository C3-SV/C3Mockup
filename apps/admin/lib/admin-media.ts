import { fetchAdminApi } from "./admin-api";
import type { FooterDraft } from "./admin-footer";

/** Pie tal como lo devuelve el servidor: la imagen ya es una URL pública, nunca la clave interna. */
export type DirectoryFooterView = FooterDraft & { imageUrl: string | null };

/** Uso del bucket de medios (GET /api/storage). Mide R2, no la cuenta de Cloudflare. */
export type StorageReport = {
  bytes: number;
  objects: number;
  budgetBytes: number;
  percent: number;
  state: "ok" | "warning" | "blocked";
};

/** La imagen viaja como el campo `file` del formulario: el servidor no acepta ningún otro. */
function imageForm(image: Blob): FormData {
  const body = new FormData();
  body.append("file", image, "imagen");
  return body;
}

export async function fetchStorageReport(token: string) {
  return fetchAdminApi<{ ok: true } & StorageReport>("/api/storage", token);
}

export async function fetchDirectoryFooter(token: string) {
  return fetchAdminApi<{ ok: true; footer: DirectoryFooterView }>("/api/settings/directory-footer", token);
}

export async function saveDirectoryFooter(token: string, draft: FooterDraft) {
  return fetchAdminApi<{ ok: true; footer: DirectoryFooterView }>("/api/settings/directory-footer", token, {
    method: "PUT",
    body: JSON.stringify(draft),
  });
}

export async function uploadDirectoryFooterImage(token: string, image: Blob) {
  return fetchAdminApi<{ ok: true; footer: DirectoryFooterView }>("/api/settings/directory-footer/image", token, {
    method: "POST",
    body: imageForm(image),
  });
}

export async function removeDirectoryFooterImage(token: string) {
  return fetchAdminApi<{ ok: true; footer: DirectoryFooterView }>("/api/settings/directory-footer/image", token, {
    method: "DELETE",
  });
}

/** Sube la foto propia de un miembro. Devuelve la URL pública que el servidor resuelve (null si no hay base configurada). */
export async function uploadMemberPhoto(token: string, memberId: string, image: Blob) {
  return fetchAdminApi<{ ok: true; avatarUrl: string | null }>(`/api/members/${encodeURIComponent(memberId)}/avatar`, token, {
    method: "POST",
    body: imageForm(image),
  });
}

export async function removeMemberPhoto(token: string, memberId: string) {
  return fetchAdminApi<{ ok: true }>(`/api/members/${encodeURIComponent(memberId)}/avatar`, token, { method: "DELETE" });
}

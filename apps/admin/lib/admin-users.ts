import type { Role, UserStatus } from "@c3/config";
import type { AdminUser } from "./admin-types";

export const roleLabels: Record<Role, string> = { admin: "Administrador", member: "Miembro" };
export const statusLabels: Record<UserStatus, string> = { active: "Activo", inactive: "Inactivo" };

function normalizeText(value: string) {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

/** Búsqueda por nombre o correo, sin distinguir mayúsculas ni tildes. */
export function filterUsers(users: AdminUser[], search: string) {
  const query = normalizeText(search);
  if (!query) {
    return users;
  }

  return users.filter((user) => normalizeText(`${user.displayName} ${user.email}`).includes(query));
}

/** Orden de la lista: por nombre, o por correo si no tiene nombre. */
export function compareUsers(a: AdminUser, b: AdminUser) {
  return (a.displayName || a.email).localeCompare(b.displayName || b.email, "es");
}

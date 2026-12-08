import { FiCalendar, FiGrid, FiLayout, FiUser, FiUsers } from "react-icons/fi";
import type { Role } from "@c3/config";
import type { AdminNavigationItem } from "./admin-types";

type AdminModule = AdminNavigationItem & {
  /** Solo para el rol admin. Sin esta marca, el módulo aparece para cualquier sesión que llegue al panel. */
  adminOnly?: true;
};

export const adminModules: AdminModule[] = [
  {
    id: "dashboard",
    label: "Dashboard",
    href: "/admin",
    icon: FiGrid,
  },
  {
    id: "events",
    label: "Eventos",
    href: "/admin/events",
    icon: FiCalendar,
  },
  {
    id: "members",
    label: "Miembros",
    href: "/admin/members",
    icon: FiUser,
  },
  {
    id: "users",
    label: "Usuarios",
    href: "/admin/users",
    icon: FiUsers,
  },
  {
    id: "directory-footer",
    label: "Footer de tarjetas",
    href: "/admin/settings/footer",
    icon: FiLayout,
    adminOnly: true,
  },
];

/** Módulos que ve un rol. AdminOnly ya saca a los miembros del panel; esto evita mostrar un enlace de más. */
export function navigationFor(role: Role): AdminNavigationItem[] {
  return adminModules.filter((item) => !item.adminOnly || role === "admin");
}

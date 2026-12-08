import { FiCalendar, FiGrid, FiLayout, FiMessageSquare, FiUser, FiUserCheck, FiUsers } from "react-icons/fi";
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
    adminOnly: true,
  },
  {
    id: "events",
    label: "Eventos",
    href: "/admin/events",
    icon: FiCalendar,
    adminOnly: true,
  },
  {
    id: "members",
    label: "Miembros",
    href: "/admin/members",
    icon: FiUser,
    adminOnly: true,
  },
  {
    id: "users",
    label: "Usuarios",
    href: "/admin/users",
    icon: FiUsers,
    adminOnly: true,
  },
  {
    id: "directory-footer",
    label: "Footer de tarjetas",
    href: "/admin/settings/footer",
    icon: FiLayout,
    adminOnly: true,
  },
  {
    id: "my-profile",
    label: "Mi perfil",
    href: "/mi-perfil",
    icon: FiUserCheck,
  },
  {
    id: "my-connections",
    label: "Mis conexiones",
    href: "/mi-perfil/conexiones",
    icon: FiMessageSquare,
  },
];

/** Módulos que ve un rol. AdminOnly ya saca a los miembros del panel; esto evita mostrar un enlace de más. */
export function navigationFor(role: Role): AdminNavigationItem[] {
  return adminModules.filter((item) => !item.adminOnly || role === "admin");
}

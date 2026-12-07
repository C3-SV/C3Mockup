import { FiCalendar, FiGrid, FiUser, FiUsers } from "react-icons/fi";
import type { AdminNavigationItem } from "./admin-types";

export const adminModules: AdminNavigationItem[] = [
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
];

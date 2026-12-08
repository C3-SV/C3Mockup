import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SessionShell } from "@/components/admin-app";
import { AdminAuthGate } from "@/components/admin-auth-gate";
import { AdminProvider } from "@/components/admin-provider";

export const metadata: Metadata = {
  title: "Mi perfil · C3",
  robots: {
    index: false,
    follow: false,
  },
};

// Cualquier cuenta autorizada (admin o miembro) llega aquí; sin sesión válida, la pantalla de acceso.
export default function MiPerfilLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <AdminProvider>
      <AdminAuthGate>
        <SessionShell>{children}</SessionShell>
      </AdminAuthGate>
    </AdminProvider>
  );
}

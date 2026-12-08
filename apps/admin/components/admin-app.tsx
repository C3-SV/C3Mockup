"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAdminData } from "./admin-provider";
import { AdminShell } from "./admin-shell";
import { AdminAuthGate } from "./admin-auth-gate";
import { InlineFeedback, LoadingSkeleton } from "./admin-primitives";

function ShellLoading() {
  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10" aria-hidden="true">
      <LoadingSkeleton className="h-5 w-40" />
    </div>
  );
}

/** Menú lateral y barra superior para cualquier sesión; el menú ya filtra los módulos por rol. */
export function SessionShell({ children }: { children: ReactNode }) {
  const { session, feedback, signOut } = useAdminData();

  if (!session) {
    return <ShellLoading />;
  }

  return (
    <AdminShell session={session} onSignOut={signOut}>
      {feedback.kind !== "idle" && feedback.text ? (
        <div className="px-4 pt-6 sm:px-6 lg:px-8">
          <InlineFeedback feedback={feedback} />
        </div>
      ) : null}
      {children}
    </AdminShell>
  );
}

/** Solo el rol admin ve el panel. Un miembro va a su perfil y, mientras tanto, no se muestra nada del panel. */
function AdminOnly({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { session } = useAdminData();
  const isMember = session !== null && session.role !== "admin";

  useEffect(() => {
    if (isMember) {
      router.replace("/mi-perfil");
    }
  }, [isMember, router]);

  if (!session || isMember) {
    return <ShellLoading />;
  }

  return <SessionShell>{children}</SessionShell>;
}

export function AdminApp({ children }: { children: ReactNode }) {
  return (
    <AdminAuthGate>
      <AdminOnly>{children}</AdminOnly>
    </AdminAuthGate>
  );
}

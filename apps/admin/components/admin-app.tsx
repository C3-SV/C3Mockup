"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAdminData } from "./admin-provider";
import { AdminShell } from "./admin-shell";
import { AdminAuthGate } from "./admin-auth-gate";
import { InlineFeedback, LoadingSkeleton } from "./admin-primitives";

/** Solo el rol admin ve el panel. Un miembro va a su perfil y, mientras tanto, no se muestra nada del panel. */
function AdminOnly({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { session, feedback, signOut } = useAdminData();
  const isMember = session !== null && session.role !== "admin";

  useEffect(() => {
    if (isMember) {
      router.replace("/mi-perfil");
    }
  }, [isMember, router]);

  if (!session || isMember) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4 py-10" aria-hidden="true">
        <LoadingSkeleton className="h-5 w-40" />
      </div>
    );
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

export function AdminApp({ children }: { children: ReactNode }) {
  return (
    <AdminAuthGate>
      <AdminOnly>{children}</AdminOnly>
    </AdminAuthGate>
  );
}

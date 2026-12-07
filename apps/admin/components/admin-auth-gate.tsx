"use client";

import type { ReactNode } from "react";
import { FiAlertCircle, FiLogIn, FiLogOut } from "react-icons/fi";
import { Button, Card } from "@c3/ui";
import type { AdminFeedback } from "@/lib/admin-types";
import { useAdminData } from "./admin-provider";
import { InlineFeedback, LoadingSkeleton } from "./admin-primitives";

/** Pantallas previas a la sesión (configuración, carga, acceso). Las comparten /admin y /mi-perfil. */

function CenteredScreen({ children }: { children: ReactNode }) {
  return <div className="flex min-h-screen items-center justify-center px-4 py-10">{children}</div>;
}

function C3Mark() {
  return (
    <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-brand text-sm font-bold text-white">
      C3
    </span>
  );
}

function ConfigMissingScreen() {
  return (
    <CenteredScreen>
      <Card className="w-full max-w-md space-y-3 p-6">
        <div className="flex items-center gap-2 text-danger">
          <FiAlertCircle aria-hidden="true" />
          <h1 className="text-base font-semibold text-ink">Falta configurar Firebase</h1>
        </div>
        <p className="text-sm text-muted">
          Completa las variables <code>NEXT_PUBLIC_FIREBASE_*</code> de <code>apps/admin/.env.example</code> y vuelve a
          intentar.
        </p>
      </Card>
    </CenteredScreen>
  );
}

function LoadingScreen() {
  return (
    <CenteredScreen>
      <Card className="w-full max-w-sm space-y-3 p-6">
        <LoadingSkeleton className="h-5 w-40" />
        <LoadingSkeleton className="h-4 w-full" />
      </Card>
    </CenteredScreen>
  );
}

function SignInScreen({ feedback, onSignIn }: { feedback: AdminFeedback; onSignIn: () => Promise<void> }) {
  return (
    <CenteredScreen>
      <Card className="w-full max-w-sm space-y-6 p-8">
        <div className="space-y-1.5">
          <C3Mark />
          <h1 className="pt-3 text-xl font-semibold text-ink">Panel administrativo</h1>
          <p className="text-sm text-muted">Inicia sesión con tu cuenta de Google autorizada.</p>
        </div>

        <InlineFeedback feedback={feedback} />

        <Button onClick={onSignIn} className="w-full">
          <FiLogIn aria-hidden="true" />
          Iniciar sesión con Google
        </Button>
      </Card>
    </CenteredScreen>
  );
}

function UnauthorizedScreen({
  feedback,
  onSignIn,
  onSignOut,
}: {
  feedback: AdminFeedback;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
}) {
  return (
    <CenteredScreen>
      <Card className="w-full max-w-sm space-y-6 p-8">
        <div className="space-y-1.5">
          <C3Mark />
          <h1 className="pt-3 text-xl font-semibold text-ink">Tu cuenta no tiene acceso autorizado.</h1>
          <p className="text-sm text-muted">
            Pide a un administrador de C3 que te autorice, o inicia sesión con otra cuenta de Google.
          </p>
        </div>

        <InlineFeedback feedback={feedback} />

        <div className="grid gap-3">
          <Button onClick={onSignIn} className="w-full">
            <FiLogIn aria-hidden="true" />
            Usar otra cuenta
          </Button>
          <Button variant="secondary" onClick={onSignOut} className="w-full">
            <FiLogOut aria-hidden="true" />
            Cerrar sesión
          </Button>
        </div>
      </Card>
    </CenteredScreen>
  );
}

/** Muestra la pantalla que corresponde al estado de sesión; con sesión válida, muestra sus hijos. */
export function AdminAuthGate({ children }: { children: ReactNode }) {
  const { firebaseReady, authState, feedback, session, signIn, signOut } = useAdminData();

  if (!firebaseReady || authState === "config-missing") {
    return <ConfigMissingScreen />;
  }

  if (authState === "loading") {
    return <LoadingScreen />;
  }

  if (authState === "unauthorized") {
    return <UnauthorizedScreen feedback={feedback} onSignIn={signIn} onSignOut={signOut} />;
  }

  if (authState === "unauthenticated" || !session) {
    return <SignInScreen feedback={feedback} onSignIn={signIn} />;
  }

  return <>{children}</>;
}

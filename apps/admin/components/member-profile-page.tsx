"use client";

import { useEffect, useState } from "react";
import { FiArrowRight, FiLogOut } from "react-icons/fi";
import { Button, Card } from "@c3/ui";
import { fetchMe } from "@/lib/admin-api";
import type { AdminSession } from "@/lib/admin-types";
import { roleLabels } from "@/lib/admin-users";
import { useAdminData } from "./admin-provider";
import { EmptyState, ErrorState, LoadingSkeleton } from "./admin-primitives";

function initialsOf(user: AdminSession) {
  const source = user.name || user.email;
  return source
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
}

/** Identidad de solo lectura (spec §5). La edición de la tarjeta llega en la Fase 2. */
export function MemberProfilePage() {
  const { getToken, signOut } = useAdminData();
  const [user, setUser] = useState<AdminSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const token = await getToken();
        const { user: loaded } = await fetchMe(token);
        if (active) {
          setUser(loaded);
          setError("");
        }
      } catch (caught) {
        if (active) {
          setError(caught instanceof Error && caught.message ? caught.message : "No pudimos cargar tu perfil.");
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [getToken, reloadKey]);

  function reloadProfile() {
    setLoading(true);
    setReloadKey((key) => key + 1);
  }

  return (
    <div className="min-h-screen">
      <header className="flex h-14 items-center justify-between gap-3 border-b border-line bg-surface px-4 sm:px-6">
        <span className="text-sm font-semibold text-ink">C3 · Mi perfil</span>
        <Button variant="ghost" size="sm" onClick={signOut}>
          <FiLogOut aria-hidden="true" />
          Cerrar sesión
        </Button>
      </header>

      <main className="mx-auto grid w-full max-w-2xl gap-6 px-4 py-8 sm:px-6">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Mi perfil</h1>

        {loading ? (
          <Card className="grid gap-3 p-6">
            <LoadingSkeleton className="h-16 w-16 rounded-full" />
            <LoadingSkeleton className="h-5 w-48" />
          </Card>
        ) : error ? (
          <ErrorState description={error} onRetry={reloadProfile} />
        ) : user ? (
          <>
            <Card className="space-y-6 p-6">
              <div className="flex items-center gap-4">
                {user.picture ? (
                  // Foto de la cuenta de Google: host externo, sin optimizador de imágenes.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={user.picture} alt="" className="h-16 w-16 shrink-0 rounded-full" />
                ) : (
                  <span
                    aria-hidden="true"
                    className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-brand-soft text-lg font-semibold text-brand"
                  >
                    {initialsOf(user)}
                  </span>
                )}
                <div className="min-w-0">
                  <h2 className="truncate text-lg font-semibold text-ink">{user.name || user.email}</h2>
                  <p className="truncate text-sm text-muted">{user.email}</p>
                </div>
              </div>

              <dl className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-muted">Rol</dt>
                  <dd className="text-sm text-ink">{roleLabels[user.role]}</dd>
                </div>
              </dl>

              {user.role === "admin" ? (
                <Button href="/admin" variant="secondary">
                  <FiArrowRight aria-hidden="true" />
                  Ir al panel administrativo
                </Button>
              ) : null}
            </Card>

            {user.memberId ? null : (
              <EmptyState
                title="Aún no tienes una tarjeta"
                description="Cuando tu tarjeta de miembro esté lista, aparecerá aquí."
              />
            )}
          </>
        ) : null}
      </main>
    </div>
  );
}

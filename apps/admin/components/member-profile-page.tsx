"use client";

import { useEffect, useState } from "react";
import { Card } from "@c3/ui";
import type { DirectoryCardFooter } from "@c3/ui/directory";
import { fetchMe } from "@/lib/admin-api";
import type { AdminSession, OwnCardView, OwnMemberView } from "@/lib/admin-types";
import { roleLabels } from "@/lib/admin-users";
import { useAdminData } from "./admin-provider";
import { AdminMain, AdminTopbar } from "./admin-shell";
import { EmptyState, ErrorState, LoadingSkeleton } from "./admin-primitives";
import { MemberProfileEditor } from "./member-profile-editor";
import { MemberNetworkingTools } from "./member-networking-tools";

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

/** Mi perfil: identidad de la cuenta y, si tiene ficha, el editor de su propia tarjeta. */
export function MemberProfilePage() {
  const { getToken } = useAdminData();
  const [user, setUser] = useState<AdminSession | null>(null);
  const [member, setMember] = useState<OwnMemberView | null>(null);
  const [card, setCard] = useState<OwnCardView | null>(null);
  const [footer, setFooter] = useState<DirectoryCardFooter | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);

  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const token = await getToken();
        const response = await fetchMe(token);
        if (active) {
          setUser(response.user);
          setMember(response.member);
          setCard(response.card);
          setFooter(response.footer);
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

  // El menú lateral navega sin recargar; al menos se avisa al cerrar o recargar la pestaña con cambios sin guardar.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  return (
    <AdminMain>
        <AdminTopbar
          breadcrumbs={[{ label: "Mi espacio" }, { label: "Mi perfil" }]}
          title="Mi perfil"
          description="Tu cuenta y tu tarjeta del directorio."
        />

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

            </Card>

            {member && card ? (
              <>
                <MemberNetworkingTools member={member} slug={card.slug} />
                <MemberProfileEditor member={member} card={card} footer={footer} onDirtyChange={setDirty} />
              </>
            ) : (
              <EmptyState
                title="Aún no tienes una tarjeta"
                description="Cuando tu tarjeta de miembro esté lista, aparecerá aquí."
              />
            )}
          </>
        ) : null}
    </AdminMain>
  );
}

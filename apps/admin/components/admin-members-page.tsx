"use client";

import { useEffect, useMemo, useState } from "react";
import { FiEdit3, FiExternalLink, FiLink, FiSearch, FiUserPlus } from "react-icons/fi";
import { Badge, Button, Card, Field, Input, Select, Table, Td, Th, Tr } from "@c3/ui";
import {
  fetchMembers,
  filterMembers,
  memberInitials,
  membershipLabels,
  publicMemberUrl,
  toListItem,
  updateMember,
  type MemberPublishedFilter,
  type MemberStatusFilter,
} from "@/lib/admin-members";
import type { AdminFeedback, AdminMemberListItem } from "@/lib/admin-types";
import { useAdminData } from "./admin-provider";
import { StorageUsageNotice } from "./storage-usage-notice";
import { AdminMain, AdminTopbar } from "./admin-shell";
import { ConfirmDialog, EmptyState, ErrorState, InlineFeedback, LoadingSkeleton } from "./admin-primitives";

const idleFeedback: AdminFeedback = { kind: "idle", text: "" };

function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** Foto del miembro si la tiene; si no, sus iniciales. La foto es decorativa: el nombre va al lado. */
function MemberAvatar({ member }: { member: AdminMemberListItem }) {
  if (member.avatarUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={member.avatarUrl} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
    );
  }

  return (
    <span
      aria-hidden="true"
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-semibold text-brand"
    >
      {memberInitials(member.fullName)}
    </span>
  );
}

/** Lista de miembros: búsqueda, membresía, enlace público y publicación. Editar y alta viven en su propia pantalla. */
export function AdminMembersPage() {
  const { getToken } = useAdminData();
  const [members, setMembers] = useState<AdminMemberListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<MemberStatusFilter>("all");
  const [department, setDepartment] = useState("");
  const [published, setPublished] = useState<MemberPublishedFilter>("all");
  const [feedback, setFeedback] = useState<AdminFeedback>(idleFeedback);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [unpublishTarget, setUnpublishTarget] = useState<AdminMemberListItem | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let current = true;

    async function load() {
      try {
        const token = await getToken();
        const { members: loaded } = await fetchMembers(token);
        if (current) {
          setMembers(loaded);
          setLoadError("");
        }
      } catch (error) {
        if (current) {
          setLoadError(errorText(error, "No pudimos cargar los miembros."));
        }
      } finally {
        if (current) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => {
      current = false;
    };
  }, [getToken, reloadKey]);

  function reloadMembers() {
    setLoading(true);
    setReloadKey((key) => key + 1);
  }

  async function copyLink(member: AdminMemberListItem) {
    try {
      await navigator.clipboard.writeText(publicMemberUrl(member.cardSlug));
      setFeedback({ kind: "success", text: "Enlace copiado" });
    } catch {
      setFeedback({ kind: "error", text: "No pudimos copiar el enlace. Cópialo desde la pantalla de edición." });
    }
  }

  async function applyPublished(member: AdminMemberListItem, published: boolean) {
    setBusyId(member.id);
    setFeedback(idleFeedback);
    try {
      const token = await getToken();
      // Solo `published`: el resto de la ficha no cambia desde la lista.
      const { member: updated } = await updateMember(token, member.id, { published });
      setMembers((current) => current.map((item) => (item.id === updated.id ? toListItem(updated) : item)));
      setFeedback({
        kind: "success",
        text: published ? `Tarjeta publicada: ${member.fullName}.` : `Tarjeta despublicada: ${member.fullName}.`,
      });
    } catch (error) {
      setFeedback({ kind: "error", text: errorText(error, "No pudimos cambiar la publicación.") });
    } finally {
      setBusyId(null);
    }
  }

  function requestPublish(member: AdminMemberListItem) {
    if (member.published) {
      setUnpublishTarget(member);
      return;
    }
    void applyPublished(member, true);
  }

  function confirmUnpublish() {
    const target = unpublishTarget;
    setUnpublishTarget(null);
    if (target) {
      void applyPublished(target, false);
    }
  }

  const departments = useMemo(
    () => [...new Set(members.map((member) => member.department).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es")),
    [members],
  );
  const visibleMembers = filterMembers(members, search, status, department, published);
  const hasFilters = Boolean(search || department) || status !== "all" || published !== "all";

  return (
    <AdminMain>
      <AdminTopbar
        breadcrumbs={[{ label: "Dashboard", href: "/admin" }, { label: "Miembros" }]}
        title="Miembros"
        description="Su tarjeta pública en el directorio y su membresía."
        actions={
          <Button href="/admin/members/new">
            <FiUserPlus aria-hidden="true" />
            Nuevo miembro
          </Button>
        }
      />

      <InlineFeedback feedback={feedback} />
      <StorageUsageNotice />

      <Card className="flex flex-col gap-4 p-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="grid flex-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          <Field label="Buscar por nombre, correo, cargo o área">
            <div className="relative">
              <FiSearch className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" aria-hidden="true" />
              <Input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Nombre, correo, cargo o área"
                className="pl-9"
              />
            </div>
          </Field>

          <Field label="Membresía">
            <Select value={status} onChange={(event) => setStatus(event.target.value as MemberStatusFilter)}>
              <option value="all">Todas</option>
              <option value="active">Activas</option>
              <option value="inactive">Inactivas</option>
            </Select>
          </Field>

          <Field label="Área">
            <Select value={department} onChange={(event) => setDepartment(event.target.value)}>
              <option value="">Todas</option>
              {departments.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Tarjeta">
            <Select value={published} onChange={(event) => setPublished(event.target.value as MemberPublishedFilter)}>
              <option value="all">Todas</option>
              <option value="published">Publicadas</option>
              <option value="draft">Borradores</option>
            </Select>
          </Field>
        </div>

        {!loading && !loadError ? (
          <p className="text-sm text-muted" aria-live="polite">
            {visibleMembers.length} de {members.length}
            {hasFilters ? (
              <button
                type="button"
                className="ml-3 min-h-11 font-medium text-brand underline"
                onClick={() => {
                  setSearch("");
                  setStatus("all");
                  setDepartment("");
                  setPublished("all");
                }}
              >
                Limpiar filtros
              </button>
            ) : null}
          </p>
        ) : null}
      </Card>

      {loading && members.length === 0 ? (
        <Card className="grid gap-3 p-5">
          {Array.from({ length: 3 }).map((_, index) => (
            <LoadingSkeleton key={index} className="h-10" />
          ))}
        </Card>
      ) : loadError ? (
        <ErrorState description={loadError} onRetry={reloadMembers} />
      ) : members.length === 0 ? (
        <EmptyState title="Todavía no hay miembros" description="Crea el primero con el botón Nuevo miembro." />
      ) : visibleMembers.length === 0 ? (
        <EmptyState
          title="Ningún miembro coincide con los filtros"
          description="Cambia la búsqueda o los filtros para ver más miembros."
        />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Miembro</Th>
              <Th>Área</Th>
              <Th>Cargo</Th>
              <Th>Membresía</Th>
              <Th>Tarjeta</Th>
              <Th>
                <span className="sr-only">Acciones</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            {visibleMembers.map((member) => {
              const busy = busyId === member.id;
              const isActive = member.membershipStatus === "active";
              const cannotPublish = !member.published && !isActive;

              return (
                <Tr key={member.id}>
                  <Td>
                    <div className="flex items-center gap-3">
                      <MemberAvatar member={member} />
                      <div className="min-w-0">
                        <p className="font-medium text-ink">{member.fullName}</p>
                        <p className="truncate text-xs text-muted">{member.email}</p>
                      </div>
                    </div>
                  </Td>
                  <Td className="text-muted">{member.department}</Td>
                  <Td className="text-muted">{member.position}</Td>
                  <Td>
                    <Badge tone={isActive ? "success" : "neutral"}>{membershipLabels[member.membershipStatus]}</Badge>
                  </Td>
                  <Td>
                    <Badge tone={member.published ? "brand" : "neutral"}>
                      {member.published ? "Publicada" : "Borrador"}
                    </Badge>
                  </Td>
                  <Td>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        href={`/admin/members/${encodeURIComponent(member.id)}`}
                        aria-label={`Editar a ${member.fullName}`}
                      >
                        <FiEdit3 aria-hidden="true" />
                        Editar
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busy}
                        aria-label={`Copiar enlace de ${member.fullName}`}
                        onClick={() => void copyLink(member)}
                      >
                        <FiLink aria-hidden="true" />
                        Copiar enlace
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        href={publicMemberUrl(member.cardSlug)}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Ver tarjeta de ${member.fullName}`}
                      >
                        <FiExternalLink aria-hidden="true" />
                        Ver tarjeta
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busy || cannotPublish}
                        title={cannotPublish ? "Activa la membresía para publicar la tarjeta." : undefined}
                        aria-label={`${member.published ? "Despublicar" : "Publicar"} tarjeta de ${member.fullName}`}
                        onClick={() => requestPublish(member)}
                      >
                        {member.published ? "Despublicar" : "Publicar"}
                      </Button>
                    </div>
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      )}

      <ConfirmDialog
        open={unpublishTarget !== null}
        title="Despublicar tarjeta"
        description={`La tarjeta de ${unpublishTarget?.fullName ?? ""} dejará de verse en el directorio. Podrás volver a publicarla cuando quieras.`}
        confirmLabel="Despublicar"
        confirmVariant="danger"
        onCancel={() => setUnpublishTarget(null)}
        onConfirm={confirmUnpublish}
      />
    </AdminMain>
  );
}

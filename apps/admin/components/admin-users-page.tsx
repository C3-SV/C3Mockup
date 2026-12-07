"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { FiRefreshCw, FiSearch, FiUserCheck, FiUserPlus, FiUserX } from "react-icons/fi";
import { Badge, Button, Card, Field, Input, Select, Table, Td, Th, Tr } from "@c3/ui";
import { MAX_NAME, type Role, type UserStatus } from "@c3/config";
import { createAdminUser, fetchAdminUsers, updateAdminUser } from "@/lib/admin-api";
import type { AdminFeedback, AdminUser, AdminUserUpdateInput } from "@/lib/admin-types";
import { compareUsers, filterUsers, roleLabels, statusLabels } from "@/lib/admin-users";
import { useAdminData } from "./admin-provider";
import { AdminMain, AdminTopbar } from "./admin-shell";
import { EmptyState, ErrorState, InlineFeedback, LoadingSkeleton } from "./admin-primitives";

/** Cambio que pide confirmación: quitar el rol de administrador o desactivar una cuenta. */
type PendingChange =
  | { kind: "role"; user: AdminUser; role: Role }
  | { kind: "status"; user: AdminUser; status: UserStatus };

const idleFeedback: AdminFeedback = { kind: "idle", text: "" };

function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

function changeMessage(user: AdminUser, change: AdminUserUpdateInput) {
  if (change.role) {
    return `Rol de ${user.email} actualizado: ${roleLabels[user.role]}.`;
  }
  return user.status === "active" ? `${user.email} activado.` : `${user.email} desactivado.`;
}

function ConfirmChangeDialog({
  pending,
  onCancel,
  onConfirm,
}: {
  pending: PendingChange | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const open = pending !== null;

  useEffect(() => {
    if (open) {
      cancelRef.current?.focus();
    }
  }, [open]);

  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onCancel();
      }
    }

    if (open) {
      window.addEventListener("keydown", handleEscape);
    }

    return () => window.removeEventListener("keydown", handleEscape);
  }, [open, onCancel]);

  if (!pending) {
    return null;
  }

  const isRole = pending.kind === "role";
  const title = isRole ? "Quitar rol de administrador" : "Desactivar usuario";
  const description = isRole
    ? `Vas a quitar el rol de administrador a ${pending.user.email}. Dejará de administrar el panel, pero seguirá pudiendo ver su perfil.`
    : `Vas a desactivar a ${pending.user.email}. No podrá entrar al panel ni a su perfil hasta que lo reactives.`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 px-4 py-4"
      role="presentation"
      onMouseDown={onCancel}
    >
      <Card
        role="dialog"
        aria-modal="true"
        aria-labelledby="user-change-title"
        aria-describedby="user-change-description"
        className="w-full max-w-md space-y-4 p-6 shadow-xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="space-y-2">
          <h3 id="user-change-title" className="text-base font-semibold text-ink">
            {title}
          </h3>
          <p id="user-change-description" className="text-sm text-muted">
            {description}
          </p>
        </div>

        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" ref={cancelRef} onClick={onCancel}>
            Cancelar
          </Button>
          <Button variant={isRole ? "primary" : "danger"} onClick={onConfirm}>
            {isRole ? "Quitar rol" : "Desactivar"}
          </Button>
        </div>
      </Card>
    </div>
  );
}

export function AdminUsersPage() {
  const { getToken } = useAdminData();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [feedback, setFeedback] = useState<AdminFeedback>(idleFeedback);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingChange | null>(null);
  const [form, setForm] = useState<{ email: string; displayName: string; role: Role }>({
    email: "",
    displayName: "",
    role: "member",
  });
  const [creating, setCreating] = useState(false);
  const [createFeedback, setCreateFeedback] = useState<AdminFeedback>(idleFeedback);

  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const token = await getToken();
        const { users: loaded } = await fetchAdminUsers(token);
        if (active) {
          setUsers([...loaded].sort(compareUsers));
          setLoadError("");
        }
      } catch (error) {
        if (active) {
          setLoadError(errorText(error, "No pudimos cargar los usuarios."));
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

  function reloadUsers() {
    setLoading(true);
    setReloadKey((key) => key + 1);
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreating(true);
    setCreateFeedback(idleFeedback);
    try {
      const token = await getToken();
      const { user } = await createAdminUser(token, {
        email: form.email.trim(),
        role: form.role,
        displayName: form.displayName.trim(),
      });
      setUsers((current) => [...current.filter((item) => item.id !== user.id), user].sort(compareUsers));
      setForm({ email: "", displayName: "", role: "member" });
      setCreateFeedback({ kind: "success", text: `Usuario autorizado: ${user.email}.` });
    } catch (error) {
      setCreateFeedback({ kind: "error", text: errorText(error, "No pudimos autorizar al usuario.") });
    } finally {
      setCreating(false);
    }
  }

  async function applyChange(user: AdminUser, change: AdminUserUpdateInput) {
    setBusyId(user.id);
    setFeedback(idleFeedback);
    try {
      const token = await getToken();
      const { user: updated } = await updateAdminUser(token, user.id, change);
      setUsers((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      setFeedback({ kind: "success", text: changeMessage(updated, change) });
    } catch (error) {
      setFeedback({ kind: "error", text: errorText(error, "No pudimos guardar el cambio.") });
    } finally {
      setBusyId(null);
    }
  }

  function requestRoleChange(user: AdminUser, role: Role) {
    if (role === user.role) {
      return;
    }
    if (user.role === "admin") {
      setPending({ kind: "role", user, role });
      return;
    }
    void applyChange(user, { role });
  }

  function requestStatusChange(user: AdminUser) {
    if (user.status === "active") {
      setPending({ kind: "status", user, status: "inactive" });
      return;
    }
    void applyChange(user, { status: "active" });
  }

  function confirmPending() {
    if (!pending) {
      return;
    }
    const change: AdminUserUpdateInput = pending.kind === "role" ? { role: pending.role } : { status: pending.status };
    const user = pending.user;
    setPending(null);
    void applyChange(user, change);
  }

  const visibleUsers = filterUsers(users, search);

  return (
    <AdminMain>
      <AdminTopbar
        breadcrumbs={[{ label: "Dashboard", href: "/admin" }, { label: "Usuarios" }]}
        title="Usuarios"
        description="Autoriza cuentas de Google y decide quién administra el panel."
        actions={
          <Button variant="secondary" onClick={reloadUsers} disabled={loading}>
            <FiRefreshCw className={loading ? "animate-spin" : undefined} aria-hidden="true" />
            {loading ? "Recargando…" : "Recargar"}
          </Button>
        }
      />

      <Card className="space-y-4 p-5">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-ink">Nuevo acceso</h2>
          <p className="text-sm text-muted">La cuenta debe iniciar sesión con ese correo de Google para entrar.</p>
        </div>

        <form
          onSubmit={handleCreate}
          className="grid gap-4 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,0.8fr)_auto] md:items-end"
        >
          <Field label="Correo">
            <Input
              type="email"
              required
              autoComplete="off"
              placeholder="nombre@correo.com"
              value={form.email}
              onChange={(event) => setForm({ ...form, email: event.target.value })}
            />
          </Field>

          <Field label="Nombre (opcional)">
            <Input
              type="text"
              maxLength={MAX_NAME}
              value={form.displayName}
              onChange={(event) => setForm({ ...form, displayName: event.target.value })}
            />
          </Field>

          <Field label="Rol">
            <Select
              value={form.role}
              onChange={(event) => setForm({ ...form, role: event.target.value as Role })}
            >
              <option value="member">Miembro</option>
              <option value="admin">Administrador</option>
            </Select>
          </Field>

          <Button type="submit" disabled={creating}>
            <FiUserPlus aria-hidden="true" />
            {creating ? "Autorizando…" : "Autorizar usuario"}
          </Button>
        </form>

        <InlineFeedback feedback={createFeedback} />
      </Card>

      <InlineFeedback feedback={feedback} />

      <Card className="flex flex-col gap-4 p-4 sm:flex-row sm:items-end sm:justify-between">
        <Field label="Buscar por nombre o correo">
          <div className="relative w-full sm:w-80">
            <FiSearch className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" aria-hidden="true" />
            <Input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Nombre o correo"
              className="pl-9"
            />
          </div>
        </Field>
        {!loading && !loadError ? (
          <p className="text-sm text-muted" aria-live="polite">
            {visibleUsers.length} de {users.length}
          </p>
        ) : null}
      </Card>

      {loading && users.length === 0 ? (
        <Card className="grid gap-3 p-5">
          {Array.from({ length: 3 }).map((_, index) => (
            <LoadingSkeleton key={index} className="h-10" />
          ))}
        </Card>
      ) : loadError ? (
        <ErrorState description={loadError} onRetry={reloadUsers} />
      ) : users.length === 0 ? (
        <EmptyState
          title="Todavía no hay usuarios"
          description="Autoriza el primer correo con el formulario de arriba."
        />
      ) : visibleUsers.length === 0 ? (
        <EmptyState
          title="Ningún usuario coincide con la búsqueda"
          description="Cambia o borra el texto para ver más usuarios."
        />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Nombre o correo</Th>
              <Th>Rol</Th>
              <Th>Estado</Th>
              <Th>Cuenta vinculada</Th>
              <Th>Miembro</Th>
              <Th>
                <span className="sr-only">Acciones</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            {visibleUsers.map((user) => {
              const name = user.displayName || user.email;
              const busy = busyId === user.id;
              const isActive = user.status === "active";

              return (
                <Tr key={user.id}>
                  <Td>
                    <p className="font-medium text-ink">{name}</p>
                    {user.displayName ? <p className="text-xs text-muted">{user.email}</p> : null}
                  </Td>
                  <Td>
                    <Badge tone={user.role === "admin" ? "brand" : "neutral"}>{roleLabels[user.role]}</Badge>
                  </Td>
                  <Td>
                    <Badge tone={isActive ? "success" : "neutral"}>{statusLabels[user.status]}</Badge>
                  </Td>
                  <Td className="text-muted">{user.linked ? "Sí" : "No"}</Td>
                  <Td className="text-muted">{user.memberId ? "Sí" : "No"}</Td>
                  <Td>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <Select
                        aria-label={`Rol de ${name}`}
                        className="h-8 w-40 py-0 text-xs"
                        value={user.role}
                        disabled={busy}
                        onChange={(event) => requestRoleChange(user, event.target.value as Role)}
                      >
                        <option value="admin">Administrador</option>
                        <option value="member">Miembro</option>
                      </Select>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busy}
                        aria-label={`${isActive ? "Desactivar" : "Activar"} ${user.email}`}
                        onClick={() => requestStatusChange(user)}
                      >
                        {isActive ? <FiUserX aria-hidden="true" /> : <FiUserCheck aria-hidden="true" />}
                        {isActive ? "Desactivar" : "Activar"}
                      </Button>
                    </div>
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      )}

      <ConfirmChangeDialog pending={pending} onCancel={() => setPending(null)} onConfirm={confirmPending} />
    </AdminMain>
  );
}

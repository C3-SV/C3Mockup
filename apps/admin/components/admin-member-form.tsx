"use client";

import { useState, type FormEvent } from "react";
import { FiArrowLeft, FiSave } from "react-icons/fi";
import { Button, Field, Input, Select, Textarea, cn } from "@c3/ui";
import {
  isValidSlug,
  lineKeys,
  MAX_BIO,
  MAX_HEADLINE,
  MAX_NAME,
  membershipStatuses,
  normalizeEmail,
  slugify,
  type MembershipStatus,
} from "@c3/config";
import { lineLabels } from "@/lib/admin-analytics";
import { membershipLabels, publicMemberUrl, cardEntryRowError, toMemberDraft } from "@/lib/admin-members";
import type { AdminMemberDetail, MemberDraft } from "@/lib/admin-types";
import { CardLinksEditor } from "./card-links-editor";
import { ConfirmDialog, FormSection } from "./admin-primitives";

type FieldErrors = Partial<Record<"fullName" | "email" | "position" | "department" | "slug", string>>;

function validateDraft(draft: MemberDraft, mode: "create" | "edit"): FieldErrors {
  const errors: FieldErrors = {};
  if (!draft.fullName.trim()) errors.fullName = "El nombre completo es obligatorio.";
  if (!draft.position.trim()) errors.position = "El cargo es obligatorio.";
  if (!draft.department.trim()) errors.department = "El área es obligatoria.";
  if (mode === "create") {
    if (normalizeEmail(draft.email) === null) errors.email = "Escribe un correo válido.";
    if (!isValidSlug(draft.slug.trim())) errors.slug = "Usa de 3 a 60 minúsculas, números o guiones.";
  }
  return errors;
}

/**
 * Formulario de miembro para alta y edición. El servidor es la autoridad: el cliente solo avisa antes de enviar.
 * El correo y el enlace no se cambian al editar; publicar la tarjeta tiene su propio botón en la pantalla.
 */
export function MemberForm({
  mode,
  initialMember,
  saving,
  onSubmit,
}: {
  mode: "create" | "edit";
  initialMember: AdminMemberDetail | null;
  saving: boolean;
  /** Rechaza si el guardado falla: el formulario muestra el motivo y conserva lo escrito. */
  onSubmit: (draft: MemberDraft) => Promise<void>;
}) {
  const isEdit = mode === "edit";
  const [draft, setDraft] = useState<MemberDraft>(() => toMemberDraft(initialMember));
  const [slugTouched, setSlugTouched] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [showLinkErrors, setShowLinkErrors] = useState(false);
  const [alert, setAlert] = useState("");
  const [deactivateOpen, setDeactivateOpen] = useState(false);

  // Cualquier cambio deja obsoletos los errores y el aviso de la vez anterior.
  function edit(patch: Partial<MemberDraft>) {
    setDraft((current) => ({ ...current, ...patch }));
    setErrors({});
    setAlert("");
  }

  function changeName(fullName: string) {
    // El enlace sigue al nombre hasta que el admin lo escribe a mano; en edición no cambia nunca.
    const suggestSlug = mode === "create" && !slugTouched;
    edit(suggestSlug ? { fullName, slug: slugify(fullName) } : { fullName });
  }

  function changeSlug(slug: string) {
    setSlugTouched(true);
    edit({ slug });
  }

  function changeMembership(membershipStatus: MembershipStatus) {
    edit({ membershipStatus });
    if (isEdit && initialMember?.membershipStatus === "active" && membershipStatus === "inactive") {
      setDeactivateOpen(true);
    }
  }

  function cancelDeactivation() {
    edit({ membershipStatus: "active" });
    setDeactivateOpen(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors = validateDraft(draft, mode);
    setErrors(nextErrors);
    setShowLinkErrors(true);

    if (Object.keys(nextErrors).length > 0 || draft.links.some((row) => cardEntryRowError(row) !== null)) {
      setAlert("Revisa los campos marcados antes de guardar.");
      return;
    }

    setAlert("");
    try {
      await onSubmit(draft);
    } catch (error) {
      setAlert(error instanceof Error && error.message ? error.message : "No pudimos guardar el miembro.");
    }
  }

  return (
    <>
      <form className="grid gap-8" onSubmit={handleSubmit} noValidate>
        <FormSection title="Datos del miembro">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Nombre completo" error={errors.fullName} errorId="member-full-name-error">
              <Input
                maxLength={MAX_NAME}
                value={draft.fullName}
                onChange={(event) => changeName(event.target.value)}
                aria-invalid={Boolean(errors.fullName)}
                aria-describedby={errors.fullName ? "member-full-name-error" : undefined}
              />
            </Field>

            <Field
              label="Correo"
              error={errors.email}
              errorId="member-email-error"
              hint={isEdit ? "No se cambia: es la cuenta con la que entra." : "La cuenta de Google con la que entrará."}
            >
              <Input
                type="email"
                readOnly={isEdit}
                value={draft.email}
                onChange={(event) => edit({ email: event.target.value })}
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? "member-email-error" : undefined}
              />
            </Field>

            <Field label="Cargo" error={errors.position} errorId="member-position-error">
              <Input
                maxLength={MAX_NAME}
                value={draft.position}
                onChange={(event) => edit({ position: event.target.value })}
                aria-invalid={Boolean(errors.position)}
                aria-describedby={errors.position ? "member-position-error" : undefined}
              />
            </Field>

            <Field label="Área" error={errors.department} errorId="member-department-error">
              <Input
                maxLength={MAX_NAME}
                value={draft.department}
                onChange={(event) => edit({ department: event.target.value })}
                aria-invalid={Boolean(errors.department)}
                aria-describedby={errors.department ? "member-department-error" : undefined}
              />
            </Field>

            <Field label="Membresía">
              <Select
                value={draft.membershipStatus}
                onChange={(event) => changeMembership(event.target.value as MembershipStatus)}
              >
                {membershipStatuses.map((status) => (
                  <option key={status} value={status}>
                    {membershipLabels[status]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </FormSection>

        <FormSection title="Tarjeta">
          <div className="grid gap-4 md:grid-cols-2">
            <Field
              label="Enlace de la tarjeta"
              error={errors.slug}
              errorId="member-slug-error"
              hint={
                isEdit
                  ? `Enlace público: ${publicMemberUrl(draft.slug)}`
                  : `Así se verá: ${publicMemberUrl(draft.slug || "…")}`
              }
            >
              <Input
                value={draft.slug}
                readOnly={isEdit}
                onChange={(event) => changeSlug(event.target.value)}
                aria-invalid={Boolean(errors.slug)}
                aria-describedby={errors.slug ? "member-slug-error" : undefined}
              />
            </Field>

            <Field label="Foto externa (https)" hint="Enlace https a una foto. Solo se usa si no hay foto propia.">
              <Input
                type="url"
                placeholder="https://…"
                value={draft.avatarUrl}
                onChange={(event) => edit({ avatarUrl: event.target.value })}
              />
            </Field>
          </div>

          <Field label="Titular" hint={`${draft.headline.length} de ${MAX_HEADLINE} caracteres`}>
            <Input maxLength={MAX_HEADLINE} value={draft.headline} onChange={(event) => edit({ headline: event.target.value })} />
          </Field>

          <Field label="Biografía" hint={`${draft.bio.length} de ${MAX_BIO} caracteres`}>
            <Textarea maxLength={MAX_BIO} value={draft.bio} onChange={(event) => edit({ bio: event.target.value })} />
          </Field>

          <fieldset className="grid gap-2">
            <legend className="text-sm font-medium text-ink">Color de acento</legend>
            <div className="flex flex-wrap gap-2">
              {lineKeys.map((line) => {
                const active = draft.accent === line;
                return (
                  <label
                    key={line}
                    className={cn(
                      "inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium text-ink",
                      active ? "border-brand bg-brand-soft" : "border-line bg-surface",
                    )}
                  >
                    <input
                      type="radio"
                      name="accent"
                      value={line}
                      checked={active}
                      onChange={() => edit({ accent: line })}
                      className="h-4 w-4 accent-brand"
                    />
                    {lineLabels[line]}
                  </label>
                );
              })}
            </div>
          </fieldset>
        </FormSection>

        <FormSection title="Enlaces">
          <CardLinksEditor
            value={draft.links}
            onChange={(links) => edit({ links })}
            showErrors={showLinkErrors}
          />
        </FormSection>

        {alert ? (
          <div role="alert" className="rounded-lg border border-danger/25 bg-danger-soft p-3 text-sm text-danger">
            {alert}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-6">
          <Button type="submit" disabled={saving}>
            <FiSave aria-hidden="true" />
            {saving ? "Guardando…" : isEdit ? "Guardar cambios" : "Crear miembro"}
          </Button>
          <Button variant="secondary" href="/admin/members">
            <FiArrowLeft aria-hidden="true" />
            Volver
          </Button>
        </div>
      </form>

      <ConfirmDialog
        open={deactivateOpen}
        title="Desactivar la membresía"
        description="Al guardar, esta membresía quedará inactiva. Eso despublica la tarjeta y desactiva el acceso de la cuenta de miembro vinculada. Los administradores no se ven afectados."
        confirmLabel="Desactivar"
        confirmVariant="danger"
        onCancel={cancelDeactivation}
        onConfirm={() => setDeactivateOpen(false)}
      />
    </>
  );
}

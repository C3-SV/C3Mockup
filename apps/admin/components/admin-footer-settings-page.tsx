"use client";

import { useEffect, useState, type FormEvent } from "react";
import { FiSave } from "react-icons/fi";
import { Button, Card, Field, Input, Textarea } from "@c3/ui";
import { MAX_FOOTER_CTA_LABEL, MAX_FOOTER_TEXT, type PublicMemberCard } from "@c3/config";
import { footerFieldErrors, type FooterDraft, type FooterFieldErrors } from "@/lib/admin-footer";
import {
  fetchDirectoryFooter,
  removeDirectoryFooterImage,
  saveDirectoryFooter,
  uploadDirectoryFooterImage,
  type DirectoryFooterView,
} from "@/lib/admin-media";
import type { AdminFeedback } from "@/lib/admin-types";
import { useAdminData } from "./admin-provider";
import { AdminMain, AdminTopbar } from "./admin-shell";
import { DirectoryCardPreview } from "./directory-card-preview";
import { ErrorState, FormSection, InlineFeedback, LoadingSkeleton } from "./admin-primitives";
import { StorageUsageNotice } from "./storage-usage-notice";
import { SubidorImagen } from "./subidor-imagen";

const idleFeedback: AdminFeedback = { kind: "idle", text: "" };

/** Tarjeta de ejemplo para la vista previa: datos sintéticos, nunca un miembro real. */
const EXAMPLE_CARD: PublicMemberCard = {
  slug: "ejemplo",
  displayName: "Nombre Apellido",
  position: "Cargo en C3",
  department: "Área de ejemplo",
  headline: "",
  bio: "",
  avatarUrl: null,
  links: [],
  appearance: { accent: "compite" },
};

function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

function toDraft(footer: DirectoryFooterView): FooterDraft {
  return { text: footer.text, ctaLabel: footer.ctaLabel, ctaUrl: footer.ctaUrl };
}

/**
 * Pie del directorio: texto, botón e imagen opcional, con una vista previa de la tarjeta de ejemplo. El texto y el
 * botón se guardan con «Guardar cambios»; la imagen se guarda al subirla, como la foto de un miembro.
 */
export function AdminFooterSettingsPage() {
  const { getToken } = useAdminData();
  const [saved, setSaved] = useState<DirectoryFooterView | null>(null);
  const [draft, setDraft] = useState<FooterDraft>({ text: "", ctaLabel: "", ctaUrl: "" });
  const [localImageUrl, setLocalImageUrl] = useState<string | null>(null);
  const [errors, setErrors] = useState<FooterFieldErrors>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<AdminFeedback>(idleFeedback);

  useEffect(() => {
    let current = true;

    async function load() {
      try {
        const token = await getToken();
        const { footer } = await fetchDirectoryFooter(token);
        if (current) {
          setSaved(footer);
          setDraft(toDraft(footer));
          setLoadError("");
        }
      } catch (error) {
        if (current) {
          setLoadError(errorText(error, "No pudimos cargar el pie."));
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

  const dirty = saved !== null && JSON.stringify(draft) !== JSON.stringify(toDraft(saved));

  useEffect(() => {
    if (!dirty) {
      return;
    }
    function warnBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [dirty]);

  function edit(patch: Partial<FooterDraft>) {
    setDraft((current) => ({ ...current, ...patch }));
    setErrors({});
    setFeedback(idleFeedback);
  }

  function retryLoad() {
    setLoading(true);
    setLoadError("");
    setReloadKey((key) => key + 1);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const payload = { text: draft.text.trim(), ctaLabel: draft.ctaLabel.trim(), ctaUrl: draft.ctaUrl.trim() };
    const nextErrors = footerFieldErrors(payload);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setFeedback({ kind: "error", text: "Revisa los campos marcados antes de guardar." });
      return;
    }

    setSaving(true);
    setFeedback(idleFeedback);
    try {
      const token = await getToken();
      const { footer } = await saveDirectoryFooter(token, payload);
      setSaved(footer);
      setDraft(toDraft(footer));
      setFeedback({ kind: "success", text: "Pie guardado." });
    } catch (error) {
      setFeedback({ kind: "error", text: errorText(error, "No pudimos guardar el pie.") });
    } finally {
      setSaving(false);
    }
  }

  const previewFooter = {
    text: draft.text,
    ctaLabel: draft.ctaLabel,
    ctaUrl: draft.ctaUrl,
    imageUrl: localImageUrl ?? saved?.imageUrl ?? null,
  };

  return (
    <AdminMain>
      <AdminTopbar
        breadcrumbs={[{ label: "Dashboard", href: "/admin" }, { label: "Footer de tarjetas" }]}
        title="Footer de tarjetas"
        description="El pie de cada tarjeta del directorio: texto, botón e imagen opcional."
      />

      <InlineFeedback feedback={feedback} />
      <StorageUsageNotice />

      {loading ? (
        <Card className="grid gap-3 p-5">
          {Array.from({ length: 3 }).map((_, index) => (
            <LoadingSkeleton key={index} className="h-10" />
          ))}
        </Card>
      ) : loadError ? (
        <ErrorState description={loadError} onRetry={retryLoad} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:items-start">
          <div className="grid gap-6">
            <Card className="p-5 sm:p-6">
              <form className="grid gap-6" onSubmit={save} noValidate>
                <FormSection title="Texto y botón">
                  <Field
                    label="Texto del pie"
                    error={errors.text}
                    errorId="footer-text-error"
                    hint={`${draft.text.length} de ${MAX_FOOTER_TEXT} caracteres`}
                  >
                    <Textarea
                      maxLength={MAX_FOOTER_TEXT}
                      value={draft.text}
                      onChange={(event) => edit({ text: event.target.value })}
                      aria-invalid={Boolean(errors.text)}
                      aria-describedby={errors.text ? "footer-text-error" : undefined}
                    />
                  </Field>

                  <Field
                    label="Texto del botón"
                    error={errors.ctaLabel}
                    errorId="footer-cta-label-error"
                    hint={`${draft.ctaLabel.length} de ${MAX_FOOTER_CTA_LABEL} caracteres`}
                  >
                    <Input
                      maxLength={MAX_FOOTER_CTA_LABEL}
                      value={draft.ctaLabel}
                      onChange={(event) => edit({ ctaLabel: event.target.value })}
                      aria-invalid={Boolean(errors.ctaLabel)}
                      aria-describedby={errors.ctaLabel ? "footer-cta-label-error" : undefined}
                    />
                  </Field>

                  <Field
                    label="Destino del botón"
                    error={errors.ctaUrl}
                    errorId="footer-cta-url-error"
                    hint="Solo enlaces de c3.com.sv"
                  >
                    <Input
                      type="url"
                      placeholder="https://c3.com.sv"
                      value={draft.ctaUrl}
                      onChange={(event) => edit({ ctaUrl: event.target.value })}
                      aria-invalid={Boolean(errors.ctaUrl)}
                      aria-describedby={errors.ctaUrl ? "footer-cta-url-error" : undefined}
                    />
                  </Field>
                </FormSection>

                <div className="flex flex-wrap items-center gap-2 border-t border-line pt-6">
                  <Button type="submit" disabled={!dirty || saving}>
                    <FiSave aria-hidden="true" />
                    {saving ? "Guardando…" : "Guardar cambios"}
                  </Button>
                  <p aria-live="polite" className="text-sm text-muted">
                    {dirty ? "Cambios sin guardar" : ""}
                  </p>
                </div>
              </form>
            </Card>

            <Card className="p-5 sm:p-6">
              <FormSection title="Imagen (opcional)">
                <SubidorImagen
                  imageUrl={saved?.imageUrl ?? null}
                  altText="Imagen del pie"
                  onLocalPreview={setLocalImageUrl}
                  onSave={async (image) => {
                    const token = await getToken();
                    const { footer } = await uploadDirectoryFooterImage(token, image);
                    setSaved(footer);
                  }}
                  onRemove={async () => {
                    const token = await getToken();
                    const { footer } = await removeDirectoryFooterImage(token);
                    setSaved(footer);
                  }}
                />
              </FormSection>
            </Card>
          </div>

          <Card className="grid gap-4 p-5">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-ink">Vista previa</h2>
              <p className="text-xs text-muted">Tarjeta de ejemplo: datos sintéticos, no es un miembro.</p>
            </div>
            <DirectoryCardPreview card={EXAMPLE_CARD} footer={previewFooter} />
          </Card>
        </div>
      )}
    </AdminMain>
  );
}
